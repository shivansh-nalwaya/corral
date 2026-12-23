import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Agent, AgentStatus, SpawnAgentParams } from '../shared/types'
import { cleanEnv, resolveTools, sh } from './env'
import type { PtyManager } from './pty'
import type { Store } from './store'
import { TITLE_BACKUP_DIR, stripIfSuperseded } from './titles'
import { findTranscript, sessionStats } from './transcript'

interface HookParams {
  account?: string
  agentId?: string
  ppid?: number
  payload?: { hook_event_name?: string; session_id?: string; cwd?: string; [k: string]: unknown }
}

/** Claude Code hook event -> status. SessionEnd is handled separately (removal). */
const HOOK_STATUS: Record<string, AgentStatus> = {
  SessionStart: 'idle',
  UserPromptSubmit: 'running',
  PreToolUse: 'running',
  PostToolUse: 'running',
  Stop: 'idle'
}

/**
 * Notification fires for real blocks (permission prompt, question to the user) but also for
 * `idle_prompt`, sent ~60s after a finished turn. That one means "idle at the prompt", not
 * "blocked", so it must not turn the agent red. Returns undefined to leave status unchanged.
 */
function notificationStatus(payload: HookParams['payload']): AgentStatus | undefined {
  const type = typeof payload?.notification_type === 'string' ? payload.notification_type : undefined
  if (type) return type === 'permission_prompt' || type === 'elicitation_dialog' ? 'waiting' : undefined
  // Older Claude Code builds send no type; fall back to the message text.
  const message = typeof payload?.message === 'string' ? payload.message : ''
  return /waiting for your input/i.test(message) ? undefined : 'waiting'
}

export class AgentRegistry {
  private agents = new Map<string, Agent>()
  /** agent id -> transcript path reported by hooks (payload.transcript_path) */
  private transcripts = new Map<string, string>()
  /** agent id -> transcript of its previous session, whose title goes once the new one has it */
  private supersededTranscripts = new Map<string, string>()

  constructor(
    private store: Store,
    private ptys: PtyManager,
    private changed: () => void
  ) {}

  list(): Agent[] {
    const archived = new Set(this.store.data.archived)
    return [...this.agents.values()]
      .filter((a) => !archived.has(a.sessionId ?? a.id))
      .map((a) => ({
        ...a,
        name: this.store.data.renames[a.sessionId ?? ''] ?? this.store.data.renames[a.id] ?? a.name,
        appearance: this.store.data.appearances[a.sessionId ?? ''] ?? this.store.data.appearances[a.id]
      }))
  }

  async spawn(p: SpawnAgentParams): Promise<Agent> {
    const account = this.store.account(p.accountId)
    if (!account) throw new Error(`unknown account ${p.accountId}`)
    const tools = await resolveTools()
    const id = randomUUID()
    const name = p.name?.trim() || `${basename(p.cwd)}-${randomBytes(1).toString('hex')}`
    const env: Record<string, string> = {
      ...cleanEnv(),
      PATH: tools.PATH,
      CORRAL_AGENT_ID: id
    }

    let file: string
    const args: string[] = []
    if (account.kind === 'claude') {
      if (!tools.claude) throw new Error('claude binary not found at ~/.local/bin/claude')
      file = tools.claude
      env.CLAUDE_CONFIG_DIR = account.configDir
      // Same behaviour as the user's claudeo/claudep launcher.
      if ((p.permissionMode ?? 'skip') === 'skip') args.push('--dangerously-skip-permissions')
      if (p.resumeSessionId) args.push('--resume', p.resumeSessionId)
      else args.push('--name', name)
      if (p.model) args.push('--model', p.model)
    } else {
      if (!tools.codex) throw new Error('codex binary not found on login-shell PATH')
      file = tools.codex
      env.CODEX_HOME = account.configDir
      if (p.resumeSessionId) args.push('resume', p.resumeSessionId)
      if (p.permissionMode === 'skip') args.push('--dangerously-bypass-approvals-and-sandbox')
      if (p.model) args.push('--model', p.model)
    }

    const session = this.ptys.spawn(file, args, p.cwd, env)
    const agent: Agent = {
      id,
      accountId: account.id,
      name,
      cwd: p.cwd,
      status: 'idle',
      statusSince: Date.now(),
      statusSource: account.kind === 'claude' ? 'hook' : 'estimated',
      pid: session.proc.pid,
      owned: true,
      ptyId: session.id,
      sessionId: p.resumeSessionId
    }
    this.agents.set(id, agent)
    this.changed()
    return agent
  }

