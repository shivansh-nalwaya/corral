import { type ReactNode, useState } from 'react'
import type { Agent, CorralState } from '../../../shared/types'
import { STATUS_LABEL, since } from '../useCorral'
import { EditableTitle } from './EditableTitle'
import type { Selection } from './Sidebar'
import { Terminal } from './Terminal'

interface Props {
  agent: Agent
  state: CorralState
  onSelect: (s: Selection) => void
  /** pane controls, rendered at the end of the header */
  toolbar?: ReactNode
  /** this pane has focus: the terminal takes keyboard input */
  focused?: boolean
}

export function AgentView({ agent, onSelect, toolbar, focused = true }: Props) {
  const [mode, setMode] = useState<'terminal' | 'chat'>('terminal')
  const ports = agent.ports ?? []
  const st = agent.stats
  const ctxPct = st?.contextTokens && st.contextWindow ? (st.contextTokens / st.contextWindow) * 100 : undefined

  const rename = (name: string) => void window.corral.request('agent.rename', { key: agent.sessionId ?? agent.id, name })
  const interrupt = () => agent.ptyId && window.corral.request('pty.write', { ptyId: agent.ptyId, data: '\x1b' })
  const kill = () => {
    if (agent.ptyId && confirm(`End ${agent.name}?`)) void window.corral.request('pty.kill', { ptyId: agent.ptyId })
  }
  const [takeOverError, setTakeOverError] = useState<string | null>(null)
  const [takingOver, setTakingOver] = useState(false)
  const canTakeOver = !!agent.sessionId && !!agent.accountId && !takingOver
  const takeOver = async () => {
    const ok = confirm(
      `Take over "${agent.name}"?\n\nCorral will stop the claude process running outside Corral (PID ${agent.pid ?? '?'}) ` +
        `and resume the same session here. Its iTerm tab will drop back to the shell.`
    )
    if (!ok) return
    setTakingOver(true)
    setTakeOverError(null)
    try {
      const next = await window.corral.request<Agent>('agent.takeOver', { id: agent.id })
      onSelect({ kind: 'agent', id: next.id })
    } catch (e) {
      setTakeOverError((e as Error).message)
      setTakingOver(false)
    }
  }

  return (
    <div className="agent-view">
      <header className="detail-header">
        <span className={`dot lg ${agent.status}`} />
        <div className="header-text">
          <EditableTitle value={agent.name} onSave={rename} />
          <p className="muted mono small">
            {agent.accountId ?? 'unknown account'} · {agent.cwd} · {STATUS_LABEL[agent.status]} {since(agent.statusSince)}
            {agent.statusSource === 'estimated' && ' (estimated)'}
            {/* With several panes the stat cards are hidden; show the key numbers inline. */}
            {ctxPct !== undefined && <span className="compact-only"> · ctx {Math.round(ctxPct)}%</span>}
            {st && <span className="compact-only"> · ${st.costUSD < 10 ? st.costUSD.toFixed(2) : Math.round(st.costUSD)}</span>}
            {ports.length > 0 && <span className="compact-only"> · {ports.map((p) => `:${p}`).join(' ')}</span>}
          </p>
        </div>
        <div className="header-actions">
          {agent.owned && (
            <div className="segmented small">
              <button className={mode === 'terminal' ? 'on' : ''} onClick={() => setMode('terminal')}>
                Terminal
              </button>
              <button className={mode === 'chat' ? 'on' : ''} onClick={() => setMode('chat')}>
                Chat
              </button>
            </div>
          )}
          <button className="btn hide-compact" onClick={() => window.corral.openIn('editor', agent.cwd)}>
            Open in editor
          </button>
          {agent.owned ? (
            <>
              <button className="btn" onClick={interrupt} title="Send Esc">
                Interrupt
              </button>
              <button className="btn danger" onClick={kill}>
                Kill
              </button>
            </>
          ) : (
            <button
              className="btn primary"
              onClick={takeOver}
              disabled={!canTakeOver}
              title={agent.sessionId ? 'Resume this session inside Corral' : 'Session id not found yet'}
            >
              {takingOver ? 'Taking over…' : 'Take over'}
            </button>
          )}
          {toolbar}
        </div>
      </header>

      <div className="cards">
        <div className="card">
          <span className="card-label">Context</span>
          {ctxPct !== undefined ? (
            <>
              <span className={`card-value${ctxPct >= 80 ? ' warn' : ''}`}>{ctxPct < 10 ? ctxPct.toFixed(1) : Math.round(ctxPct)}%</span>
              <span className="card-sub muted mono">
                {fmtTokens(st!.contextTokens!)} / {fmtTokens(st!.contextWindow!)}
                {st!.model && ` · ${st!.model.replace(/^claude-/, '')}`}
              </span>
            </>
          ) : (
            <span className="card-value muted">—</span>
          )}
        </div>
        <div className="card">
          <span className="card-label">Tokens / cost</span>
          {st ? (
            <>
              <span className="card-value" title="Estimate at API list prices">
                ${st.costUSD < 10 ? st.costUSD.toFixed(2) : Math.round(st.costUSD)}
              </span>
              <span
                className="card-sub muted mono"
                title={`input ${st.input.toLocaleString()} · cache write ${st.cacheWrite.toLocaleString()} · cache read ${st.cacheRead.toLocaleString()} · output ${st.output.toLocaleString()}`}
              >
                {fmtTokens(st.input + st.cacheWrite + st.cacheRead)} in · {fmtTokens(st.output)} out
              </span>
            </>
          ) : (
            <span className="card-value muted">—</span>
          )}
        </div>
        <div className="card">
          <span className="card-label">Ports</span>
          {ports.length ? (
            <span className="card-value mono">{ports.map((p) => `:${p}`).join(' ')}</span>
          ) : (
            <span className="card-value muted">—</span>
          )}
        </div>
      </div>

      <div className="glass pane">
        {!agent.owned && (
          <div className="empty small">
            <p>Started outside Corral. Status is shown here; take it over to chat.</p>
            {takeOverError && <p className="error small">{takeOverError}</p>}
          </div>
        )}
        {agent.owned && agent.ptyId && mode === 'terminal' && <Terminal ptyId={agent.ptyId} focused={focused} />}
        {agent.owned && mode === 'chat' && (
          <div className="empty small">
            <p>Native chat view — not built yet.</p>
            <p className="muted">Will render the same session from its transcript, with clickable answers (requirements CH3–CH4).</p>
          </div>
        )}
      </div>
    </div>
  )
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`
  return String(n)
}
