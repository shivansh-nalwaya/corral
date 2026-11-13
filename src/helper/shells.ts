import { type ChildProcess, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import type { AgentTask, Shell, ShellDefinition } from '../shared/types'
import { cleanEnv, resolveTools, sh } from './env'
import type { Store } from './store'

const LOG_LIMIT = 5000 // lines kept per defined shell

interface Running {
  proc: ChildProcess
  startedAt: number
  log: string[]
  stopping: boolean
}

/**
 * Three sources (requirements §7.1):
 *  - defined: commands Corral starts and owns (logs, restart, auto-start, crash alerts)
 *  - detected: anything else listening on a TCP port
 *  - compose: one item per Docker Compose project
 */
export class ShellManager {
  private running = new Map<string, Running>()
  private detected: Shell[] = []
  private compose: Shell[] = []
  /** pid -> ppid for every process, refreshed with each port scan */
  private parents = new Map<number, number>()
  /** every process (ppid, start, args), refreshed with each port scan; feeds agents' task lists */
  private procs = new Map<number, ProcEntry>()
  /** detected pids that are OS/app daemons (rapportd, Figma, Docker Desktop), hidden from Shells */
  private system = new Set<number>()

  constructor(
    private store: Store,
    private emit: (event: string, data: unknown) => void,
    private changed: () => void
  ) {}

  /** `agentPids`: agent processes whose own listeners belong on the agent, not in Shells. */
  list(agentPids: Set<number> = new Set()): Shell[] {
    const renames = this.store.data.renames
    const hidden = new Set(this.store.data.hiddenShells)
    const defined: Shell[] = this.store.data.shellDefs.map((d) => {
      const r = this.running.get(d.id)
      return {
        id: d.id,
        name: d.name,
        source: 'defined',
        running: !!r,
        pid: r?.proc.pid,
        ports: this.detected.filter((s) => s.pid === r?.proc.pid).flatMap((s) => s.ports),
        cwd: d.cwd,
        command: d.command,
        startedAt: r?.startedAt,
        autoStart: d.autoStart
      }
    })
    const ownedPids = new Set(defined.map((s) => s.pid).filter(Boolean))
    const detected = this.detected
      .filter((s) => !ownedPids.has(s.pid) && !(s.pid && agentPids.has(s.pid)))
      .filter((s) => !this.system.has(s.pid ?? 0) && !hidden.has(s.id))
      .map((s) => ({ ...s, name: renames[s.id] ?? s.name }))
    const compose = this.compose.filter((s) => !hidden.has(s.id)).map((s) => ({ ...s, name: renames[s.id] ?? s.name }))
    return [...defined, ...detected, ...compose]
  }

  /** Hide a detected or compose shell from the list (Docker and the process are untouched). */
  setHidden(id: string, hidden: boolean): void {
    const list = this.store.data.hiddenShells.filter((x) => x !== id)
    if (hidden) list.push(id)
    this.store.data.hiddenShells = list
    this.store.save()
    this.changed()
  }

  hiddenList(): { id: string; name: string }[] {
    return this.store.data.hiddenShells.map((id) => ({
      id,
      name: this.store.data.renames[id] ?? id.replace(/^compose:/, '').replace(/^detected:([^:]*):.*$/, '$1')
    }))
  }

  // ---- defined commands -------------------------------------------------

  define(def: Omit<ShellDefinition, 'id'>): ShellDefinition {
    const full = { ...def, id: randomUUID() }
    this.store.data.shellDefs.push(full)
    this.store.save()
    this.changed()
    return full
  }

  async start(id: string): Promise<void> {
    const def = this.store.data.shellDefs.find((d) => d.id === id)
    if (!def || this.running.has(id)) return
    const { PATH } = await resolveTools()
    const env: NodeJS.ProcessEnv = { ...cleanEnv(), PATH, ...def.env }
    // Own process group so stop() can kill the whole tree (pnpm -> node, etc.).
    const proc = spawn('/bin/zsh', ['-lc', def.command], { cwd: def.cwd, env, detached: true })
    const r: Running = { proc, startedAt: Date.now(), log: [], stopping: false }
    const onLine = (stream: 'out' | 'err') => (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n')) {
        if (!line) continue
        const entry = { shellId: id, ts: Date.now(), stream, line }
        r.log.push(JSON.stringify(entry))
        if (r.log.length > LOG_LIMIT) r.log.shift()
        this.emit('shell.log', entry)
      }
    }
    proc.stdout?.on('data', onLine('out'))
    proc.stderr?.on('data', onLine('err'))
    proc.on('exit', (code, signal) => {
      this.running.delete(id)
      this.changed()
      if (!r.stopping) {
        this.emit('shell.crashed', { shellId: id, name: def.name, code, signal })
        if (def.restartOnCrash) setTimeout(() => void this.start(id), 2000)
      }
    })
    this.running.set(id, r)
    this.changed()
  }

  stop(id: string): void {
    const r = this.running.get(id)
    if (!r?.proc.pid) return
    r.stopping = true
    try {
      process.kill(-r.proc.pid, 'SIGTERM')
    } catch {
      /* already gone */
    }
    setTimeout(() => {
      if (this.running.get(id) === r && r.proc.pid) {
        try {
          process.kill(-r.proc.pid, 'SIGKILL')
        } catch {
          /* gone */
        }
      }
    }, 5000)
  }

  async restart(id: string): Promise<void> {
    const r = this.running.get(id)
    if (r) {
      await new Promise<void>((resolve) => {
        r.proc.once('exit', () => resolve())
        this.stop(id)
      })
    }
    await this.start(id)
  }

  logs(id: string): unknown[] {
    return (this.running.get(id)?.log ?? []).map((l) => JSON.parse(l))
  }

  /** Kill a process Corral did not start. The UI must confirm first. */
  killPid(pid: number): void {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      /* gone */
    }
  }

  async autoStart(): Promise<void> {
    for (const d of this.store.data.shellDefs) if (d.autoStart) await this.start(d.id)
  }

  stopAll(): void {
    for (const id of this.running.keys()) this.stop(id)
  }

  // ---- detection ----------------------------------------------------------

  async scanPorts(): Promise<void> {
    let out = ''
    try {
      out = await sh('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'])
    } catch (e) {
      // lsof exits 1 when nothing matches
      out = (e as { stdout?: string }).stdout ?? ''
    }
    const byPid = new Map<number, { cmd: string; ports: Set<number> }>()
    let pid = 0
    for (const line of out.split('\n')) {
      const tag = line[0]
      const val = line.slice(1)
      if (tag === 'p') {
        pid = Number(val)
        if (!byPid.has(pid)) byPid.set(pid, { cmd: '', ports: new Set() })
      } else if (tag === 'c') byPid.get(pid)!.cmd = val
      else if (tag === 'n') {
        const port = Number(val.split(':').pop())
        if (port) byPid.get(pid)?.ports.add(port)
      }
    }
    const pids = [...byPid.keys()]
    const [stats, cwds, procs] = await Promise.all([processStats(pids), processCwds(pids), processTable()])
    this.procs = procs
    const parents = new Map<number, number>()
    for (const [pid, e] of procs) parents.set(pid, e.ppid)
    this.parents = parents
    this.system = new Set(pids.filter((p) => isSystemProcess(stats.get(p)?.exe, cwds.get(p), parents.get(p))))
    this.detected = [...byPid].map(([pid, { cmd, ports }]) => {
      const st = stats.get(pid)
      const portList = [...ports].sort((a, b) => a - b)
      return {
        id: `detected:${cmd}:${portList[0] ?? pid}`,
        name: cmd,
        source: 'detected' as const,
        running: true,
        pid,
        ports: portList,
        cwd: cwds.get(pid),
        command: st?.args,
        startedAt: st?.startedAt,
        cpu: st?.cpu,
        memMB: st?.memMB
      }
    })
    this.changed()
  }

  /** Ports listened on by `rootPid`'s descendants, or by any listener whose cwd is inside `folder`. */
  portsFor(rootPid: number | undefined, folder: string): number[] {
    // A session started in ~ or / would claim every server on the machine; use the process tree only.
    const broad = !folder || folder === '/' || folder.replace(/\/$/, '') === homedir()
    const inFolder = (p?: string) => !broad && !!p && (p === folder || p.startsWith(folder.replace(/\/$/, '') + '/'))
    const descends = (pid?: number) => {
      for (let p = pid, hops = 0; p && p > 1 && hops < 64; p = this.parents.get(p), hops++) if (p === rootPid) return true
      return false
    }
    const ports = new Set<number>()
    for (const s of this.detected) {
      if ((rootPid && descends(s.pid)) || inFolder(s.cwd)) for (const port of s.ports) ports.add(port)
    }
    return [...ports].sort((a, b) => a - b)
  }

  /**
   * What an agent left running: one task per long-lived child of `rootPid`, covering its whole
   * subtree (a backgrounded `zsh -c …` wrapper plus whatever it started). Ports come from any
   * listener inside the subtree, so servers still link to their Shell.
   */
  tasksFor(rootPid: number | undefined): AgentTask[] {
    const root = rootPid ? this.procs.get(rootPid) : undefined
    if (!rootPid || !root) return []
    const children = new Map<number, number[]>()
    for (const [pid, e] of this.procs) {
      const list = children.get(e.ppid)
      if (list) list.push(pid)
      else children.set(e.ppid, [pid])
    }
    const subtree = (pid: number): number[] => {
      const out: number[] = []
      const stack = [pid]
      while (stack.length && out.length < 512) {
        const p = stack.pop()!
        out.push(p)
        stack.push(...(children.get(p) ?? []))
      }
      return out
    }
    const now = Date.now()
    const tasks: AgentTask[] = []
    for (const pid of children.get(rootPid) ?? []) {
      const e = this.procs.get(pid)!
      // Tool calls that finish in seconds aren't background work.
      if (now - e.startedAt < TASK_MIN_AGE_MS) continue
      // Started alongside the agent: MCP servers and other session plumbing.
      if (e.startedAt - root.startedAt < AGENT_STARTUP_MS) continue
      // Claude Code holds its own `caffeinate -i` while it works.
      if (/^(\S*\/)?caffeinate\b/.test(e.args)) continue
      const pids = new Set(subtree(pid))
      const listeners = this.detected.filter((d) => d.pid && pids.has(d.pid))
      tasks.push({
        pid,
        command: taskCommand(e.args),
        ports: [...new Set(listeners.flatMap((d) => d.ports))].sort((a, b) => a - b),
        startedAt: e.startedAt,
        shellId: listeners[0]?.id
      })
    }
    return tasks.sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
  }

  /** Stops a task and everything it started (children first would race re-spawns; TERM all at once). */
  killTree(pid: number): void {
    const doomed = [pid]
    for (let i = 0; i < doomed.length && doomed.length < 512; i++)
      for (const [p, e] of this.procs) if (e.ppid === doomed[i]) doomed.push(p)
    for (const p of doomed) this.killPid(p)
  }

  async scanCompose(): Promise<void> {
    const { docker } = await resolveTools()
    if (!docker) return
    try {
      const out = await sh(docker, ['compose', 'ls', '--all', '--format', 'json'], 8000)
      const projects = JSON.parse(out) as { Name: string; Status: string; ConfigFiles: string }[]
      const containers = await Promise.all(projects.map((p) => composeContainers(docker, p.Name)))
      this.compose = projects.map((p, i) => ({
        id: `compose:${p.Name}`,
        name: p.Name,
        source: 'compose' as const,
        // Status is e.g. "running(18)" or "exited(1), running(18)": any running container counts.
        running: /\brunning\(\d+\)/.test(p.Status),
        ports: [],
        cwd: p.ConfigFiles.split(',')[0]?.replace(/\/[^/]+$/, ''),
        command: `docker compose -p ${p.Name}`,
        containers: containers[i]
      }))
    } catch {
      this.compose = [] // Docker not running
    }
    this.changed()
  }

  async composeAction(project: string, action: 'up' | 'stop' | 'restart'): Promise<void> {
    const { docker } = await resolveTools()
    if (!docker) throw new Error('docker not found')
    const args = action === 'up' ? ['compose', '-p', project, 'up', '-d'] : ['compose', '-p', project, action]
    await sh(docker, args, 120_000)
    await this.scanCompose()
  }
}