  onPtyExit(ptyId: string): void {
    for (const [id, a] of this.agents) if (a.ptyId === ptyId) this.agents.delete(id)
    this.changed()
  }

  /** Called for every corral-hook.sh event. */
  onHook(h: HookParams): void {
    const event = h.payload?.hook_event_name
    if (!event) return
    const sessionId = h.payload?.session_id
    let agent =
      (h.agentId && this.agents.get(h.agentId)) ||
      [...this.agents.values()].find((a) => (sessionId && a.sessionId === sessionId) || (h.ppid && a.pid === h.ppid))

    if (event === 'SessionEnd') {
      // /clear ends the session but the process lives on; its next SessionStart finds it by pid.
      if (agent && !agent.owned && h.payload?.reason !== 'clear') this.agents.delete(agent.id)
      this.changed()
      return
    }
    if (!agent) {
      // External session (started in iTerm etc.) seen for the first time via its hooks.
      agent = {
        id: randomUUID(),
        accountId: h.account ?? null,
        name: basename(String(h.payload?.cwd ?? 'session')),
        cwd: String(h.payload?.cwd ?? ''),
        status: 'idle',
        statusSince: Date.now(),
        statusSource: 'hook',
        pid: h.ppid || undefined,
        owned: false,
        sessionId
      }
      this.agents.set(agent.id, agent)
    }
    if (sessionId) this.setSessionId(agent, sessionId)
    if (typeof h.payload?.transcript_path === 'string') this.transcripts.set(agent.id, h.payload.transcript_path)
    if (event === 'Stop' || event === 'UserPromptSubmit') this.stripSupersededTitle(agent.id)
    agent.statusSource = 'hook'
    const next = event === 'Notification' ? notificationStatus(h.payload) : HOOK_STATUS[event]
    if (next && next !== agent.status) {
      agent.status = next
      agent.statusSince = Date.now()
    }
    this.changed()
  }

