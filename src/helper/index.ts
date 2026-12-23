// corrald — Corral's background helper.
// Owns agent PTYs so they outlive the UI. Clients talk to it over
// a Unix socket (see shared/protocol.ts). Started by the Electron main process with
// ELECTRON_RUN_AS_NODE=1. TODO: register as a launchd user agent (requirements §3.2).

import { appendFileSync, chmodSync, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { HELPER_LOG, type RequestMsg, SOCKET_PATH, SUPPORT_DIR, lineParser } from '../shared/protocol'
import type { CorralState, SpawnAgentParams, Workspace } from '../shared/types'
import { AgentRegistry } from './agents'
import { hooksInstalled, installHooks, uninstallHooks } from './hooks'
import { PtyManager } from './pty'
import { ProcessScanner } from './processes'
import { Store } from './store'
import { TITLE_BACKUP_DIR, TITLE_SWEEP_VERSION, pruneBackups, sweepConfigDir } from './titles'
import { UsageTracker } from './usage'

const RESOURCES = process.env.CORRAL_RESOURCES ?? join(__dirname, '..', '..', 'resources')
const HOOK_SCRIPT = join(RESOURCES, 'corral-hook.sh')
const BUILD_MTIME = (() => {
  try {
    return statSync(__filename).mtimeMs
  } catch {
    return 0
  }
})()

function log(...parts: unknown[]): void {
  try {
    appendFileSync(HELPER_LOG, `${new Date().toISOString()} ${parts.map(String).join(' ')}\n`)
  } catch {
    /* ignore */
  }
}

const clients = new Set<net.Socket>()

function broadcast(event: string, data: unknown): void {
  const line = JSON.stringify({ event, data }) + '\n'
  for (const c of clients) if (!c.destroyed) c.write(line)
}

const store = new Store()
const usage = new UsageTracker()

// Coalesce state pushes: many scans/hooks can fire in one tick.
let stateTimer: NodeJS.Timeout | null = null
function changed(): void {
  if (stateTimer) return
  stateTimer = setTimeout(() => {
    stateTimer = null
    broadcast('state', state())
  }, 50)
}

const ptys = new PtyManager(
  (ptyId, data) => broadcast('pty.data', { ptyId, data }),
  (ptyId, exitCode) => {
    broadcast('pty.exit', { ptyId, exitCode })
    agents.onPtyExit(ptyId)
  }
)
const agents = new AgentRegistry(store, ptys, changed)
const processes = new ProcessScanner(changed)

function state(): CorralState {
  return {
    accounts: store.data.accounts,
    agents: agents.list().map((a) => ({ ...a, ports: processes.portsFor(a.pid, a.cwd), tasks: processes.tasksFor(a.pid) })),
    workspaces: store.data.workspaces,
    usage: usage.list()
  }
}

type Handler = (params: any) => unknown | Promise<unknown> // eslint-disable-line @typescript-eslint/no-explicit-any

const handlers: Record<string, Handler> = {
  ping: () => 'pong',
  // Build identity (mtime of this script) + whether anything would be lost by restarting.
  'helper.info': () => ({
    buildMtime: BUILD_MTIME,
    pid: process.pid,
    ownsWork: agents.list().some((a) => a.owned)
  }),
  'state.get': () => state(),
  'settings.get': () => store.data.settings,
  'settings.set': (p: Partial<typeof store.data.settings>) => {
    Object.assign(store.data.settings, p)
    store.save()
    broadcast('settings', store.data.settings) // every window restyles its terminals live
    return store.data.settings
  },

  // agents
  'agent.spawn': (p: SpawnAgentParams) => agents.spawn(p),
  'agent.takeOver': (p: { id: string }) => agents.takeOver(p.id),
  // stops a background task an agent left running, with everything it started
  'process.killTree': (p: { pid: number }) => processes.killTree(p.pid),
  // key = session id when known, else Corral's agent id
  'agent.rename': (p: { key: string; name: string }) => {
    store.data.renames[p.key] = p.name
    store.save()
    changed()
  },
  // icon/color: a string sets it, null clears it, undefined leaves it
  'agent.appearance': (p: { key: string; icon?: string | null; color?: string | null }) => {
    const next = { ...store.data.appearances[p.key] }
    if (p.icon !== undefined) next.icon = p.icon ?? undefined
    if (p.color !== undefined) next.color = p.color ?? undefined
    if (next.icon || next.color) store.data.appearances[p.key] = next
    else delete store.data.appearances[p.key]
    store.save()
    changed()
  },
  'agent.archive': (p: { key: string }) => {
    store.data.archived.push(p.key)
    store.save()
    changed()
  },

  // terminals
  'pty.attach': (p: { ptyId: string }) => ({ scrollback: ptys.get(p.ptyId)?.scrollback ?? null }),
  'pty.write': (p: { ptyId: string; data: string }) => ptys.write(p.ptyId, p.data),
  'pty.resize': (p: { ptyId: string; cols: number; rows: number }) => ptys.resize(p.ptyId, p.cols, p.rows),
  'pty.kill': (p: { ptyId: string }) => ptys.kill(p.ptyId),

  // workspaces
  'workspace.add': (p: Omit<Workspace, 'id'>) => {
    const ws = { ...p, id: crypto.randomUUID() }
    store.data.workspaces.push(ws)
    store.save()
    changed()
    return ws
  },
  'workspace.update': (p: { id: string; name?: string; folder?: string }) => {
    const ws = store.data.workspaces.find((w) => w.id === p.id)
    if (!ws) throw new Error('Workspace not found')
    if (p.name?.trim()) ws.name = p.name.trim()
    if (p.folder) ws.folder = p.folder
    store.save()
    changed()
    return ws
  },
  'workspace.remove': (p: { id: string }) => {
    store.data.workspaces = store.data.workspaces.filter((w) => w.id !== p.id)
    store.save()
    changed()
  },

  // usage limits (reads Keychain; may trigger a macOS access prompt the first time)
  'usage.refresh': async () => {
    const u = await usage.refresh(store.data.accounts)
    changed()
    return u
  },

  // hooks
  'hooks.status': () =>
    store.data.accounts.filter((a) => a.kind === 'claude').map((a) => ({ accountId: a.id, installed: hooksInstalled(a) })),
  'hooks.install': (p: { accountId: string }) => installHooks(store.account(p.accountId)!, HOOK_SCRIPT),
  'hooks.uninstall': (p: { accountId: string }) => uninstallHooks(store.account(p.accountId)!),
  'hook.event': (p) => agents.onHook(p),

  // lifecycle
  'helper.shutdown': () => {
    setTimeout(shutdown, 10)
  }
}

async function handle(sock: net.Socket, msg: RequestMsg): Promise<void> {
  const fn = handlers[msg.method]
  try {
    if (!fn) throw new Error(`unknown method ${msg.method}`)
    const result = await fn(msg.params ?? {})
    if (msg.id !== undefined && !sock.destroyed) sock.write(JSON.stringify({ id: msg.id, result: result ?? null }) + '\n')
  } catch (e) {
    log('error', msg.method, (e as Error).message)
    if (msg.id !== undefined && !sock.destroyed) sock.write(JSON.stringify({ id: msg.id, error: (e as Error).message }) + '\n')
  }
}

function shutdown(): void {
  log('shutdown')
  ptys.killAll()
  try {
    unlinkSync(SOCKET_PATH)
  } catch {
    /* ignore */
  }
  setTimeout(() => process.exit(0), 300)
}

/** Exit quietly if another corrald already serves the socket; remove a stale socket otherwise. */
function claimSocket(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!existsSync(SOCKET_PATH)) return resolve(true)
    const probe = net.connect(SOCKET_PATH)
    probe.once('connect', () => {
      probe.destroy()
      resolve(false)
    })
    probe.once('error', () => {
      try {
        unlinkSync(SOCKET_PATH)
      } catch {
        /* ignore */
      }
      resolve(true)
    })
  })
}

