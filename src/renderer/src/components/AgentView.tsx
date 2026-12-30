import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Agent, CorralState, SubagentInfo } from '../../../shared/types'
import { since, useNow } from '../useCorral'
import { EditableTitle } from './EditableTitle'
import type { Selection } from './Sidebar'
import { Terminal } from './Terminal'
import { AgentTile } from './AgentLook'
import { Acct, Dot, Icon, IconButton, STATUS_WORD, fmtTokens, tildify } from './ui'

interface Props {
  agent: Agent
  state: CorralState
  onSelect: (s: Selection) => void
  /** pane controls, rendered at the end of the header */
  toolbar?: ReactNode
  /** this pane has focus: the terminal takes keyboard input */
  focused?: boolean
  /** collapsed to the header alone */
  minimized?: boolean
  onToggleMinimized?: () => void
}

export function AgentView({ agent, state, onSelect, toolbar, focused = true, minimized = false, onToggleMinimized }: Props) {
  const st = agent.stats
  const ctxPct = st?.contextTokens && st.contextWindow ? (st.contextTokens / st.contextWindow) * 100 : undefined
  const account = state.accounts.find((a) => a.id === agent.accountId)
  const model = st?.model?.replace(/^claude-/, '')

  const rename = (name: string) => void window.corral.request('agent.rename', { key: agent.sessionId ?? agent.id, name })
  const muted = useMuted(agent)
  const toggleMute = () => {
    if (!muted) return setMuted(agent.sessionId ?? agent.id, true)
    // it may have been muted under its agent id before the session id was known
    setMuted(agent.id, false)
    if (agent.sessionId) setMuted(agent.sessionId, false)
  }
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
  const takeOverBtn = (label: string) => (
    <button
      className="btn primary"
      onClick={takeOver}
      disabled={!canTakeOver}
      title={agent.sessionId ? 'Resume this session inside Corral' : 'Session id not found yet'}
    >
      {takingOver ? 'Taking over…' : label}
    </button>
  )

  // Idle needs no timer (the pill says it); active states tick so the duration stays current.
  useNow(agent.status === 'idle' ? null : 1000)
  const statusLine = `${STATUS_WORD[agent.status].toLowerCase()}${agent.status === 'idle' ? '' : ` ${since(agent.statusSince)}`}${agent.statusSource === 'estimated' ? ' (estimated)' : ''}`
  const tasks = agent.tasks ?? []
  const subagents = (st?.subagents ?? []).slice(0, 4)

  return (
    <div className="view agent-view">
      <header className="view-header">
        <div className="view-title">
          <AgentTile agent={agent} />
          <span className="compact-dot">
            <Dot tone={agent.status} />
          </span>
          <div className="view-title-text">
            <div className="title-line">
              <EditableTitle value={agent.name} onSave={rename} />
              <Acct id={agent.accountId} />
              <span className={`pill ${agent.status} hide-compact`}>{STATUS_WORD[agent.status]}</span>
            </div>
            <p className="subtitle">
              {tildify(agent.cwd)}
              {agent.status !== 'idle' && <span className="hide-compact"> · {statusLine}</span>}
              {ctxPct !== undefined && <span className="compact-dot-inline"> · {Math.round(ctxPct)}% context</span>}
            </p>
          </div>
        </div>
        <div className="actions">
          <IconButton label="Open in editor" className="hide-compact" onClick={() => window.corral.openIn('editor', agent.cwd)}>
            {Icon.code({ size: 17 })}
          </IconButton>
          <IconButton
            label={muted ? 'Notifications off — click to turn on' : 'Notifications on — click to turn off'}
            className={muted ? 'off' : ''}
            aria-pressed={!muted}
            onClick={toggleMute}
          >
            {muted ? Icon.bellOff({ size: 17 }) : Icon.bell({ size: 17 })}
          </IconButton>
          {onToggleMinimized && (
            <IconButton label={minimized ? 'Expand (⇧⌘M)' : 'Minimize (⇧⌘M)'} onClick={onToggleMinimized}>
              {minimized ? Icon.expand({ size: 17 }) : Icon.minimize({ size: 17 })}
            </IconButton>
          )}
          {agent.owned ? (
            <IconButton label="Kill agent" tone="danger" onClick={kill}>
              {Icon.power({ size: 17 })}
            </IconButton>
          ) : (
            <IconButton
              label={takingOver ? 'Taking over…' : agent.sessionId ? 'Take over — resume this session inside Corral' : 'Take over (session id not found yet)'}
              tone="primary"
              onClick={takeOver}
              disabled={!canTakeOver}
            >
              {Icon.takeOver({ size: 17 })}
            </IconButton>
          )}
          <span className="vsep hide-compact" aria-hidden="true" />
          <DetailsButton agent={agent} configDir={account?.configDir} model={model} window={st?.contextWindow} statusLine={statusLine} />
          {toolbar}
        </div>
      </header>

      {!minimized && (
        <>
          <section className="cards wide" aria-label="Agent stats">
            <div className="card stat yellow">
              <div className="stat-head">
                <span className="stat-icon">{Icon.gauge()}</span>
                <h2>Context</h2>
                {model && <span className="mono">{model}</span>}
              </div>
              {ctxPct !== undefined ? (
                <>
                  <div className="big">
                    <span style={{ color: '#F5C164' }}>
                      {ctxPct < 10 ? ctxPct.toFixed(1) : Math.round(ctxPct)}
                      <small>%</small>
                    </span>
                    <span>used</span>
                  </div>
                  <div className="bar lg">
                    <span className={ctxPct >= 90 ? 'crit' : 'warn'} style={{ width: `${Math.min(100, ctxPct)}%` }} />
                  </div>
                  <span className="card-sub mono">
                    {fmtTokens(st!.contextTokens!)} / {fmtTokens(st!.contextWindow!)} tokens
                  </span>
                </>
              ) : (
                <span className="card-value muted">—</span>
              )}
            </div>

            <div className="card stat blue">
              <div className="stat-head">
                <span className="stat-icon">{Icon.arrows()}</span>
                <h2>Tokens</h2>
                <span className="mono" title="Estimate at API list prices">
                  {st ? `$${st.costUSD < 10 ? st.costUSD.toFixed(2) : Math.round(st.costUSD)}` : 'this session'}
                </span>
              </div>
              {st ? (
                <>
                  <div className="big">
                    <span style={{ color: '#9DB8FF' }}>{fmtTokens(st.input + st.cacheWrite + st.cacheRead + st.output)}</span>
                    <span>total</span>
                  </div>
                  <TokenBar input={st.input + st.cacheWrite + st.cacheRead} output={st.output} />
                  <div
                    className="kv"
                    title={`input ${st.input.toLocaleString()} · cache write ${st.cacheWrite.toLocaleString()} · cache read ${st.cacheRead.toLocaleString()} · output ${st.output.toLocaleString()}`}
                  >
                    <div>
                      <span className="swatch" style={{ background: 'var(--blue)' }} />
                      Input
                      <span className="mono">{fmtTokens(st.input + st.cacheWrite + st.cacheRead)}</span>
                    </div>
                    <div>
                      <span className="swatch" style={{ background: 'var(--purple)' }} />
                      Output
                      <span className="mono">{fmtTokens(st.output)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <span className="card-value muted">—</span>
              )}
            </div>

            <div className="card stat green">
              <div className="stat-head">
                <span className="stat-icon">{Icon.terminal({ size: 17, strokeWidth: 2 })}</span>
                <h2>Background tasks</h2>
                <span className="mono" style={{ color: tasks.length ? '#6FE3A8' : undefined }}>
                  {tasks.length ? `${tasks.length} running` : 'none'}
                </span>
              </div>
              {tasks.length ? (
                <div className="mini-list">
                  {tasks.slice(0, 4).map((t) => (
                    <div key={t.pid} className="mini-row">
                      <Dot tone="ok" small />
                      <div>
                        <code className="ellipsis" title={t.command}>
                          {shortCommand(t.command)}
                        </code>
                        <span className="meta">
                          {t.startedAt ? since(t.startedAt) : ''}
                          {t.startedAt && t.ports.length ? ' · ' : ''}
                          {t.ports.length
                            ? t.ports.map((p, i) => (
                                <span key={p}>
                                  {i > 0 && ' · '}
                                  <button className="link-btn" onClick={() => window.corral.openExternal(`http://localhost:${p}`)}>
                                    :{p}
                                  </button>
                                </span>
                              ))
                            : null}
                        </span>
                      </div>
                      <button
                        className="icon-btn sm"
                        aria-label={`Stop ${shortCommand(t.command)}`}
                        title="Stop"
                        onClick={() =>
                          confirm(`Stop ${shortCommand(t.command)} (PID ${t.pid})?`) && void window.corral.request('process.killTree', { pid: t.pid })
                        }
                      >
                        {Icon.stop({ size: 11 })}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="card-sub muted">Nothing running in the background</span>
              )}
            </div>

            {subagents.length > 0 && (
              <div className="card stat purple">
                <div className="stat-head">
                  <span className="stat-icon">{Icon.branch()}</span>
                  <h2>Sub-agents</h2>
                  <SubagentCount list={st!.subagents!} />
                </div>
                <div className="mini-list">
                  {subagents.map((s) => {
                    const state = subagentState(s)
                    return (
                      <div key={s.id} className="mini-row">
                        <Dot tone={state === 'Running' ? 'running' : state === 'Done' ? 'ok' : 'off'} small />
                        <div>
                          <span className="title ellipsis">{s.description}</span>
                          <span className="meta mono">
                            {s.agentType} · {duration(s)}
                          </span>
                        </div>
                        <span className={`state ${state === 'Running' ? 'tone-running' : state === 'Done' ? 'tone-ok' : 'tone-dim'}`}>{state}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="panel fill">
            <div className="panel-head hide-head">
              <h2>Session</h2>
              <span className="muted">{agent.owned ? 'Live' : 'Read-only'}</span>
            </div>
            {!agent.owned && (
              <div className="empty-state">
                <span className="tile">{Icon.terminal({ size: 22 })}</span>
                <h3>Started outside Corral</h3>
                <p>Status is mirrored here while it runs. Take it over to chat with the agent from this window.</p>
                {takeOverError && <p className="error">{takeOverError}</p>}
                <span className="hide-compact">{takeOverBtn('Take over session')}</span>
              </div>
            )}
            {agent.owned && agent.ptyId && <Terminal ptyId={agent.ptyId} focused={focused} />}
          </section>
        </>
      )}
    </div>
  )
}

// Muted sessions live in the main process (it sends the notifications); mirrored here.
let mutedKeys = new Set<string>()
const mutedListeners = new Set<() => void>()
const setMutedKeys = (keys: string[]) => {
  mutedKeys = new Set(keys)
  mutedListeners.forEach((l) => l())
}
void window.corral.getMuted().then(setMutedKeys)
window.corral.on('app:muted', (keys) => setMutedKeys(keys as string[]))

function setMuted(key: string, on: boolean): void {
  const next = new Set(mutedKeys)
  if (on) next.add(key)
  else next.delete(key)
  setMutedKeys([...next]) // show it at once; main confirms with app:muted
  void window.corral.setMuted(key, on)
}

function useMuted(agent: Agent): boolean {
  const keys = useSyncExternalStore(
    (l) => {
      mutedListeners.add(l)
      return () => mutedListeners.delete(l)
    },
    () => mutedKeys
  )
  return keys.has(agent.sessionId ?? '') || keys.has(agent.id)
}

function DetailsButton({
  agent,
  configDir,
  model,
  window: ctxWindow,
  statusLine
}: {
  agent: Agent
  configDir?: string
  model?: string
  window?: number
  statusLine: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="popover-anchor" ref={ref}>
      <button className={`icon-btn${open ? ' on' : ''}`} aria-label="Agent details" aria-expanded={open} title="Details" onClick={() => setOpen(!open)}>
        {Icon.info()}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Agent details">
          <div className="popover-head">
            <h2>Details</h2>
            <Acct id={agent.accountId} />
          </div>
          <dl>
            <dt>Account</dt>
            <dd>{tildify(configDir) || '—'}</dd>
            <dt>Folder</dt>
            <dd>{tildify(agent.cwd)}</dd>
            <dt>Model</dt>
            <dd>{model ?? '—'}</dd>
            <dt>Window</dt>
            <dd>{ctxWindow ? fmtTokens(ctxWindow) : '—'}</dd>
            <dt>Status</dt>
            <dd>{statusLine}</dd>
            {agent.pid && (
              <>
                <dt>PID</dt>
                <dd>{agent.pid}</dd>
              </>
            )}
            {agent.sessionId && (
              <>
                <dt>Session</dt>
                <dd>{agent.sessionId}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  )
}

function TokenBar({ input, output }: { input: number; output: number }) {
  const total = input + output || 1
  return (
    <div className="split-bar" aria-hidden="true">
      <span style={{ flex: input / total, background: 'var(--blue)' }} />
      <span style={{ flex: output / total, minWidth: 4, background: 'var(--purple)' }} />
    </div>
  )
}

function SubagentCount({ list }: { list: SubagentInfo[] }) {
  const active = list.filter((s) => subagentState(s) === 'Running').length
  return (
    <span className="mono" style={{ color: active ? '#F5C164' : undefined }}>
      {active ? `${active} active` : `${list.length} total`}
    </span>
  )
}

/** Not finished and written to in the last minute counts as running. */
function subagentState(s: SubagentInfo): 'Running' | 'Done' | 'Stopped' {
  if (s.finished) return 'Done'
  return s.updatedAt && Date.now() - s.updatedAt < 60_000 ? 'Running' : 'Stopped'
}

function duration(s: SubagentInfo): string {
  if (!s.startedAt) return ''
  const end = s.finished || subagentState(s) === 'Stopped' ? (s.updatedAt ?? Date.now()) : Date.now()
  const sec = Math.max(0, Math.round((end - s.startedAt) / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  return m < 60 ? `${m}m ${sec % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

/** "node /Users/x/app/node_modules/.bin/vite dev" → "vite dev" */
function shortCommand(cmd: string): string {
  const parts = cmd.split(/\s+/)
  let i = 0
  if (/(^|\/)(node|bun|deno|python3?)$/.test(parts[0]) && parts.length > 1) i = 1
  parts[i] = parts[i].split('/').pop() ?? parts[i]
  return parts.slice(i).join(' ')
}
