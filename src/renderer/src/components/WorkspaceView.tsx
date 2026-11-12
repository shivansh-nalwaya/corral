import { type ReactNode, useEffect, useState } from 'react'
import type { CorralState, Workspace } from '../../../shared/types'
import { inFolder, primaryPort, since, sortAgents } from '../useCorral'
import type { Selection } from './Sidebar'
import { AgentRow, ShellRow } from './Overview'
import { Icon, IconButton, copy, splitUnit, tildify } from './ui'

interface Props {
  workspace: Workspace
  state: CorralState
  onSelect: (s: Selection, opts?: { split?: boolean }) => void
  onNewAgent: () => void
  toolbar?: ReactNode
}

export function WorkspaceView({ workspace, state, onSelect, onNewAgent, toolbar }: Props) {
  const agents = sortAgents(state.agents.filter((a) => inFolder(a.cwd, workspace.folder)))
  const shells = state.shells.filter((s) => inFolder(s.cwd, workspace.folder))
  const running = shells.filter((s) => s.running)
  const cpu = shells.reduce((n, s) => n + (s.cpu ?? 0), 0)
  const mem = shells.reduce((n, s) => n + (s.memMB ?? 0), 0)
  const oldest = Math.min(...shells.filter((s) => s.startedAt).map((s) => s.startedAt!))
  const withPids = shells.filter((s) => s.pid).length
  const link = running.find((s) => s.ports.length)

  const [name, setName] = useState(workspace.name)
  useEffect(() => setName(workspace.name), [workspace.name])
  const update = (patch: Partial<Workspace>) => void window.corral.request('workspace.update', { id: workspace.id, ...patch })

  return (
    <div className="view workspace-view">
      <header className="view-header">
        <div className="view-title">
          <span className="tile">{workspace.name.slice(0, 1).toUpperCase()}</span>
          <div className="view-title-text">
            <div className="title-line">
              <h1>{workspace.name}</h1>
            </div>
            <p className="subtitle">{tildify(workspace.folder)}</p>
          </div>
        </div>
        <div className="actions">
          <IconButton label="Open in editor" className="hide-compact" onClick={() => window.corral.openIn('editor', workspace.folder)}>
            {Icon.code({ size: 17 })}
          </IconButton>
          <IconButton label="Open in iTerm" className="hide-compact" onClick={() => window.corral.openIn('iterm', workspace.folder)}>
            {Icon.terminal({ size: 17 })}
          </IconButton>
          <IconButton label="New agent" tone="primary" onClick={onNewAgent}>
            {Icon.plus({ size: 16 })}
          </IconButton>
          {toolbar && <span className="vsep hide-compact" aria-hidden="true" />}
          {toolbar}
        </div>
      </header>

      <div className="ws-layout">
        <div className="ws-main">
          <section className="cards narrow" aria-label="Workspace stats">
            <Stat label="Uptime" value={Number.isFinite(oldest) ? since(oldest) : '—'} sub={Number.isFinite(oldest) ? `Since ${new Date(oldest).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''} />
            <Stat label="CPU" value={`${cpu.toFixed(0)}%`} sub="Across services" />
            <Stat label="Memory" value={`${mem} MB`} sub={`${withPids} process${withPids === 1 ? '' : 'es'}`} />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>
                Services <span className="muted">· {running.length} running</span>
              </h2>
            </div>
            {shells.map((s) => (
              <ShellRow key={s.id} shell={s} onSelect={onSelect} />
            ))}
            {!shells.length && <p className="panel-empty">No services in this folder</p>}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>
                Agents <span className="muted">· {agents.length}</span>
              </h2>
              <span className="muted">Context</span>
            </div>
            {agents.map((a) => (
              <AgentRow key={a.id} agent={a} onSelect={onSelect} />
            ))}
            {!agents.length && <p className="panel-empty">No agents in this folder</p>}
          </section>
        </div>

        <aside className="ws-side hide-compact" aria-label="Workspace settings">
          <section className="card">
            <h2>Workspace</h2>
            <div className="field">
              <label htmlFor={`ws-name-${workspace.id}`}>Name</label>
              <input
                id={`ws-name-${workspace.id}`}
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name.trim() && name !== workspace.name && update({ name })}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
            </div>
            <div className="field">
              <span>Folder</span>
              <div className="folder-line">
                <span className="mono" title={workspace.folder}>
                  {tildify(workspace.folder)}
                </span>
                <button
                  className="text-btn"
                  onClick={async () => {
                    const folder = await window.corral.pickFolder()
                    if (folder) update({ folder })
                  }}
                >
                  Change…
                </button>
              </div>
            </div>
          </section>
          {link && (
            <section className="card">
              <h2>Link</h2>
              <div className="input-box">
                <button className="grow mono ellipsis" style={{ textAlign: 'left', fontSize: 12.5 }} onClick={() => window.corral.openExternal(`http://localhost:${link.ports[0]}`)}>
                  localhost{primaryPort(link)}
                </button>
                <button className="icon-btn sm" aria-label="Copy link" title="Copy link" onClick={() => copy(`http://localhost:${link.ports[0]}`)}>
                  {Icon.copy({ size: 14 })}
                </button>
              </div>
            </section>
          )}
          <button
            className="text-btn danger"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => confirm(`Remove workspace "${workspace.name}"? Nothing on disk is touched.`) && void window.corral.request('workspace.remove', { id: workspace.id })}
          >
            {Icon.trash()}
            Remove workspace…
          </button>
        </aside>
      </div>
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const [n, unit] = splitUnit(value)
  return (
    <div className="card">
      <span className="card-label">{label}</span>
      <span className="card-value">
        {n}
        {unit && <span className="unit">{unit}</span>}
      </span>
      {sub && <span className="card-sub">{sub}</span>}
    </div>
  )
}