async function main(): Promise<void> {
  mkdirSync(SUPPORT_DIR, { recursive: true })
  if (!(await claimSocket())) {
    log('another corrald is running; exiting')
    process.exit(0)
  }
  const server = net.createServer((sock) => {
    clients.add(sock)
    sock.on('data', lineParser((m) => void handle(sock, m as RequestMsg)))
    sock.on('close', () => clients.delete(sock))
    sock.on('error', () => clients.delete(sock))
  })
  server.listen(SOCKET_PATH, () => {
    chmodSync(SOCKET_PATH, 0o600) // owner-only; never on the network
    log('listening', SOCKET_PATH, 'pid', process.pid)
  })

  const tick = async (): Promise<void> => {
    await Promise.allSettled([agents.scanExternal(), processes.scan()])
  }
  void tick()
  setInterval(() => void tick(), 3000)

  // Sessions that ended while Corral was not running still carry their --name title.
  setTimeout(() => void sweepTitles(), 30_000)

  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

async function sweepTitles(): Promise<void> {
  // One pass per TITLE_SWEEP_VERSION; afterwards the hooks keep titles in order as sessions change.
  if (store.data.titlesSweepVersion === TITLE_SWEEP_VERSION) return
  let stripped = 0
  let restored = 0
  for (const account of store.data.accounts.filter((a) => a.kind === 'claude')) {
    const r = await sweepConfigDir(account.configDir, TITLE_BACKUP_DIR).catch(() => ({ stripped: 0, restored: 0 }))
    stripped += r.stripped
    restored += r.restored
  }
  store.data.titlesSweepVersion = TITLE_SWEEP_VERSION
  store.save()
  await pruneBackups(TITLE_BACKUP_DIR)
  log('title sweep: stripped', stripped, 'restored', restored, 'sessions')
}

void main()
