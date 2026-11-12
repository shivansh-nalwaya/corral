import { useEffect, useMemo, useRef, useState } from 'react'
import type { CorralState } from '../../../shared/types'
import type { Selection } from './Sidebar'
import { Icon, tildify } from './ui'

interface Item {
  group: 'Agents' | 'Shells' | 'Workspaces'
  label: string
  meta: string
  glyph: string
  color: string
  select: Exclude<Selection, null>
}

const STATUS_COLOR = { idle: '#46D18A', running: '#F5B23D', waiting: '#F26D6D' }

/** ⌥Space / ⌘K command palette. Enter opens in the focused pane, ⌘D or ⌘Enter in a new split. */
export function Palette({
  state,
  onClose,
  onSelect
}: {
  state: CorralState
  onClose: () => void
  onSelect: (s: Selection, opts?: { split?: boolean }) => void
}) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...state.agents.map<Item>((a) => ({
        group: 'Agents',
        label: a.name,
        meta: `${a.accountId ?? '?'} · ${a.status === 'running' ? 'running' : a.status === 'waiting' ? 'needs input' : 'idle'}`,
        glyph: '●',
        color: STATUS_COLOR[a.status],
        select: { kind: 'agent', id: a.id, sessionId: a.sessionId }
      })),
      ...state.shells.map<Item>((s) => {
        const up = s.containers?.filter((c) => c.state === 'running').length ?? 0
        return {
          group: 'Shells',
          label: s.name,
          meta: s.source === 'compose' ? `compose · ${up}/${s.containers?.length ?? 0}` : [s.source, ...s.ports.map((p) => `:${p}`)].join(' · '),
          glyph: s.source === 'compose' ? '▣' : '$',
          color: s.source === 'compose' ? '#5CC8E8' : s.running ? '#46D18A' : '#868C97',
          select: { kind: 'shell', id: s.id }
        }
      }),
      ...state.workspaces.map<Item>((w) => ({
        group: 'Workspaces',
        label: w.name,
        meta: tildify(w.folder),
        glyph: w.name.slice(0, 1).toUpperCase(),
        color: '#C4A8FF',
        select: { kind: 'workspace', id: w.id }
      }))
    ]
    const needle = q.trim().toLowerCase()
    return needle ? all.filter((i) => `${i.label} ${i.meta}`.toLowerCase().includes(needle)) : all
  }, [state, q])

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (i: Item | undefined, split = false) => {
    if (!i) return
    onSelect(i.select, { split })
    onClose()
  }

  let n = -1
  const groups = (['Agents', 'Shells', 'Workspaces'] as const).map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length)

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Search" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          {Icon.search({ size: 18 })}
          <input
            autoFocus
            aria-label="Search agents, servers and workspaces"
            value={q}
            placeholder="Search agents, servers, workspaces…"
            onChange={(e) => {
              setQ(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, items.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Enter') choose(orderedAt(groups, active), e.metaKey)
              else if (e.metaKey && e.key.toLowerCase() === 'd') {
                e.preventDefault()
                e.stopPropagation()
                choose(orderedAt(groups, active), true)
              } else if (e.key === 'Escape') onClose()
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-list" ref={list}>
          {!items.length && <p className="palette-none">No matches</p>}
          {groups.map(({ g, items: gi }) => (
            <div key={g} style={{ display: 'contents' }}>
              <div className="palette-group eyebrow">{g}</div>
              {gi.map((i) => {
                const idx = ++n
                return (
                  <button
                    key={`${g}:${'id' in i.select ? i.select.id : ''}`}
                    data-index={idx}
                    className={`palette-item${idx === active ? ' active' : ''}`}
                    onMouseEnter={() => setActive(idx)}
                    onClick={(e) => choose(i, e.metaKey)}
                  >
                    <span className="glyph" style={{ color: i.color }}>
                      {i.glyph}
                    </span>
                    <span className="name">{i.label}</span>
                    <span className="mono">{i.meta}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="palette-foot">
          <span>
            <kbd>↑↓</kbd>Navigate
          </span>
          <span>
            <kbd>↵</kbd>Open
          </span>
          <span>
            <kbd>⌘D</kbd>Open in split
          </span>
        </div>
      </div>
    </div>
  )
}

/** Item at display position `i` (groups reorder the flat list). */
function orderedAt(groups: { items: Item[] }[], i: number): Item | undefined {
  return groups.flatMap((g) => g.items)[i]
}
