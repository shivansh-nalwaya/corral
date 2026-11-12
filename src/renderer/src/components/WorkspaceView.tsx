import type { ReactNode } from 'react'
import type { CorralState, Workspace } from '../../../shared/types'
import { STATUS_LABEL, inFolder, primaryPort, since, sortAgents } from '../useCorral'
import type { Selection } from './Sidebar'

interface Props {
  workspace: Workspace
  state: CorralState
  onSelect: (s: Selection) => void
  onNewAgent: () => void
  toolbar?: ReactNode
}

export function WorkspaceView({ workspace, state, onSelect, onNewAgent, toolbar }: Props) {
  const agents = sortAgents(state.agents.filter((a) => inFolder(a.cwd, workspace.folder)))
  const shells = state.shells.filter((s) => inFolder(s.cwd, workspace.folder))
  const cpu = shells.reduce((n, s) => n + (s.cpu ?? 0), 0)
  const mem = shells.reduce((n, s) => n + (s.memMB ?? 0), 0)
  const oldest = Math.min(...shells.filter((s) => s.startedAt).map((s) => s.startedAt!))

  return (
    <div className="workspace-view">
      <header className="detail-header">
        <span className="ws-icon lg">{workspace.name.slice(0, 1).toUpperCase()}</span>
        <div className="header-text">
          <h2>{workspace.name}</h2>
          <p className="muted mono small">{workspace.folder}</p>
        </div>
        <div className="header-actions">
          <button className="btn" onClick={() => window.corral.openIn('editor', workspace.folder)}>
            Open in editor
          </button>
          <button className="btn" onClick={() => window.corral.openIn('iterm', workspace.folder)}>
            Open in iTerm
          </button>
          <button className="btn primary" onClick={onNewAgent}>
            New agent
          </button>
          {toolbar}
        </div>
      </header>

      <div className="cards">
        <div className="card">
          <span className="card-label">Uptime</span>
          <span className="card-value">{Number.isFinite(oldest) ? since(oldest) : '—'}</span>
        </div>
        <div className="card">
          <span className="card-label">CPU</span>
          <span className="card-value">{cpu.toFixed(0)}%</span>
        </div>
        <div className="card">
          <span className="card-label">Memory</span>
          <span className="card-value">{mem} MB</span>
        </div>
      </div>

      <div className="split">
        <div className="glass pane list-pane">
          <header className="logs-header">
            <span>Services {shells.filter((s) => s.running).length} running</span>
          </header>
          {shells.map((s) => (
            <button key={s.id} className="row" onClick={() => onSelect({ kind: 'shell', id: s.id })}>
              <span className={`dot ${s.running ? 'idle' : 'off'}`} />
              <span className="row-name">{s.name}</span>
              <span className="row-meta mono">{s.memMB ? `${s.memMB} MB` : ''}</span>
              <span className="row-meta mono accent">{primaryPort(s)}</span>
            </button>
          ))}
          {!shells.length && <p className="muted small pad">No services in this folder</p>}
        </div>
        <div className="glass pane list-pane">
          <header className="logs-header">
            <span>Agents {agents.length}</span>
          </header>
          {agents.map((a) => (
            <button key={a.id} className="row" onClick={() => onSelect({ kind: 'agent', id: a.id })}>
              <span className={`dot ${a.status}`} />
              <span className="row-name">
                {a.name}
                <span className="muted small block">
                  {a.accountId} · {STATUS_LABEL[a.status]} {since(a.statusSince)}
                </span>
              </span>
            </button>
          ))}
          {!agents.length && <p className="muted small pad">No agents in this folder</p>}
        </div>
      </div>

      <button className="link danger" onClick={() => window.corral.request('workspace.remove', { id: workspace.id })}>
        Remove workspace…
      </button>
    </div>
  )
}
