import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { Shell } from '../../../shared/types'
import { since } from '../useCorral'
import { EditableTitle } from './EditableTitle'

interface LogEntry {
  shellId: string
  ts: number
  stream: 'out' | 'err'
  line: string
}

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
  useEffect(() => setError(null), [shell.id])
  const req = (method: string, params: unknown, label = method) => async () => {
    setBusy(label)
    setError(null)
    try {
      await window.corral.request(method, params)
    } catch (e) {
      setError(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(null)
    }
  }
  const project = shell.id.replace(/^compose:/, '')
  const containers = shell.containers ?? []
  const up = containers.filter((c) => c.state === 'running').length

  return (
    <div className="shell-view">
      <header className="detail-header">
        <span className={`dot lg ${shell.running ? 'idle' : 'off'}`} />
        <div className="header-text">
          <EditableTitle value={shell.name} onSave={rename} />
          <p className="muted mono small">
            {shell.source} · {shell.command ?? ''}
          </p>
        </div>
        <div className="header-actions">
          {shell.source === 'defined' && (
            <>
              {shell.running ? (
                <>
                  <button className="btn" onClick={req('shell.restart', { id: shell.id })}>
                    Restart
                  </button>
                  <button className="btn danger" onClick={req('shell.stop', { id: shell.id })}>
                    Stop
                  </button>
                </>
              ) : (
                <button className="btn primary" onClick={req('shell.start', { id: shell.id })}>
                  Start
                </button>
              )}
            </>
          )}
          {shell.source === 'detected' && shell.pid && (
            <button
              className="btn danger"
              onClick={() => confirm(`Stop ${shell.name} (PID ${shell.pid})? Corral did not start it.`) && req('shell.killPid', { pid: shell.pid })()}
            >
              Stop
            </button>
          )}
          {shell.source !== 'defined' && (
            <button
              className="btn"
              title="Remove from Corral's list. Nothing is stopped or deleted; unhide in Settings."
              onClick={req('shell.hide', { id: shell.id, hidden: true }, 'hide')}
            >
              Hide
            </button>
          )}
          {shell.source === 'compose' &&
            (shell.running ? (
              <>
                <button className="btn" disabled={!!busy} onClick={req('compose.action', { project, action: 'restart' }, 'restart')}>
                  {busy === 'restart' ? 'Restarting…' : 'Restart'}
                </button>
                <button className="btn danger" disabled={!!busy} onClick={req('compose.action', { project, action: 'stop' }, 'stop')}>
                  {busy === 'stop' ? 'Stopping…' : 'Stop'}
                </button>
              </>
            ) : (
              <button className="btn primary" disabled={!!busy} onClick={req('compose.action', { project, action: 'up' }, 'up')}>
                {busy === 'up' ? 'Starting…' : 'Start'}
              </button>
            ))}
          {toolbar}
        </div>
      </header>

      {error && <p className="action-error small">{error}</p>}

      <div className="cards">
        <Card label="Uptime" value={shell.startedAt ? since(shell.startedAt) : '—'} sub={shell.startedAt ? `Since ${new Date(shell.startedAt).toLocaleTimeString()}` : ''} />
        <Card label="CPU" value={shell.cpu !== undefined ? `${shell.cpu.toFixed(0)}%` : '—'} />
        <Card label="Memory" value={shell.memMB !== undefined ? `${shell.memMB} MB` : '—'} />
        {shell.source === 'compose' ? (
          <Card label="Containers" value={containers.length ? `${up} / ${containers.length}` : '—'} sub={containers.length ? 'running' : ''} />
        ) : (
          <Card label="Port / PID" value={shell.ports.map((p) => `:${p}`).join(' ') || '—'} sub={shell.pid ? `PID ${shell.pid}` : ''} />
        )}
      </div>
      {/* TODO: CPU/memory sparklines (keep a short history per shell in corrald). */}

      <div className="glass pane logs">
        <header className="logs-header">
          <span>{shell.source === 'compose' ? 'Containers' : 'Logs'}</span>
          {shell.source !== 'compose' && (
            <div className="segmented small">
              <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
                All
              </button>
              <button className={filter === 'err' ? 'on' : ''} onClick={() => setFilter('err')}>
                Errors
              </button>
            </div>
          )}
        </header>
        {shell.source === 'detected' ? (
          <p className="muted small pad">Logs are only available for commands Corral starts. Add this as a defined command to capture them.</p>
        ) : shell.source === 'compose' ? (
          <>
            {/* TODO: compose logs (`docker compose logs -f`); until then, list the containers. */}
            <div className="container-list">
              {containers.map((c) => (
                <div key={c.name} className="container-row">
                  <span className={`dot ${c.state === 'running' ? (c.health === 'unhealthy' ? 'waiting' : 'idle') : 'off'}`} />
                  <span className="mono">{c.name}</span>
                  <span className="muted small">{c.status}</span>
                </div>
              ))}
              {!containers.length && <p className="muted small pad">No containers</p>}
            </div>
          </>
        ) : (
          <div className="log-lines mono">
            {logs
              .filter((l) => filter === 'all' || l.stream === 'err')
              .map((l, i) => (
                <div key={i} className={`log-line ${l.stream}`}>
                  <span className="log-ts">{new Date(l.ts).toLocaleTimeString()}</span> {l.line}
                </div>
              ))}
            <div ref={bottom} />
          </div>
        )}
      </div>
    </div>
  )
}

function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card">
      <span className="card-label">{label}</span>
      <span className="card-value">{value}</span>
      {sub && <span className="card-sub muted">{sub}</span>}
    </div>
  )
}
