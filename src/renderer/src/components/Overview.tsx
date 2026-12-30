import type { Agent, CorralState } from '../../../shared/types'
import { since, sortAgents, useNow } from '../useCorral'
import type { Selection } from './Sidebar'
import { Acct, Dot, Icon, IconButton, STATUS_WORD, fmtCost, fmtTokens, tildify } from './ui'

interface Props {
  state: CorralState
  onSelect: (s: Selection, opts?: { split?: boolean }) => void
  onNewAgent: () => void
  onSplit: () => void
  onDropItem: (raw: string) => void
}

/** Home screen when no pane shows anything: agents and what needs attention. */
export function Overview({ state, onSelect, onNewAgent, onSplit, onDropItem }: Props) {
  const agents = sortAgents(state.agents)
  const working = agents.filter((a) => a.status === 'running').length
  const waiting = agents.filter((a) => a.status === 'waiting').length
  const idle = agents.length - working - waiting
  const spend = agents.reduce((n, a) => n + (a.stats?.costUSD ?? 0), 0)
  const tokIn = agents.reduce((n, a) => n + (a.stats ? a.stats.input + a.stats.cacheRead + a.stats.cacheWrite : 0), 0)
  const tokOut = agents.reduce((n, a) => n + (a.stats?.output ?? 0), 0)

  const attention = agents
    .filter((a) => a.status === 'waiting')
    .map((a) => ({ key: a.id, tone: 'waiting', name: a.name, label: 'Needs input', tc: 'tone-bad', open: { kind: 'agent', id: a.id } as Selection }))

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div
      className="view overview"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData('application/x-corral-item')
        if (raw) onDropItem(raw)
      }}
    >
      <header className="overview-header">
        <div>
          <p>{today}</p>
          <h1>Overview</h1>
        </div>
        <div className="actions">
          <IconButton label="Split view (⌘D)" onClick={onSplit}>
            {Icon.splitRow()}
          </IconButton>
          <IconButton label="New agent (⌘N)" tone="primary" onClick={onNewAgent}>
            {Icon.plus({ size: 16 })}
          </IconButton>
        </div>
      </header>

      <section className="cards" aria-label="Summary">
        <div className="card">
          <span className="card-label">Agents</span>
          <span className="card-value">{agents.length}</span>
          <div className="legend">
            {working > 0 && (
              <span>
                <Dot tone="running" small />
                {working} working
              </span>
            )}
            {waiting > 0 && (
              <span>
                <Dot tone="bad" small />
                {waiting} waiting
              </span>
            )}
            <span>
              <Dot tone="ok" small />
              {idle} idle
            </span>
          </div>
        </div>
        <div className="card">
          <span className="card-label">Agent spend</span>
          <span className="card-value" title="Estimate at API list prices">
            {fmtCost(spend)}
          </span>
          <span className="card-sub mono">
            {fmtTokens(tokIn)} in · {fmtTokens(tokOut)} out
          </span>
        </div>
      </section>

      <div className="two-col">
        <div className="col">
          <section className="panel">
            <div className="panel-head">
              <h2>Agents</h2>
              <span className="muted">Context</span>
            </div>
            {agents.map((a) => (
              <AgentRow key={a.id} agent={a} onSelect={onSelect} detailed />
            ))}
            {!agents.length && <p className="panel-empty">No agents running</p>}
          </section>
        </div>

        <section className="panel">
          <div className="panel-head">
            <h2>Needs attention</h2>
            {attention.length > 0 && <span className="count" style={{ fontSize: 11, padding: '2px 8px' }}>{attention.length}</span>}
          </div>
          {attention.map((x) => (
            <button key={x.key} className="list-row tight" onClick={() => onSelect(x.open)}>
              <Dot tone={x.tone} />
              <span className="grow ellipsis" style={{ fontSize: 13 }}>
                {x.name}
              </span>
              <span className={x.tc} style={{ fontSize: 12.5 }}>
                {x.label}
              </span>
            </button>
          ))}
          {!attention.length && <p className="panel-empty">All clear</p>}
        </section>
      </div>

      <footer className="shortcuts">
        <span>
          <kbd className="outlined">⌥ Space</kbd>
          <kbd className="outlined">⌘K</kbd>
          Search
        </span>
        <span>
          <kbd className="outlined">⌘N</kbd>
          New agent
        </span>
        <span>
          <kbd className="outlined">⌘D</kbd>
          Split
        </span>
        <span>
          <kbd className="outlined">⌘-click</kbd>
          Open in a split
        </span>
        <span>
          <kbd className="outlined">⌘ ← ↑ ↓ →</kbd>
          Switch pane
        </span>
        <span>
          <kbd className="outlined">⇧⌘M</kbd>
          Minimize
        </span>
        <span>
          <kbd className="outlined">⇧⌘↩</kbd>
          Maximize
        </span>
      </footer>
    </div>
  )
}

/** Agent list row with a context meter (overview, workspace). */
export function AgentRow({ agent: a, onSelect, detailed }: { agent: Agent; onSelect: (s: Selection, opts?: { split?: boolean }) => void; detailed?: boolean }) {
  const ctx = a.stats?.contextTokens && a.stats.contextWindow ? Math.round((a.stats.contextTokens / a.stats.contextWindow) * 100) : undefined
  const model = a.stats?.model?.replace(/^claude-/, '')
  useNow(a.status === 'idle' ? null : 1000)
  const sub = a.status === 'idle' ? `${STATUS_WORD.idle} · ${tildify(a.cwd)}` : `${STATUS_WORD[a.status]} · ${since(a.statusSince)}${detailed && model ? ` · ${model}` : ''}`
  return (
    <button className="list-row" onClick={(e) => onSelect({ kind: 'agent', id: a.id }, { split: e.metaKey })}>
      <Dot tone={a.status} />
      <div className="stack">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="name">{a.name}</span>
          <Acct id={a.accountId} />
        </div>
        <span className="sub">{sub}</span>
      </div>
      {ctx !== undefined ? (
        <div className="ctx">
          <div className="bar">
            <span className={ctx >= 90 ? 'crit' : 'warn'} style={{ width: `${Math.min(100, ctx)}%` }} />
          </div>
          <span className="mono">{ctx}%</span>
        </div>
      ) : (
        <span className="ctx muted" style={{ justifyContent: 'flex-end' }}>
          —
        </span>
      )}
    </button>
  )
}