interface ProcStat {
  cpu: number
  memMB: number
  startedAt: number
  args: string
  exe?: string
}

const SYSTEM_PREFIXES = ['/System/', '/usr/libexec/', '/usr/sbin/', '/sbin/', '/Library/', '/Applications/']

/** OS services and desktop-app helpers: not something the user started as a dev server. */
function isSystemProcess(exe: string | undefined, cwd: string | undefined, ppid: number | undefined): boolean {
  if (exe) {
    const appSupport = `${homedir()}/Library/`
    if (SYSTEM_PREFIXES.some((p) => exe.startsWith(p)) || exe.startsWith(appSupport)) {
      // ~/Library/Caches/go-build etc. hold binaries from `go run`; those are the user's own.
      if (!exe.startsWith(`${homedir()}/Library/Caches/`)) return true
    }
  }
  // launchd-spawned daemon running in / (no project folder)
  return ppid === 1 && cwd === '/'
}

/** `docker compose ps` prints one JSON object per line (older versions: one array). */
async function composeContainers(docker: string, project: string): Promise<NonNullable<Shell['containers']>> {
  try {
    const out = (await sh(docker, ['compose', '-p', project, 'ps', '--all', '--format', 'json'], 8000)).trim()
    if (!out) return []
    const rows = (out.startsWith('[') ? JSON.parse(out) : out.split('\n').map((l) => JSON.parse(l))) as {
      Name: string
      State: string
      Status: string
      Health?: string
    }[]
    return rows
      .map((r) => ({ name: r.Name, state: r.State, status: r.Status, health: r.Health || undefined }))
      .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || a.name.localeCompare(b.name))
  } catch {
    return []
  }
}

