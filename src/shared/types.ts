// Types shared by the helper, the main process and the renderer.
// Keep this file free of Node imports: the renderer imports it too.

export type AccountKind = 'claude' | 'codex'

export interface Account {
  id: string // 'claudeo' | 'claudep' | 'codex' by default
  kind: AccountKind
  label: string
  configDir: string // absolute path, e.g. /Users/me/.claudeo
}

/** green = idle, yellow = running, red = waiting for input */
export type AgentStatus = 'idle' | 'running' | 'waiting'

export interface Agent {
  id: string
  accountId: string | null // null when an external session's account is unknown
  name: string
  cwd: string
  status: AgentStatus
  statusSince: number
  /** 'hook' = reported by Claude Code hooks; 'estimated' = inferred from processes */
  statusSource: 'hook' | 'estimated'
  pid?: number
  sessionId?: string
  /** true when Corral owns the PTY and the agent is chattable */
  owned: boolean
  ptyId?: string
  /** from the session transcript (Claude only) */
  stats?: SessionStats
  /** TCP ports listened on by this agent's process tree or by processes in its folder */
  ports?: number[]
  /** listening processes started by this agent (descendants of its pid) */
  tasks?: AgentTask[]
  /** user-chosen header icon and colour */
  appearance?: AgentAppearance
}

export interface AgentAppearance {
  /** key into the renderer's agent icon set */
  icon?: string
  /** key into the renderer's agent colour set; unset = follow status */
  color?: string
}

export interface AgentTask {
  pid: number
  command: string
  ports: number[]
  startedAt?: number
  /** the detected shell for a listener in this task, for linking; absent without ports */
  shellId?: string
}

export interface SubagentInfo {
  id: string
  description: string
  agentType: string
  finished: boolean
  startedAt?: number
  updatedAt?: number
}

export interface SessionStats {
  input: number
  output: number
  cacheWrite: number
  cacheRead: number
  /** estimate at list prices; subscription users are not billed this */
  costUSD: number
  model?: string
  /** tokens in the last main-chain request (input + cache + output) */
  contextTokens?: number
  contextWindow?: number
  /** most recent first */
  subagents?: SubagentInfo[]
}

export type PermissionMode = 'default' | 'skip'

export interface SpawnAgentParams {
  accountId: string
  cwd: string
  name?: string
  model?: string
  permissionMode?: PermissionMode
  resumeSessionId?: string
}

export type ShellSource = 'defined' | 'detected' | 'compose'

export interface Shell {
  id: string
  name: string
  source: ShellSource
  running: boolean
  pid?: number
  ports: number[]
  cwd?: string
  command?: string
  startedAt?: number
  cpu?: number // percent
  memMB?: number
  autoStart?: boolean
  /** compose only */
  containers?: { name: string; state: string; status: string; health?: string }[]
}

export interface ShellDefinition {
  id: string
  name: string
  command: string
  cwd: string
  env?: Record<string, string>
  autoStart?: boolean
  restartOnCrash?: boolean
}

export interface Workspace {
  id: string
  name: string
  folder: string
}

export interface UsageWindow {
  usedPct: number
  resetsAt?: number
}

export interface AccountUsage {
  accountId: string
  fiveHour?: UsageWindow
  weekly?: UsageWindow
  error?: string
  fetchedAt?: number
}

export interface CorralState {
  accounts: Account[]
  agents: Agent[]
  shells: Shell[]
  /** shells the user hid, for unhiding in Settings */
  hiddenShells: { id: string; name: string }[]
  workspaces: Workspace[]
  usage: AccountUsage[]
}

export interface PtyData {
  ptyId: string
  data: string
}
