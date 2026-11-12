import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * launchd does not load ~/.zshrc, so PATH is minimal and nvm-installed tools (codex)
 * are invisible. Ask a login+interactive zsh once for PATH and tool locations.
 */
export interface ToolPaths {
  PATH: string
  claude: string | null
  codex: string | null
  docker: string | null
}

let cached: ToolPaths | null = null

export async function resolveTools(): Promise<ToolPaths> {
  if (cached) return cached
  const marker = '__CORRAL__'
  let PATH = process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin'
  const found: Record<string, string | null> = { claude: null, codex: null, docker: null }
  try {
    const script = `echo ${marker}PATH=$PATH; for t in codex docker; do echo ${marker}$t=$(command -v $t 2>/dev/null); done`
    const { stdout } = await run('/bin/zsh', ['-ilc', script], { timeout: 10_000 })
    for (const line of stdout.split('\n')) {
      const at = line.indexOf(marker)
      if (at < 0) continue
      const [key, ...rest] = line.slice(at + marker.length).split('=')
      const value = rest.join('=').trim()
      if (key === 'PATH' && value) PATH = value
      else if (key in found) found[key] = value || null
    }
  } catch {
    // fall back to process PATH
  }
  // `claude` is aliased to a warning in the user's zshrc, so use the real binary path.
  const claudeBin = join(homedir(), '.local', 'bin', 'claude')
  found.claude = existsSync(claudeBin) ? claudeBin : null
  if (!found.docker && existsSync('/usr/local/bin/docker')) found.docker = '/usr/local/bin/docker'
  cached = { PATH, claude: found.claude, codex: found.codex, docker: found.docker }
  return cached
}

/**
 * process.env without the markers a parent Claude Code session leaves behind. When Corral is
 * launched from inside a Claude Code session (e.g. `npm run dev` in an agent's terminal), the
 * helper inherits CLAUDECODE, CLAUDE_CODE_CHILD_SESSION, CLAUDE_CODE_SESSION_ID, its messaging
 * socket, etc. Agents spawned with those think they are sub-sessions and turn off transcript
 * saving, so strip them; Corral sets CLAUDE_CONFIG_DIR per account itself.
 */
export function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue
    if (k.startsWith('CLAUDE_CODE_') || k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT' || k === 'CLAUDE_CONFIG_DIR') continue
    if (k === 'ELECTRON_RUN_AS_NODE') continue
    env[k] = v
  }
  return env
}

export async function sh(cmd: string, args: string[], timeout = 5_000): Promise<string> {
  const { PATH } = await resolveTools()
  const { stdout } = await run(cmd, args, { timeout, env: { ...cleanEnv(), PATH }, maxBuffer: 8 * 1024 * 1024 })
  return stdout
}