interface ProcEntry {
  ppid: number
  startedAt: number
  args: string
}

const TASK_MIN_AGE_MS = 10_000
const AGENT_STARTUP_MS = 15_000

/** Every process with parent, start time and full command line, from one `ps` call. */
async function processTable(): Promise<Map<number, ProcEntry>> {
  const map = new Map<number, ProcEntry>()
  try {
    const out = await sh('/bin/ps', ['-Aww', '-o', 'pid=,ppid=,etime=,args='])
    const now = Date.now()
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)
      if (m) map.set(Number(m[1]), { ppid: Number(m[2]), startedAt: now - elapsedMs(m[3]), args: m[4] })
    }
  } catch {
    /* keep empty */
  }
  return map
}

/** ps etime: [[dd-]hh:]mm:ss, rounded to whole seconds so startedAt stays stable between scans. */
function elapsedMs(etime: string): number {
  const [days, clock] = etime.includes('-') ? etime.split('-') : ['0', etime]
  const parts = clock.split(':').map(Number)
  while (parts.length < 3) parts.unshift(0)
  const [h, m, sec] = parts
  return (((Number(days) * 24 + h) * 60 + m) * 60 + sec) * 1000
}

/**
 * Claude Code runs each Bash call as `zsh -c "source <snapshot> && … && eval <command> < /dev/null
 * && pwd -P >| <tmp>"`. Show the user's command, not the wrapper.
 */
