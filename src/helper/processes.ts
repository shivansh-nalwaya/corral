import { homedir } from 'node:os'
import type { AgentTask } from '../shared/types'
import { sh } from './env'

interface Listener {
  pid: number
  ports: number[]
  cwd?: string
}

/**
 * Process scan behind each agent's ports and background tasks: TCP listeners (lsof) plus the
 * full process table (ps), refreshed every few seconds.
 */
export class ProcessScanner {
  private listeners: Listener[] = []
  /** every process (ppid, start, args); feeds agents' task lists */
  private procs = new Map<number, ProcEntry>()
  /** pid -> ppid for every process */
  private parents = new Map<number, number>()

  constructor(private changed: () => void) {}

  async scan(): Promise<void> {
    let out = ''
    try {
      out = await sh('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn'])
    } catch (e) {
      // lsof exits 1 when nothing matches
      out = (e as { stdout?: string }).stdout ?? ''
    }
    const byPid = new Map<number, Set<number>>()
    let pid = 0
    for (const line of out.split('\n')) {
      const val = line.slice(1)
      if (line[0] === 'p') {
        pid = Number(val)
        if (!byPid.has(pid)) byPid.set(pid, new Set())
      } else if (line[0] === 'n') {
        const port = Number(val.split(':').pop())
        if (port) byPid.get(pid)?.add(port)
      }
    }
    const [cwds, procs] = await Promise.all([processCwds([...byPid.keys()]), processTable()])
    this.procs = procs
    this.parents = new Map([...procs].map(([p, e]) => [p, e.ppid]))
    this.listeners = [...byPid].map(([pid, ports]) => ({ pid, ports: [...ports].sort((a, b) => a - b), cwd: cwds.get(pid) }))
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
    for (const s of this.listeners) {
      if ((rootPid && descends(s.pid)) || inFolder(s.cwd)) for (const port of s.ports) ports.add(port)
    }
    return [...ports].sort((a, b) => a - b)
  }

  /**
   * What an agent left running: one task per long-lived child of `rootPid`, covering its whole
   * subtree (a backgrounded `zsh -c …` wrapper plus whatever it started). Ports come from any
   * listener inside the subtree.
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
      const listeners = this.listeners.filter((d) => pids.has(d.pid))
      tasks.push({
        pid,
        command: taskCommand(e.args),
        ports: [...new Set(listeners.flatMap((d) => d.ports))].sort((a, b) => a - b),
        startedAt: e.startedAt
      })
    }
    return tasks.sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
  }

  /** Stops a task and everything it started (children first would race re-spawns; TERM all at once). */
  killTree(pid: number): void {
    const doomed = [pid]
    for (let i = 0; i < doomed.length && doomed.length < 512; i++)
      for (const [p, e] of this.procs) if (e.ppid === doomed[i]) doomed.push(p)
    for (const p of doomed) {
      try {
        process.kill(p, 'SIGTERM')
      } catch {
        /* gone */
      }
    }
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
