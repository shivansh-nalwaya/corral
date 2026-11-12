import { useEffect, useState } from 'react'
import type { Agent, AgentStatus, CorralState, Shell } from '../../shared/types'

const EMPTY: CorralState = { accounts: [], agents: [], shells: [], hiddenShells: [], workspaces: [], usage: [] }

/** Live state pushed by corrald. */
export function useCorralState(): CorralState {
  const [state, setState] = useState<CorralState>(EMPTY)
  useEffect(() => {
    void window.corral.request<CorralState>('state.get').then(setState).catch(() => undefined)
    return window.corral.on('state', (s) => setState(s as CorralState))
  }, [])
  return state
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: 'idle',
  running: 'running',
  waiting: 'needs input'
}

/** Red first, then yellow, then green (requirements §5.3). */
export function sortAgents(agents: Agent[]): Agent[] {
  const rank: Record<AgentStatus, number> = { waiting: 0, running: 1, idle: 2 }
  return [...agents].sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name))
}

export function since(ts?: number): string {
  if (!ts) return ''
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`
}

export function inFolder(path: string | undefined, folder: string): boolean {
  return !!path && (path === folder || path.startsWith(folder.endsWith('/') ? folder : folder + '/'))
}

export function primaryPort(s: Shell): string {
  return s.ports.length ? `:${s.ports[0]}` : ''
}

/** Re-render every `ms` (null = never), for durations that must keep counting between state pushes. */
export function useNow(ms: number | null): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (ms === null) return
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
