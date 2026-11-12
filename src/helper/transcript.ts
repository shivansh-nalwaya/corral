import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionStats, SubagentInfo } from '../shared/types'

// Session token counts, cost and context % from Claude Code transcripts (requirements U5,
// open decision 4). Transcripts live at <configDir>/projects/<cwd-slug>/<sessionId>.jsonl;
// subagent transcripts at <configDir>/projects/<cwd-slug>/<sessionId>/subagents/*.jsonl.

interface Usage {
  input_tokens?: number
  output_tokens?: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number }
  speed?: string
}

/** $ per million tokens. cacheRead defaults to 0.1x input when omitted. */
interface Price {
  input: number
  output: number
  cacheRead?: number
}

// Anthropic first-party list prices (cached 2026-11-03). Matched by prefix, longest first.
const PRICES: [string, Price][] = [
  ['claude-fable-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-mythos-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-fable-5-1', { input: 10, output: 50 }],
  ['claude-mythos-5-1', { input: 10, output: 50 }],
  ['claude-fable-5', { input: 10, output: 50 }],
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5', { input: 5, output: 25 }],
  ['claude-opus-4-8', { input: 5, output: 25 }],
  ['claude-opus-4-7', { input: 5, output: 25 }],
  ['claude-opus-4-6', { input: 5, output: 25 }],
  ['claude-opus-4-5', { input: 5, output: 25 }],
  ['claude-opus-4', { input: 15, output: 75 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-sonnet-5', { input: 2, output: 10 }],
  ['claude-sonnet-4', { input: 3, output: 15 }],
  ['claude-haiku-5-5', { input: 0.1, output: 0.5 }],
  ['claude-haiku-4-5', { input: 1, output: 5 }],
  ['claude-3-5-haiku', { input: 0.8, output: 4 }]
]

function priceFor(model: string): Price | undefined {
  return PRICES.find(([prefix]) => model.startsWith(prefix))?.[1]
}

/** Context window in tokens. Current models are 1M; Haiku 4.5 and older 4.x/3.x are 200K. */
export function contextWindow(model: string): number {
  if (model.includes('[1m]')) return 1_000_000
  // e.g. claude-haiku-4-5, claude-sonnet-4-5-20250929, claude-opus-4-1, claude-sonnet-4-20250514, claude-3-*
  if (/^claude-(3|haiku-4|sonnet-4-5|opus-4-5|opus-4-1|(opus|sonnet)-4(-\d{8})?$)/.test(model)) return 200_000
  return 1_000_000
}

function cost(model: string, u: Usage): number {
  const p = priceFor(model)
  if (!p) return 0
  const write1h = u.cache_creation?.ephemeral_1h_input_tokens
  const write5m = u.cache_creation?.ephemeral_5m_input_tokens
  const writes =
    write1h !== undefined || write5m !== undefined
      ? (write5m ?? 0) * 1.25 + (write1h ?? 0) * 2
      : (u.cache_creation_input_tokens ?? 0) * 1.25
  const usd =
    ((u.input_tokens ?? 0) * p.input +
      writes * p.input +
      (u.cache_read_input_tokens ?? 0) * (p.cacheRead ?? p.input * 0.1) +
      (u.output_tokens ?? 0) * p.output) /
    1_000_000
  return u.speed === 'fast' ? usd * 2 : usd
}

/** Per-file incremental parse state. Streaming writes several lines per message id; last wins. */
interface FileState {
  offset: number
  partial: string
  byMessage: Map<string, { model: string; usage: Usage }>
  last?: { model: string; usage: Usage } // last main-chain assistant turn (for context %)
}

const files = new Map<string, FileState>()

function readNew(path: string): FileState | null {
  let st = files.get(path)
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return null
  }
  try {
    const size = fstatSync(fd).size
    if (!st || size < st.offset) {
      st = { offset: 0, partial: '', byMessage: new Map() }
      files.set(path, st)
    }
    if (size === st.offset) return st
    const buf = Buffer.alloc(size - st.offset)
    readSync(fd, buf, 0, buf.length, st.offset)
    st.offset = size
    const lines = (st.partial + buf.toString('utf8')).split('\n')
    st.partial = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.includes('"usage"')) continue
      try {
        const e = JSON.parse(line) as {
          type?: string
          isSidechain?: boolean
          message?: { id?: string; model?: string; usage?: Usage }
        }
        const m = e.message
        if (e.type !== 'assistant' || !m?.usage || !m.model || m.model === '<synthetic>') continue
        const entry = { model: m.model, usage: m.usage }
        st.byMessage.set(m.id ?? `${st.offset}:${st.byMessage.size}`, entry)
        if (!e.isSidechain) st.last = entry
      } catch {
        /* torn or non-JSON line */
      }
    }
    return st
  } finally {
    closeSync(fd)
  }
}

/** Finds <configDir>/projects/<any>/<sessionId>.jsonl. Cached once found. */
const pathCache = new Map<string, string>()
export function findTranscript(configDir: string, sessionId: string): string | null {
  const key = `${configDir}\0${sessionId}`
  const cached = pathCache.get(key)
  if (cached && existsSync(cached)) return cached
  const root = join(configDir, 'projects')
  let dirs: string[]
  try {
    dirs = readdirSync(root)
  } catch {
    return null
  }
  for (const d of dirs) {
    const p = join(root, d, `${sessionId}.jsonl`)
    if (existsSync(p)) {
      pathCache.set(key, p)
      return p
    }
  }
  return null
}

export function sessionStats(transcript: string): SessionStats | undefined {
  const main = readNew(transcript)
  if (!main) return undefined
  const all = [main]
  const subagents: SubagentInfo[] = []
  const subDir = join(transcript.replace(/\.jsonl$/, ''), 'subagents')
  try {
    for (const f of readdirSync(subDir)) {
      if (!f.endsWith('.jsonl')) continue
      const s = readNew(join(subDir, f))
      if (s) all.push(s)
      const info = subagentInfo(join(subDir, f))
      if (info) subagents.push(info)
    }
  } catch {
    /* no subagents */
  }

  subagents.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
  const stats: SessionStats = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, costUSD: 0, subagents }
  for (const st of all) {
    for (const { model, usage: u } of st.byMessage.values()) {
      stats.input += u.input_tokens ?? 0
      stats.output += u.output_tokens ?? 0
      stats.cacheWrite += u.cache_creation_input_tokens ?? 0
      stats.cacheRead += u.cache_read_input_tokens ?? 0
      stats.costUSD += cost(model, u)
    }
  }
  if (main.last) {
    const u = main.last.usage
    stats.model = main.last.model
    stats.contextTokens =
      (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0)
    stats.contextWindow = contextWindow(main.last.model)
  }
  return stats
}

/** Claude Code writes agent-<id>.meta.json next to each subagent transcript. */
function subagentInfo(jsonl: string): SubagentInfo | null {
  try {
    const st = statSync(jsonl)
    const meta = JSON.parse(readFileSync(jsonl.replace(/\.jsonl$/, '.meta.json'), 'utf8')) as {
      agentType?: string
      description?: string
      finished?: boolean
    }
    return {
      id: jsonl.split('/').pop()!.replace(/^agent-|\.jsonl$/g, ''),
      description: meta.description ?? 'Sub-agent',
      agentType: meta.agentType ?? 'agent',
      finished: meta.finished ?? false,
      startedAt: st.birthtimeMs || undefined,
      updatedAt: st.mtimeMs
    }
  } catch {
    return null
  }
}
