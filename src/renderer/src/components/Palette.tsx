import { useMemo, useState } from 'react'
import type { CorralState } from '../../../shared/types'
import type { Selection } from './Sidebar'

interface Item {
  label: string
  sub: string
  select: Selection
}

/** ⌥Space / ⌘K command palette. TODO: actions (start/stop/new agent here), past sessions. */
export function Palette({ state, onClose, onSelect }: { state: CorralState; onClose: () => void; onSelect: (s: Selection) => void }) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...state.agents.map((a) => ({ label: a.name, sub: `agent · ${a.accountId ?? '?'} · ${a.status}`, select: { kind: 'agent', id: a.id } as Selection })),
      ...state.shells.map((s) => ({ label: s.name, sub: `${s.source} · ${s.ports.map((p) => ':' + p).join(' ')}`, select: { kind: 'shell', id: s.id } as Selection })),
      ...state.workspaces.map((w) => ({ label: w.name, sub: `workspace · ${w.folder}`, select: { kind: 'workspace', id: w.id } as Selection }))
    ]
    const needle = q.toLowerCase()
    return needle ? all.filter((i) => (i.label + ' ' + i.sub).toLowerCase().includes(needle)) : all
  }, [state, q])

  const choose = (i: Item | undefined) => {
    if (!i) return
    onSelect(i.select)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="palette glass" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          placeholder="Search agents, servers, workspaces…"
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, items.length - 1))
            if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0))
            if (e.key === 'Enter') choose(items[active])
            if (e.key === 'Escape') onClose()
          }}
        />
        <div className="palette-list">
          {items.map((i, n) => (
            <button key={n} className={`row ${n === active ? 'selected' : ''}`} onMouseEnter={() => setActive(n)} onClick={() => choose(i)}>
              <span className="row-name">{i.label}</span>
              <span className="row-meta">{i.sub}</span>
            </button>
          ))}
          {!items.length && <p className="muted small pad">No matches</p>}
        </div>
      </div>
    </div>
  )
}