export function taskCommand(args: string): string {
  // `< /dev/null` is left out for some commands (heredocs)
  const m = args.match(/&& eval (.+?)(?: < \/dev\/null)? && pwd -P >\| \S+$/s)
  if (!m) return args
  let cmd = m[1].trim()
  // eval's argument is single-quoted when it has spaces or quotes: 'npm run dev'. Inner quotes
  // are spliced as '"'"' or '\''.
  if (cmd.startsWith("'") && cmd.endsWith("'") && cmd.length > 1) {
    cmd = cmd.slice(1, -1).replaceAll(`'"'"'`, "'").replaceAll(`'\\''`, "'")
  }
  // ps prints newlines in argv as \012
  return cmd.replaceAll('\\012', '\n').trim()
}

async function processCwds(pids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (!pids.length) return map
  let out = ''
  try {
    out = await sh('/usr/sbin/lsof', ['-a', '-p', pids.join(','), '-d', 'cwd', '-Fpn'])
  } catch (e) {
    out = (e as { stdout?: string }).stdout ?? '' // exits 1 if any pid vanished
  }
  let pid = 0
  for (const line of out.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'n' && pid) map.set(pid, line.slice(1))
  }
  return map
}

async function processStats(
  pids: number[]
): Promise<Map<number, ProcStat>> {
  const result = new Map<number, ProcStat>()
  if (!pids.length) return result
  try {
    // lstart is a fixed 5-token date ("Thu Nov 12 10:14:00 2026"), args is the rest of the line.
    const [out, comms] = await Promise.all([
      sh('/bin/ps', ['-o', 'pid=,%cpu=,rss=,lstart=,args=', '-p', pids.join(',')]),
      // comm is the full executable path on macOS (may contain spaces, so its own call)
      sh('/bin/ps', ['-o', 'pid=,comm=', '-p', pids.join(',')])
    ])
    const exe = new Map<number, string>()
    for (const line of comms.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.+)$/)
      if (m) exe.set(Number(m[1]), m[2])
    }
    for (const line of out.split('\n')) {
      const t = line.trim().split(/\s+/)
      if (t.length < 8) continue
      const [pid, cpu, rss, ...rest] = t
      result.set(Number(pid), {
        cpu: Number(cpu),
        memMB: Math.round(Number(rss) / 1024),
        startedAt: Date.parse(rest.slice(0, 5).join(' ')),
        args: rest.slice(5).join(' ') || basename(String(pid)),
        exe: exe.get(Number(pid))
      })
    }
  } catch {
    /* processes exited mid-scan */
  }
  return result
}
