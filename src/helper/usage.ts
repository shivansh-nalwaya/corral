import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Account, AccountUsage } from '../shared/types'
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

async function fetchCodex(account: Account): Promise<AccountUsage> {
  // TODO: read ~/.codex/auth.json and query the ChatGPT usage endpoint (5-hour + weekly).
  return { accountId: account.id, error: 'Codex usage not implemented yet' }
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
