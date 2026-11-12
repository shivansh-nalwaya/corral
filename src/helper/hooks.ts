import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Account } from '../shared/types'

// Installs / removes Corral's Claude Code hooks (requirements ST1-ST2).
// Always: back up settings.json first, merge (never overwrite), and make removal clean.
// Codex `notify` wrapping (ST3) is not implemented yet.

const EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop']
const MARKER = 'corral-hook.sh'

interface HookCmd {
  type: string
  command: string
}
interface HookGroup {
  matcher?: string
  hooks: HookCmd[]
}
type Settings = { hooks?: Record<string, HookGroup[]>; [k: string]: unknown }

function settingsPath(account: Account): string {
  return join(account.configDir, 'settings.json')
}

function read(path: string): Settings {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Settings) : {}
}

function backup(path: string): void {
  if (existsSync(path)) copyFileSync(path, `${path}.corral-bak-${Date.now()}`)
}

export function hooksInstalled(account: Account): boolean {
  const s = read(settingsPath(account))
  return EVENTS.every((e) => s.hooks?.[e]?.some((g) => g.hooks.some((h) => h.command.includes(MARKER))))
}

export function installHooks(account: Account, hookScript: string): void {
  if (account.kind !== 'claude') throw new Error('hooks are only supported for Claude Code accounts')
  const path = settingsPath(account)
  const s = read(path)
  backup(path)
  s.hooks ??= {}
  const command = `'${hookScript}' ${account.id}`
  for (const event of EVENTS) {
    const groups = (s.hooks[event] ??= [])
    if (groups.some((g) => g.hooks.some((h) => h.command.includes(MARKER)))) continue
    groups.push({ matcher: '', hooks: [{ type: 'command', command }] })
  }
  writeFileSync(path, JSON.stringify(s, null, 2) + '\n')
}

export function uninstallHooks(account: Account): void {
  const path = settingsPath(account)
  const s = read(path)
  if (!s.hooks) return
  backup(path)
  for (const event of Object.keys(s.hooks)) {
    const kept = s.hooks[event]
      .map((g) => ({ ...g, hooks: g.hooks.filter((h) => !h.command.includes(MARKER)) }))
      .filter((g) => g.hooks.length > 0)
    if (kept.length) s.hooks[event] = kept
    else delete s.hooks[event]
  }
  if (!Object.keys(s.hooks).length) delete s.hooks
  writeFileSync(path, JSON.stringify(s, null, 2) + '\n')
}