  // Finds claude/codex processes Corral does not own, then enriches every Claude agent from
  // <configDir>/sessions/<pid>.json (session id, name, cwd, coarse status).
  async scanExternal(): Promise<void> {
    let out: string
    let argsOut: string
    try {
      // comm and args separately: comm can contain spaces, and helper flags only show in args.
      ;[out, argsOut] = await Promise.all([
        sh('/bin/ps', ['-Ao', 'pid=,ppid=,comm=']),
        sh('/bin/ps', ['-Ao', 'pid=,args='])
      ])
    } catch {
      return
    }
    const args = new Map<number, string>()
    for (const line of argsOut.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.*)$/)
      if (m) args.set(Number(m[1]), m[2])
    }
    const procs = new Map<number, { ppid: number; kind: AgentKind | null }>()
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)
      if (m) procs.set(Number(m[1]), { ppid: Number(m[2]), kind: agentKind(m[3], args.get(Number(m[1])) ?? '') })
    }
    const ownedPids = new Set([...this.agents.values()].filter((a) => a.owned).map((a) => a.pid))
    const seen = new Set<number>()
    for (const [pid, { ppid, kind }] of procs) {
      if (kind !== 'claude' && kind !== 'codex') continue
      // Claude Code forks helpers (ClaudeCode.app, versions/x); only the top process is a session.
      // Daemon/pty-host helpers are transparent: a session under them is still top-level.
      const parentKind = procs.get(ppid)?.kind
      if (parentKind === 'claude' || parentKind === 'codex') continue
      if (ownedPids.has(pid) || ownedPids.has(ppid)) continue
      seen.add(pid)
      if ([...this.agents.values()].some((a) => a.pid === pid)) continue
      const [cwd, accountId] = await Promise.all([processCwd(pid), this.accountForPid(pid, kind)])
      const id = randomUUID()
      this.agents.set(id, {
        id,
        accountId,
        name: basename(cwd || kind),
        cwd,
        status: 'idle',
        statusSince: Date.now(),
        statusSource: 'estimated',
        pid,
        owned: false
      })
    }
    // Drop external agents whose process is gone (hook-only entries without a pid stay until SessionEnd).
    for (const [id, a] of this.agents) {
      if (!a.owned && a.pid && !seen.has(a.pid)) this.agents.delete(id)
    }
    for (const a of this.agents.values()) {
      this.applySessionFile(a)
      this.applyStats(a)
    }
    for (const id of this.transcripts.keys()) if (!this.agents.has(id)) this.transcripts.delete(id)
    this.changed()
  }

  /** Tokens, cost and context % from the session transcript (incremental read). */
  private applyStats(a: Agent): void {
    const account = a.accountId ? this.store.account(a.accountId) : undefined
    if (account && account.kind !== 'claude') return
    let path = this.transcripts.get(a.id)
    if (!path && a.sessionId) {
      const dirs = account ? [account.configDir] : this.store.data.accounts.filter((x) => x.kind === 'claude').map((x) => x.configDir)
      for (const dir of dirs) {
        const found = findTranscript(dir, a.sessionId)
        if (found) {
          path = found
          break
        }
      }
    }
    if (!path) return
    try {
      a.stats = sessionStats(path) ?? a.stats
    } catch {
      /* keep last good value */
    }
  }

  /** Claude Code writes <configDir>/sessions/<pid>.json for every live session. */
  private readSessionFile(pid: number): { accountId: string; file: ClaudeSessionFile } | null {
    for (const acct of this.store.data.accounts) {
      if (acct.kind !== 'claude') continue
      try {
        const file = JSON.parse(readFileSync(join(acct.configDir, 'sessions', `${pid}.json`), 'utf8')) as ClaudeSessionFile
        if (file.pid === pid) return { accountId: acct.id, file }
      } catch {
        /* not this account */
      }
    }
    return null
  }

  /**
   * After /clear Claude copies the title to the new session once it starts writing. When it has,
   * drop the old session's title so /resume shows that one's own description (see titles.ts).
   */
  private stripSupersededTitle(agentId: string): void {
    const prev = this.supersededTranscripts.get(agentId)
    const next = this.transcripts.get(agentId)
    if (!prev || !next || prev === next) return
    stripIfSuperseded(prev, next, TITLE_BACKUP_DIR)
      .then((done) => {
        if (done && this.supersededTranscripts.get(agentId) === prev) this.supersededTranscripts.delete(agentId)
      })
      .catch(() => {
        /* transcript missing or unreadable; try again on the next turn */
      })
  }

  /**
   * Renames and appearances are keyed by session id, and /clear (or /resume) moves the same
   * process to a new one. Carry the user's choices over so the agent keeps its name and look.
   */
  private setSessionId(a: Agent, next: string): void {
    const prev = a.sessionId
    a.sessionId = next
    if (!prev || prev === next) return
    const prevTranscript = this.transcripts.get(a.id)
    if (a.owned && prevTranscript) this.supersededTranscripts.set(a.id, prevTranscript)
    const { renames, appearances } = this.store.data
    let dirty = false
    if (renames[prev] !== undefined && renames[next] === undefined) {
      renames[next] = renames[prev]
      dirty = true
    }
    if (appearances[prev] && !appearances[next]) {
      appearances[next] = appearances[prev]
      dirty = true
    }
    if (dirty) this.store.save()
  }

  private applySessionFile(a: Agent): void {
    if (!a.pid) return
    const found = this.readSessionFile(a.pid)
    if (!found) return
    const { file } = found
    a.accountId ??= found.accountId
    if (file.sessionId) this.setSessionId(a, file.sessionId)
    if (file.name) a.name = file.name
    if (file.cwd) a.cwd = file.cwd
    // Hooks are more precise ('waiting'); only use the file's coarse status without them.
    if (a.statusSource !== 'hook' && file.status) {
      const next = SESSION_FILE_STATUS[file.status] ?? 'idle'
      if (next !== a.status) {
        a.status = next
        a.statusSince = file.statusUpdatedAt ?? Date.now()
      }
    }
  }

  /**
   * Take over an external session: stop the outside process (caller confirmed), wait for it
   * to exit, then resume the same session in a Corral-owned PTY.
   */
  async takeOver(agentId: string): Promise<Agent> {
    const a = this.agents.get(agentId)
    if (!a || a.owned) throw new Error('agent not found or already owned by Corral')
    if (!a.sessionId || !a.accountId) throw new Error('session id or account unknown; cannot resume')
    if (a.pid) {
      try {
        process.kill(a.pid, 'SIGTERM')
      } catch {
        /* already gone */
      }
      for (let i = 0; i < 50 && isAlive(a.pid); i++) await new Promise((r) => setTimeout(r, 100))
      if (isAlive(a.pid)) throw new Error(`process ${a.pid} did not exit; close it in iTerm and retry`)
    }
    this.agents.delete(agentId)
    return this.spawn({ accountId: a.accountId, cwd: a.cwd, resumeSessionId: a.sessionId, name: a.name })
  }

  private async accountForPid(pid: number, comm: string): Promise<string | null> {
    if (comm === 'codex') return this.store.data.accounts.find((a) => a.kind === 'codex')?.id ?? null
    const fromFile = this.readSessionFile(pid)
    if (fromFile) return fromFile.accountId
    try {
      // `ps eww` shows the environment of the user's own processes.
      const env = await sh('/bin/ps', ['eww', '-o', 'command=', '-p', String(pid)])
      const m = env.match(/CLAUDE_CONFIG_DIR=(\S+)/)
      if (!m) return null
      return this.store.data.accounts.find((a) => a.configDir === m[1])?.id ?? null
    } catch {
      return null
    }
  }
}

