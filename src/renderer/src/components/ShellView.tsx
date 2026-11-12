import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { Shell } from '../../../shared/types'
import { since } from '../useCorral'
import { EditableTitle } from './EditableTitle'
import { Dot, Icon, IconButton, containerHealth, copy, splitUnit, tildify } from './ui'

interface LogEntry {
  shellId: string
  ts: number
  stream: 'out' | 'err'
  line: string
}

const SOURCE_LABEL: Record<Shell['source'], string> = { defined: 'Defined', detected: 'Detected', compose: 'Compose' }

export function ShellView({ shell, toolbar }: { shell: Shell; toolbar?: ReactNode }) {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [filter, setFilter] = useState<'all' | 'err'>('all')
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (shell.source !== 'defined') return
    void window.corral.request<LogEntry[]>('shell.logs', { id: shell.id }).then(setLogs)
    return window.corral.on('shell.log', (d) => {
      const e = d as LogEntry
      if (e.shellId === shell.id) setLogs((l) => [...l.slice(-4999), e])
    })
  }, [shell.id, shell.source])

  useEffect(() => bottom.current?.scrollIntoView({ block: 'end' }), [logs])

  const rename = (name: string) => void window.corral.request('shell.rename', { id: shell.id, name })
  // Which action is in flight, and the last failure, so buttons never fail silently.
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [defined, setDefined] = useState(false)
  useEffect(() => {
    setError(null)
    setDefined(false)
  }, [shell.id])
  const req = (method: string, params: unknown, label = method) => async () => {
    setBusy(label)
    setError(null)
    try {
      await window.corral.request(method, params)
      return true
    } catch (e) {
      setError(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      return false
    } finally {
      setBusy(null)
    }
  }
  const project = shell.id.replace(/^compose:/, '')
  const compose = shell.source === 'compose'
  const containers = (shell.containers ?? []).map(containerHealth)
  const degraded = compose && shell.running && containers.some((c) => c.issue)

  const status = !shell.running ? { cls: 'off', label: 'Stopped' } : degraded ? { cls: 'warn', label: 'Degraded' } : { cls: 'ok', label: 'Running' }
  const port = shell.ports[0]
  const subtitle = compose ? (
    <p className="subtitle">{shell.command}</p>
  ) : shell.source === 'detected' ? (
    <p className="subtitle sans">{port ? `Found listening on :${port} — not started by Corral` : 'Not started by Corral'}</p>
  ) : (
    <p className="subtitle">{tildify(shell.cwd)}</p>
  )

  const actions = (
    <>
      {shell.source !== 'defined' && (
        <IconButton label="Hide — remove from Corral's list; nothing is stopped. Unhide in Settings." className="hide-compact" onClick={req('shell.hide', { id: shell.id, hidden: true }, 'hide')}>
          {Icon.eyeOff({ size: 17 })}
        </IconButton>
      )}
      {shell.source === 'defined' &&
        (shell.running ? (
          <>
            <IconButton label="Restart" onClick={req('shell.restart', { id: shell.id })}>
              {Icon.restart({ size: 16 })}
            </IconButton>
            <IconButton label="Stop" tone="danger" onClick={req('shell.stop', { id: shell.id })}>
              {Icon.stop()}
            </IconButton>
          </>
        ) : (
          <IconButton label="Start" tone="primary" onClick={req('shell.start', { id: shell.id })}>
            {Icon.play()}
          </IconButton>
        ))}
      {shell.source === 'detected' && shell.pid && (
        <IconButton
          label="Stop"
          tone="danger"
          onClick={() => confirm(`Stop ${shell.name} (PID ${shell.pid})? Corral did not start it.`) && req('shell.killPid', { pid: shell.pid })()}
        >
          {Icon.stop()}
        </IconButton>
      )}
      {compose &&
        (shell.running ? (
          <>
            <IconButton label={busy === 'restart' ? 'Restarting…' : 'Restart'} disabled={!!busy} onClick={req('compose.action', { project, action: 'restart' }, 'restart')}>
              {Icon.restart({ size: 16 })}
            </IconButton>
            <IconButton label={busy === 'stop' ? 'Stopping…' : 'Stop'} tone="danger" disabled={!!busy} onClick={req('compose.action', { project, action: 'stop' }, 'stop')}>
              {Icon.stop()}
            </IconButton>
          </>
        ) : (
          <IconButton label={busy === 'up' ? 'Starting…' : 'Start'} tone="primary" disabled={!!busy} onClick={req('compose.action', { project, action: 'up' }, 'up')}>
            {Icon.play()}
          </IconButton>
        ))}
    </>
  )

  const addDefined = async () => {
    if (!shell.command) return
    const ok = await req('shell.define', { name: shell.name, command: shell.command, cwd: shell.cwd ?? '/' }, 'define')()
    if (ok) setDefined(true)
  }

  return (
    <div className="view shell-view">
      <header className="view-header">
        <div className="view-title">
          <span className={`tile ${compose ? 'compose' : shell.running ? 'ok' : ''}`}>{compose ? Icon.box() : Icon.terminal({ size: 20 })}</span>
          <span className="compact-dot">
            <Dot tone={!shell.running ? 'off' : degraded ? 'running' : 'ok'} />
          </span>
          <div className="view-title-text">
            <div className="title-line">
              <EditableTitle value={shell.name} onSave={rename} />
              <span className="tag hide-compact">{SOURCE_LABEL[shell.source]}</span>
              <span className={`pill ${status.cls} hide-compact`}>{status.label}</span>
            </div>
            {subtitle}
          </div>
        </div>
        <div className="actions">
          {actions}
          <span className="vsep hide-compact" aria-hidden="true" />
          {toolbar}
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      {compose ? (
        <ComposeBody containers={containers} />
      ) : (
        <>
          {shell.command && (
            <div className="cmd-bar">
              <span className="prompt" aria-hidden="true">
                $
              </span>
              <code title={shell.command}>{tildify(shell.command)}</code>
              <button className="icon-btn sm" aria-label="Copy command" title="Copy command" onClick={() => copy(shell.command!)}>
                {Icon.copy()}
              </button>
            </div>
          )}

          <section className="cards" aria-label="Process stats">
            <BigCard
              label="Uptime"
              value={shell.startedAt ? since(shell.startedAt) : '—'}
              sub={shell.startedAt ? `Since ${new Date(shell.startedAt).toLocaleTimeString()}` : ''}
            />
            <BigCard label="CPU" value={shell.cpu !== undefined ? `${shell.cpu.toFixed(0)}%` : '—'} sub={shell.cpu !== undefined && shell.cpu < 1 ? 'Idle' : ''} />
            <BigCard label="Memory" value={shell.memMB !== undefined ? `${shell.memMB} MB` : '—'} sub={shell.memMB !== undefined ? 'Resident' : ''} />
            <div className="card">
              <span className="card-label">{shell.ports.length > 1 ? 'Ports' : 'Port'}</span>
              {port ? (
                <button
                  className="card-value mono link-btn"
                  style={{ textAlign: 'left' }}
                  title={`Open http://localhost:${port}`}
                  onClick={() => window.corral.openExternal(`http://localhost:${port}`)}
                >
                  {shell.ports.map((p) => `:${p}`).join(' ')}
                </button>
              ) : (
                <span className="card-value">—</span>
              )}
              <span className="card-sub mono">{shell.pid ? `PID ${shell.pid}` : ''}</span>
            </div>
          </section>

          <section className="panel fill">
            <div className="panel-head hide-head">
              <h2>Logs</h2>
              {shell.source === 'defined' && (
                <div className="segmented" role="tablist">
                  <button role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
                    All
                  </button>
                  <button role="tab" aria-selected={filter === 'err'} className={filter === 'err' ? 'on' : ''} onClick={() => setFilter('err')}>
                    Errors
                  </button>
                </div>
              )}
            </div>
            {shell.source === 'detected' ? (
              <div className="empty-state">
                <span className="tile">{Icon.lines()}</span>
                <h3>No logs for detected processes</h3>
                <p>Corral only captures output from commands it starts. Save this as a defined command to stream its logs here.</p>
                {shell.command &&
                  (defined ? (
                    <p className="muted">Saved. Stop this process, then start the defined command from the sidebar.</p>
                  ) : (
                    <button className="btn" disabled={busy === 'define'} onClick={addDefined}>
                      {Icon.plus()}
                      Add as defined command
                    </button>
                  ))}
              </div>
            ) : (
              <div className="log-lines">
                {logs
                  .filter((l) => filter === 'all' || l.stream === 'err')
                  .map((l, i) => (
                    <div key={i} className={`log-line ${l.stream}`}>
                      <span className="log-ts">{new Date(l.ts).toLocaleTimeString()}</span> {l.line}
                    </div>
                  ))}
                {!logs.length && <p className="muted">No output yet</p>}
                <div ref={bottom} />
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function ComposeBody({ containers }: { containers: ReturnType<typeof containerHealth>[] }) {
  const [tab, setTab] = useState<'all' | 'issues'>('all')
  const running = containers.filter((c) => c.tone !== 'off')
  const healthy = containers.filter((c) => c.health === 'Healthy')
  const noCheck = containers.filter((c) => c.health === 'No check')
  const unhealthy = containers.filter((c) => c.health === 'Unhealthy')
  const exited = containers.filter((c) => c.tone === 'off')
  const issues = containers.filter((c) => c.issue)
  const rows = tab === 'issues' ? issues : containers
  const short = (n: string) => n.replace(/^[^-_]+[-_]/, '')

  return (
    <>
      <section className="cards" aria-label="Container health">
        <div className="card">
          <span className="card-label">Running</span>
          <span className="card-value">
            {running.length}
            <span className="dim"> / {containers.length}</span>
          </span>
          <div className="split-bar thin" aria-hidden="true">
            {healthy.length > 0 && <span style={{ flex: healthy.length, background: 'var(--green)' }} />}
            {noCheck.length > 0 && <span style={{ flex: noCheck.length, background: '#3A7D5C' }} />}
            {unhealthy.length > 0 && <span style={{ flex: unhealthy.length, background: 'var(--red)' }} />}
            {exited.length > 0 && <span style={{ flex: exited.length, background: '#3A3E47' }} />}
          </div>
        </div>
        <div className="card">
          <span className="card-label">Healthy</span>
          <span className="card-value tone-ok">{healthy.length}</span>
          <span className="card-sub">{noCheck.length ? `+${noCheck.length} with no health check` : 'All checked'}</span>
        </div>
        <div className={`card${unhealthy.length ? ' alert' : ''}`}>
          <span className="card-label">Unhealthy</span>
          <span className={`card-value${unhealthy.length ? ' tone-bad' : ''}`}>{unhealthy.length}</span>
          <span className="card-sub">{unhealthy.length ? unhealthy.map((c) => short(c.name)).join(' · ') : 'None'}</span>
        </div>
        <div className="card">
          <span className="card-label">Exited</span>
          <span className="card-value">{exited.length}</span>
          <span className="card-sub">{exited.length ? exited.map((c) => `${short(c.name)} · ${c.health.toLowerCase()}`).join(', ') : 'None'}</span>
        </div>
      </section>

      <section className="panel fill">
        <div className="panel-head hide-head">
          <h2>Containers</h2>
          <div className="segmented" role="tablist">
            <button role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>
              All {containers.length}
            </button>
            <button role="tab" aria-selected={tab === 'issues'} className={tab === 'issues' ? 'on' : ''} onClick={() => setTab('issues')}>
              Issues {issues.length}
            </button>
          </div>
        </div>
        <div className="table-head eyebrow">
          <span>Name</span>
          <span>Health</span>
          <span>Uptime</span>
        </div>
        <div className="table-scroll">
          {/* In a compact pane, problems first. */}
          {[...rows].sort((a, b) => Number(b.issue) - Number(a.issue)).map((c) => (
            <div key={c.name} className="table-row">
              <span className="cname">
                <Dot tone={c.dot} />
                <span>{c.name}</span>
              </span>
              <span className={`tone-${c.tone}`}>{c.health}</span>
              <span className="tone-off">{c.uptime}</span>
            </div>
          ))}
          {!rows.length && <p className="panel-empty">{tab === 'issues' ? 'No issues' : 'No containers'}</p>}
        </div>
      </section>
    </>
  )
}

function BigCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const [n, unit] = splitUnit(value)
  return (
    <div className="card">
      <span className="card-label">{label}</span>
      <span className="card-value">
        {n}
        {unit && <span className="unit">{unit}</span>}
      </span>
      <span className="card-sub">{sub}</span>
    </div>
  )
}
