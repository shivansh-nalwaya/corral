import { useEffect, useState } from 'react'
import type { Agent, CorralState, Shell } from '../../../shared/types'
import { inFolder, primaryPort, sortAgents } from '../useCorral'

export type Selection =
  | { kind: 'agent'; id: string }
  | { kind: 'shell'; id: string }
  | { kind: 'workspace'; id: string }
  | { kind: 'settings' }
  | null

type Mode = 'type' | 'workspace'
const MODE_KEY = 'corral.sidebarMode'

function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'workspace' ? 'workspace' : 'type'
  } catch {
    return 'type'
  }
}

interface Props {
  state: CorralState
  selection: Selection
  onSelect: (s: Selection) => void
  onNewAgent: (folder?: string) => void
}

export function Sidebar({ state, selection, onSelect, onNewAgent }: Props) {
  const [mode, setMode] = useState<Mode>(readMode)
  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {
      /* ignore */
    }
  }, [mode])

  const isSel = (kind: string, id: string) => selection?.kind === kind && 'id' in selection && selection.id === id

  const agentRow = (a: Agent) => (
    <button key={a.id} className={`row ${isSel('agent', a.id) ? 'selected' : ''}`} onClick={() => onSelect({ kind: 'agent', id: a.id })}>
      <span className={`dot ${a.status}`} title={a.status} />
      <span className="row-name">{a.name}</span>
      {a.accountId && <span className={`badge acct-${a.accountId}`}>{a.accountId}</span>}
    </button>
  )

  const shellRow = (s: Shell) => (
    <button key={s.id} className={`row ${isSel('shell', s.id) ? 'selected' : ''}`} onClick={() => onSelect({ kind: 'shell', id: s.id })}>
      <span className={`dot ${s.running ? 'idle' : 'off'}`} />
      <span className="row-name">{s.name}</span>
      <span className="row-meta mono">{s.source === 'compose' ? 'compose' : primaryPort(s)}</span>
    </button>
  )

  const addWorkspace = async () => {
    const folder = await window.corral.pickFolder()
    if (!folder) return
    await window.corral.request('workspace.add', { name: folder.split('/').pop(), folder })
  }

  const agents = sortAgents(state.agents)
  const live = agents.filter((a) => a.status !== 'idle').length

  return (
    <aside className="sidebar">
      <div className="titlebar-drag sidebar-top" />
      <div className="segmented">
        <button className={mode === 'type' ? 'on' : ''} onClick={() => setMode('type')}>
          By type
        </button>
        <button className={mode === 'workspace' ? 'on' : ''} onClick={() => setMode('workspace')}>
          By workspace
        </button>
      </div>

      <div className="sidebar-scroll">
        {mode === 'type' ? (
          <>
            <Section title="Agents" meta={live ? `${live} live` : undefined} onAdd={() => onNewAgent()}>
              {agents.map(agentRow)}
              {!agents.length && <p className="muted small pad">No agents running</p>}
            </Section>
            <Section title="Shells">
              {state.shells.map(shellRow)}
              {!state.shells.length && <p className="muted small pad">Nothing listening</p>}
            </Section>
          </>
        ) : (
          <>
            <Section title="Workspaces" onAdd={addWorkspace}>
              {state.workspaces.map((w) => {
                const wsAgents = agents.filter((a) => inFolder(a.cwd, w.folder))
                const wsShells = state.shells.filter((s) => inFolder(s.cwd, w.folder))
                return (
                  <div key={w.id} className="ws-group">
                    <button className={`row ${isSel('workspace', w.id) ? 'selected' : ''}`} onClick={() => onSelect({ kind: 'workspace', id: w.id })}>
                      <span className="ws-icon">{w.name.slice(0, 1).toUpperCase()}</span>
                      <span className="row-name">{w.name}</span>
                      {(wsAgents.length > 0 || wsShells.some((s) => s.running)) && <span className="dot idle" />}
                    </button>
                    <div className="ws-children">
                      {wsAgents.map(agentRow)}
                      {wsShells.map(shellRow)}
                    </div>
                  </div>
                )
              })}
              {!state.workspaces.length && <p className="muted small pad">Add a project folder with +</p>}
            </Section>
            <Section title="Other">
              {agents.filter((a) => !state.workspaces.some((w) => inFolder(a.cwd, w.folder))).map(agentRow)}
              {state.shells.filter((s) => !state.workspaces.some((w) => inFolder(s.cwd, w.folder))).map(shellRow)}
            </Section>
          </>
        )}
      </div>

      <button className={`row settings-row ${selection?.kind === 'settings' ? 'selected' : ''}`} onClick={() => onSelect({ kind: 'settings' })}>
        <GearIcon />
        <span className="row-name">Settings</span>
      </button>
    </aside>
  )
}

function GearIcon() {
  return (
    <svg className="row-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function Section({ title, meta, onAdd, children }: { title: string; meta?: string; onAdd?: () => void; children: React.ReactNode }) {
  return (
    <section className="section">
      <header>
        <span>{title}</span>
        {meta && <span className="section-meta">{meta}</span>}
        {onAdd && (
          <button className="icon-btn" onClick={onAdd} title={`Add to ${title}`}>
            +
          </button>
        )}
      </header>
      {children}
    </section>
  )
}