interface ClaudeSessionFile {
  pid: number
  sessionId?: string
  cwd?: string
  name?: string
  status?: string
  statusUpdatedAt?: number
  kind?: string
}

/** Observed values: 'busy', 'shell'; binary also contains idle/running/working/waiting. */
const SESSION_FILE_STATUS: Record<string, AgentStatus> = {
  busy: 'running',
  running: 'running',
  working: 'running',
  waiting: 'waiting',
  idle: 'idle',
  shell: 'idle'
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

type AgentKind = 'claude' | 'codex' | 'helper'

const CODEX_NON_SESSION = new Set([
  'app-server',
  'exec',
  'e',
  'mcp',
  'mcp-server',
  'login',
  'logout',
  'apply',
  'a',
  'completion',
  'debug',
  'sandbox',
  'proto',
  'cloud',
  'help'
])

function agentKind(comm: string, args: string): AgentKind | null {
  const base = basename(comm.split(' ')[0])
  if (base === 'codex') {
    // Only the TUI (`codex`, `codex resume`, `codex "prompt"`) is a session. Subcommands like the
    // managed `app-server` daemon (which Codex relaunches itself), `exec` or `mcp-server` are not.
    const sub = args.split(/\s+/)[1] ?? ''
    return CODEX_NON_SESSION.has(sub) ? 'helper' : 'codex'
  }
  if (base !== 'claude' && !/\/claude\/versions\/[^/]+$/.test(comm)) return null
  // Background-session infrastructure (`claude daemon run`, --bg-pty-host, bg-spare, ...): not a
  // session itself, but it parents real `claude --bg` sessions.
  if (/\bbg-/.test(comm) || /\s--bg-/.test(args) || /^\S+\s+daemon\b/.test(args)) return 'helper'
  return 'claude'
}

async function processCwd(pid: number): Promise<string> {
  try {
    const out = await sh('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])
    return out.split('\n').find((l) => l.startsWith('n'))?.slice(1) ?? ''
  } catch {
    return ''
  }
}
