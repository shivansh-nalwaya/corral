import type { Agent, CorralState, Shell } from '../../../shared/types'
import { primaryPort, since, sortAgents, useNow } from '../useCorral'
import type { Selection } from './Sidebar'
import { Acct, Dot, Icon, IconButton, STATUS_WORD, composeIssues, fmtCost, fmtTokens, tildify } from './ui'

interface Props {
  state: CorralState
  onSelect: (s: Selection, opts?: { split?: boolean }) => void
  onNewAgent: () => void
  onSplit: () => void
  onDropItem: (raw: string) => void
}

/** Home screen when no pane shows anything: what is running and what needs attention. */
export function Overview({ state, onSelect, onNewAgent, onSplit, onDropItem }: Props) {
  const agents = sortAgents(state.agents)
  const running = state.shells.filter((s) => s.running)
  const working = agents.filter((a) => a.status === 'running').length
  const waiting = agents.filter((a) => a.status === 'waiting').length
  const idle = agents.length - working - waiting
  const compose = state.shells.filter((s) => s.source === 'compose')
  const containers = compose.flatMap((s) => s.containers ?? [])
  const up = containers.filter((c) => c.state === 'running').length
  const unhealthy = containers.filter((c) => c.state === 'running' && c.health === 'unhealthy').length
  const exited = containers.length - up
  const spend = agents.reduce((n, a) => n + (a.stats?.costUSD ?? 0), 0)
  const tokIn = agents.reduce((n, a) => n + (a.stats ? a.stats.input + a.stats.cacheRead + a.stats.cacheWrite : 0), 0)
  const tokOut = agents.reduce((n, a) => n + (a.stats?.output ?? 0), 0)
  const bySource = (src: Shell['source']) => running.filter((s) => s.source === src).length

  const attention: { key: string; tone: string; name: string; label: string; tc: string; open: Selection; mono: boolean }[] = [
    ...agents
      .filter((a) => a.status === 'waiting')
      .map((a) => ({ key: a.id, tone: 'waiting', name: a.name, label: 'Needs input', tc: 'tone-bad', open: { kind: 'agent', id: a.id } as Selection, mono: false })),
    ...compose.flatMap((s) =>
      composeIssues(s).map((c) => ({
        key: s.id + c.name,
        tone: c.dot,
        name: c.name,
        label: c.health,
        tc: c.tone === 'bad' ? 'tone-bad' : 'tone-off',
        open: { kind: 'shell', id: s.id } as Selection,
        mono: true
      }))
    )
  ]

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  const sources = [bySource('defined') && `${bySource('defined')} defined`, bySource('detected') && `${bySource('detected')} detected`, bySource('compose') && `${bySource('compose')} compose`].filter(Boolean)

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
          <IconButton label="New agent" tone="primary" onClick={onNewAgent}>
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
          <span className="card-label">Servers running</span>
          <span className="card-value">{running.length}</span>
          <span className="card-sub">{sources.join(' · ') || 'None'}</span>
        </div>
        <div className="card">
          <span className="card-label">Containers</span>
          <span className="card-value">
            {up}
            <span className="dim"> / {containers.length}</span>
          </span>
          <span className={`card-sub${unhealthy || exited ? ' tone-bad' : ''}`}>
            {unhealthy || exited ? [unhealthy && `${unhealthy} unhealthy`, exited && `${exited} exited`].filter(Boolean).join(' · ') : containers.length ? 'All healthy' : 'No compose projects'}
          </span>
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
          <section className="panel">
            <div className="panel-head">
              <h2>Servers</h2>
              <span className="muted">{running.length} running</span>
            </div>
            {running.map((s) => (
              <ShellRow key={s.id} shell={s} onSelect={onSelect} />
            ))}
            {!running.length && <p className="panel-empty">Nothing running</p>}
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
              <span className={`grow ellipsis${x.mono ? ' mono' : ''}`} style={{ fontSize: 13 }}>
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
          <kbd className="outlined">⌘D</kbd>
          Split
        </span>
        <span>
          <kbd className="outlined">⌘-click</kbd>
          Open in a split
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

/** Server list row: name, what it is, memory and port. */
export function ShellRow({ shell: s, onSelect }: { shell: Shell; onSelect: (s: Selection, opts?: { split?: boolean }) => void }) {
  const total = s.containers?.length ?? 0
  const up = s.containers?.filter((c) => c.state === 'running').length ?? 0
  const sub =
    s.source === 'compose'
      ? `docker compose · ${total} container${total === 1 ? '' : 's'}`
      : `${shortCmd(s.command) || s.name} · ${s.source}`
  return (
    <button className="list-row" onClick={(e) => onSelect({ kind: 'shell', id: s.id }, { split: e.metaKey })}>
      <Dot tone={s.running ? 'ok' : 'off'} />
      <div className="stack">
        <span className="name">{s.name}</span>
        <span className="sub">{sub}</span>
      </div>
      {s.source === 'compose' ? (
        <span className="mono muted" style={{ fontSize: 12 }}>
          {up} / {total} up
        </span>
      ) : (
        <>
          {s.memMB !== undefined && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-2)' }}>
              {s.memMB} MB
            </span>
          )}
          {s.ports.length > 0 && <span className="port">{primaryPort(s)}</span>}
        </>
      )}
    </button>
  )
}

function shortCmd(cmd?: string): string {
  if (!cmd) return ''
  const parts = cmd.split(/\s+/)
  const i = /(^|\/)(node|bun|deno|python3?)$/.test(parts[0]) && parts.length > 1 ? 1 : 0
  if (parts[i]) parts[i] = parts[i].split('/').pop()!
  return parts.slice(i, i + 3).join(' ')
}
