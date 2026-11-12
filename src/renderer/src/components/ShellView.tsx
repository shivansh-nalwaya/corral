import { useEffect, useRef, useState } from 'react'
import type { Shell } from '../../../shared/types'
import { since } from '../useCorral'
import { EditableTitle } from './EditableTitle'

interface LogEntry {
  shellId: string
  ts: number
  stream: 'out' | 'err'
  line: string
}

export function ShellView({ shell }: { shell: Shell }) {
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
  const req = (method: string, params: unknown) => () => void window.corral.request(method, params)
  const project = shell.id.replace(/^compose:/, '')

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
          {shell.source === 'compose' && (
            <>
              <button className="btn" onClick={req('compose.action', { project, action: 'up' })}>
                Up
              </button>
              <button className="btn" onClick={req('compose.action', { project, action: 'restart' })}>
                Restart
              </button>
              <button className="btn danger" onClick={req('compose.action', { project, action: 'stop' })}>
                Stop
              </button>
            </>
          )}
        </div>
      </header>

      <div className="cards">
        <Card label="Uptime" value={shell.startedAt ? since(shell.startedAt) : '—'} sub={shell.startedAt ? `Since ${new Date(shell.startedAt).toLocaleTimeString()}` : ''} />
        <Card label="CPU" value={shell.cpu !== undefined ? `${shell.cpu.toFixed(0)}%` : '—'} />
        <Card label="Memory" value={shell.memMB !== undefined ? `${shell.memMB} MB` : '—'} />
        <Card label="Port / PID" value={shell.ports.map((p) => `:${p}`).join(' ') || '—'} sub={shell.pid ? `PID ${shell.pid}` : ''} />
      </div>
      {/* TODO: CPU/memory sparklines (keep a short history per shell in corrald). */}

      <div className="glass pane logs">
        <header className="logs-header">
          <span>Logs</span>
          <div className="segmented small">
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
              All
            </button>
            <button className={filter === 'err' ? 'on' : ''} onClick={() => setFilter('err')}>
              Errors
            </button>
          </div>
        </header>
        {shell.source === 'detected' ? (
          <p className="muted small pad">Logs are only available for commands Corral starts. Add this as a defined command to capture them.</p>
        ) : shell.source === 'compose' ? (
          <p className="muted small pad">Compose logs — TODO (`docker compose logs -f`).</p>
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
