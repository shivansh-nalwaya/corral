import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Account, AccountUsage, UsageWindow } from '../shared/types'
import { sh } from './env'

// Usage limits (requirements §13). Tokens are read locally and sent only to the provider.
// Both endpoints are unofficial: on any failure we keep the last good value and report an error.

/**
 * Claude Code stores each config dir's OAuth credentials in the login Keychain under
 * "Claude Code-credentials" (default ~/.claude) or "Claude Code-credentials-<sha256(dir)[0:8]>".
 */
export function claudeKeychainService(configDir: string): string {
  if (configDir === join(homedir(), '.claude')) return 'Claude Code-credentials'
  const suffix = createHash('sha256').update(configDir).digest('hex').slice(0, 8)
  return `Claude Code-credentials-${suffix}`
}

async function claudeToken(account: Account): Promise<string> {
  const raw = await sh('/usr/bin/security', ['find-generic-password', '-s', claudeKeychainService(account.configDir), '-w'])
  const token = JSON.parse(raw.trim())?.claudeAiOauth?.accessToken
  if (!token) throw new Error('no OAuth token in Keychain item')
  return token
}

interface ClaudeWindow {
  utilization?: number
  resets_at?: string
}

async function fetchClaude(account: Account): Promise<AccountUsage> {
  const token = await claudeToken(account)
  const res = await fetch('https://api.anthropic.com/api/oauth/usage', {
    headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' }
  })
  if (!res.ok) throw new Error(`usage endpoint HTTP ${res.status}`)
  const body = (await res.json()) as { five_hour?: ClaudeWindow; seven_day?: ClaudeWindow }
  const win = (w?: ClaudeWindow) =>
    w ? { usedPct: w.utilization ?? 0, resetsAt: w.resets_at ? Date.parse(w.resets_at) : undefined } : undefined
  return { accountId: account.id, fiveHour: win(body.five_hour), weekly: win(body.seven_day), fetchedAt: Date.now() }
}

interface CodexWindow {
  used_percent?: number
  limit_window_seconds?: number
  reset_at?: number // unix seconds
}

/** Read-only: Codex rotates its own refresh token, so refreshing it here could log the CLI out. */
async function codexAuth(account: Account): Promise<{ token: string; chatgptAccountId?: string }> {
  let raw: string
  try {
    raw = await readFile(join(account.configDir, 'auth.json'), 'utf8')
  } catch {
    throw new Error('not signed in to Codex')
  }
  const tokens = JSON.parse(raw)?.tokens
  if (!tokens?.access_token) throw new Error('no ChatGPT sign-in (API key accounts have no limits)')
  return { token: tokens.access_token, chatgptAccountId: tokens.account_id }
}

async function fetchCodex(account: Account): Promise<AccountUsage> {
  const { token, chatgptAccountId } = await codexAuth(account)
  const res = await fetch('https://chatgpt.com/backend-api/wham/usage', {
    headers: { Authorization: `Bearer ${token}`, ...(chatgptAccountId && { 'ChatGPT-Account-Id': chatgptAccountId }) }
  })
  if (res.status === 401) throw new Error('sign-in expired, run codex to renew it')
  if (!res.ok) throw new Error(`usage endpoint HTTP ${res.status}`)
  const body = (await res.json()) as {
    rate_limit?: { primary_window?: CodexWindow | null; secondary_window?: CodexWindow | null } | null
  }
  const usage: AccountUsage = { accountId: account.id, fetchedAt: Date.now() }
  // Which windows exist depends on the plan (paid: 5-hour and weekly, free: 30 days), so go by length.
  for (const w of [body.rate_limit?.primary_window, body.rate_limit?.secondary_window]) {
    if (!w?.limit_window_seconds) continue
    const win: UsageWindow = { usedPct: w.used_percent ?? 0, resetsAt: w.reset_at ? w.reset_at * 1000 : undefined }
    const days = w.limit_window_seconds / 86_400
    if (days <= 1) usage.fiveHour = win
    else if (days <= 8) usage.weekly = win
    else usage.monthly = win
  }
  if (!usage.fiveHour && !usage.weekly && !usage.monthly) throw new Error('no usage limits reported')
  return usage
}

export class UsageTracker {
  private last = new Map<string, AccountUsage>()

  list(): AccountUsage[] {
    return [...this.last.values()]
  }

  async refresh(accounts: Account[]): Promise<AccountUsage[]> {
    await Promise.all(
      accounts.map(async (a) => {
        try {
          const u = a.kind === 'claude' ? await fetchClaude(a) : await fetchCodex(a)
          this.last.set(a.id, u)
        } catch (e) {
          const prev = this.last.get(a.id)
          this.last.set(a.id, { ...prev, accountId: a.id, error: (e as Error).message })
        }
      })
    )
    return this.list()
  }
}
