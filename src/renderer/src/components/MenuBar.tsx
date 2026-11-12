import type { AccountUsage, UsageWindow } from '../../../shared/types'
import { STATUS_LABEL, primaryPort, since, sortAgents, useCorralState } from '../useCorral'

/** Tray dropdown: agents, servers, usage limits (requirements §9.2). */
export function MenuBar() {
  const state = useCorralState()
  const agents = sortAgents(state.agents)
  const shells = state.shells.filter((s) => s.running)

  return (
    <div className="menubar">
      <section>
        <h5>Agents</h5>
        {agents.map((a) => (
          <button key={a.id} className="row" onClick={() => window.corral.openMain()}>
            <span className={`dot ${a.status}`} />
            <span className="row-name">{a.name}</span>
            <span className="row-meta">
              {a.accountId} · {STATUS_LABEL[a.status]} {since(a.statusSince)}
            </span>
          </button>
        ))}
        {!agents.length && <p className="muted small pad">No agents</p>}
      </section>

      <section>
        <h5>Servers</h5>
        {shells.map((s) => (
          <div key={s.id} className="row static">
            <span className="dot idle" />
            <span className="row-name">{s.name}</span>
            <span className="row-meta mono">{primaryPort(s)}</span>
            {s.source === 'defined' && (
              <button className="icon-btn" title="Restart" onClick={() => window.corral.request('shell.restart', { id: s.id })}>
                ↻
              </button>
            )}
          </div>
        ))}
        {!shells.length && <p className="muted small pad">Nothing running</p>}
      </section>

      <section>
        <h5>Usage limits</h5>
        {state.accounts.map((a) => (
          <UsageRow key={a.id} label={a.label} usage={state.usage.find((u) => u.accountId === a.id)} />
        ))}
      </section>

      <footer>
        <button className="link" onClick={() => window.corral.openMain()}>
          Open Corral
        </button>
        <button className="link danger" onClick={() => window.corral.quitAll()}>
          Quit…
        </button>
      </footer>
    </div>
  )
}

function UsageRow({ label, usage }: { label: string; usage?: AccountUsage }) {
  return (
    <div className="usage-row">
      <span className="usage-label">{label}</span>
      {usage?.fiveHour || usage?.weekly ? (
        <>
          <Bar title="5h" w={usage.fiveHour} />
          <Bar title="week" w={usage.weekly} />
        </>
      ) : (
        <span className="muted small">{usage?.error ?? 'loading…'}</span>
      )}
    </div>
  )
}

function Bar({ title, w }: { title: string; w?: UsageWindow }) {
  const pct = Math.round(w?.usedPct ?? 0)
  const level = pct >= 95 ? 'crit' : pct >= 80 ? 'warn' : 'ok'
  return (
    <div className="bar" title={w?.resetsAt ? `resets ${new Date(w.resetsAt).toLocaleString()}` : ''}>
      <span className="bar-title">{title}</span>
      <span className="bar-track">
        <span className={`bar-fill ${level}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="bar-pct mono">{w ? `${pct}%` : '—'}</span>
    </div>
  )
}
