import type { AccountUsage, UsageWindow } from '../../../shared/types'
import { STATUS_LABEL, since, sortAgents, useCorralState } from '../useCorral'
import { Acct, Icon } from './ui'

/** Tray dropdown: agents, usage limits (requirements §9.2). */
export function MenuBar() {
  const state = useCorralState()
  const agents = sortAgents(state.agents)

  return (
    <div className="menubar">
      <section>
        <h5 className="eyebrow">Agents</h5>
        {agents.map((a) => (
          <button key={a.id} className="row" onClick={() => window.corral.openMain()}>
            <span className={`dot ${a.status}`} />
            <span className="row-name">{a.name}</span>
            <Acct id={a.accountId} />
            <span className="row-meta">
              {STATUS_LABEL[a.status]}
              {a.status !== 'idle' && ` ${since(a.statusSince)}`}
            </span>
          </button>
        ))}
        {!agents.length && <p className="empty-note">No agents</p>}
      </section>

      <section>
        <h5 className="eyebrow">Usage limits</h5>
        {state.accounts.map((a) => (
          <UsageRow key={a.id} label={a.id} usage={state.usage.find((u) => u.accountId === a.id)} />
        ))}
      </section>

      <footer>
        <button className="text-btn" onClick={() => window.corral.openMain()}>
          Open Corral
        </button>
        <button className="text-btn danger" onClick={() => window.corral.quitAll()}>
          Quit…
        </button>
      </footer>
    </div>
  )
}

function UsageRow({ label, usage }: { label: string; usage?: AccountUsage }) {
  return (
    <div className="usage-row">
      <Acct id={label} />
      {usage?.monthly && !usage.fiveHour && !usage.weekly ? (
        <Bar title="30d" w={usage.monthly} />
      ) : usage?.fiveHour || usage?.weekly ? (
        <>
          <Bar title="5h" w={usage.fiveHour} />
          <Bar title="week" w={usage.weekly} />
        </>
      ) : (
        <span className="muted" style={{ fontSize: 11.5, gridColumn: 'span 2' }}>{usage?.error ?? 'loading…'}</span>
      )}
    </div>
  )
}

function Bar({ title, w }: { title: string; w?: UsageWindow }) {
  const pct = Math.round(w?.usedPct ?? 0)
  const level = pct >= 95 ? 'crit' : pct >= 80 ? 'warn' : 'ok'
  return (
    <div className="usage-meter" title={w?.resetsAt ? `resets ${new Date(w.resetsAt).toLocaleString()}` : ''}>
      <span>{title}</span>
      <span className="bar">
        <span className={level === 'ok' ? '' : level} style={{ width: `${pct}%` }} />
      </span>
      <span className="mono">{w ? `${pct}%` : '—'}</span>
    </div>
  )
}
