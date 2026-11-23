import { type ReactNode, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Content, type Edge, type Layout, type Leaf, type Node, closeLeaf, findLeaf, leaves, setRatio, splitLeaf, toggleMinimized } from '../layout'
import { Icon } from './ui'

/** MIME type for sidebar rows dragged onto panes. */
export const DRAG_MIME = 'application/x-corral-item'

type Zone = Edge | 'center'

interface Props {
  layout: Layout
  onChange: (l: Layout) => void
  /** Render a pane's content. `toolbar` holds the pane controls and goes in the view's header. */
  render: (leaf: Leaf, toolbar: ReactNode, pane: PaneState) => ReactNode
  /** Panes whose view offers a minimize button; others never show minimized. */
  canMinimize: (leaf: Leaf) => boolean
  /** Something was dropped on a pane: replace it (center) or split it on `zone`. */
  onDrop: (leafId: string, zone: Zone, content: Content) => void
}

/**
 * Apply a layout change with panes morphing to their new size. The browser animates snapshots,
 * so terminals resize once to the final size instead of on every frame.
 */
export function animateLayout(apply: () => void): void {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply()
  document.startViewTransition(() => flushSync(apply))
}

export interface PaneState {
  /** collapsed to its header */
  minimized: boolean
  toggleMinimized: () => void
}

export function Panes({ layout, onChange, render, canMinimize, onDrop }: Props) {
  // Divider drags read the latest layout without re-binding listeners.
  const latest = useRef(layout)
  latest.current = layout
  const [hover, setHover] = useState<{ leaf: string; zone: Zone } | null>(null)

  // A drag that leaves the window or is cancelled never fires drop on a pane.
  useEffect(() => {
    const clear = () => setHover(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])

  const multi = leaves(layout.root).length > 1
  const zoomedLeaf = layout.zoomed ? findLeaf(layout.root, layout.zoomed) : undefined
  // A zoomed pane always shows in full. A split counts as minimized when everything in it is.
  const minSet = new Set(zoomedLeaf ? [] : (layout.minimized ?? []))
  const isMin = (n: Node): boolean => (n.type === 'leaf' ? minSet.has(n.id) && canMinimize(n) : isMin(n.children[0]) && isMin(n.children[1]))

  const toolbar = (leaf: Leaf) => (
    <div className="pane-tools">
      <button className="pane-tool" aria-label="Split right" title="Split right (⌘D)" onClick={() => onChange(splitLeaf(latest.current, leaf.id, 'right', null))}>
        {Icon.splitRow({ size: 15 })}
      </button>
      <button className="pane-tool" aria-label="Split down" title="Split down (⇧⌘D)" onClick={() => onChange(splitLeaf(latest.current, leaf.id, 'bottom', null))}>
        {Icon.splitCol({ size: 15 })}
      </button>
      {multi && (
        <button
          className="pane-tool"
          aria-label={layout.zoomed === leaf.id ? 'Restore' : 'Maximize'}
          title={layout.zoomed === leaf.id ? 'Restore (⇧⌘↩)' : 'Maximize (⇧⌘↩)'}
          onClick={() => animateLayout(() => onChange({ ...latest.current, zoomed: latest.current.zoomed === leaf.id ? null : leaf.id, focused: leaf.id }))}
        >
          {layout.zoomed === leaf.id ? Icon.restore() : Icon.maximize()}
        </button>
      )}
      {(multi || leaf.content) && (
        <button className="pane-tool" aria-label="Close pane" title="Close pane" onClick={() => onChange(closeLeaf(latest.current, leaf.id))}>
          {Icon.close({ size: 15 })}
        </button>
      )}
    </div>
  )

  const zoneFor = (e: React.DragEvent, el: HTMLElement): Zone => {
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    // Outer quarter on each side splits; the middle replaces. Nearest edge wins in corners.
    const d = { left: x, right: 1 - x, top: y, bottom: 1 - y }
    const [edge, dist] = (Object.entries(d) as [Edge, number][]).sort((a, b) => a[1] - b[1])[0]
    return dist < 0.25 ? edge : 'center'
  }

  const renderLeaf = (leaf: Leaf) => {
    const focused = multi && layout.focused === leaf.id
    const zone = hover?.leaf === leaf.id ? hover.zone : null
    const minimized = isMin(leaf)
    const pane: PaneState = { minimized, toggleMinimized: () => animateLayout(() => onChange(toggleMinimized(latest.current, leaf.id))) }
    return (
      <div
        key={leaf.id}
        className={`pane-leaf${multi && !zoomedLeaf ? ' compact' : ''}${focused ? ' focused' : ''}${minimized && multi ? ' minimized' : ''}`}
        style={{ viewTransitionName: `pane-${leaf.id}` }}
        onMouseDownCapture={() => layout.focused !== leaf.id && onChange({ ...latest.current, focused: leaf.id })}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(DRAG_MIME)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          const z = zoneFor(e, e.currentTarget)
          if (hover?.leaf !== leaf.id || hover.zone !== z) setHover({ leaf: leaf.id, zone: z })
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setHover(null)
        }}
        onDrop={(e) => {
          const raw = e.dataTransfer.getData(DRAG_MIME)
          setHover(null)
          if (!raw) return
          e.preventDefault()
          onDrop(leaf.id, zoneFor(e, e.currentTarget), JSON.parse(raw) as Content)
        }}
      >
        {leaf.content ? (
          render(leaf, toolbar(leaf), pane)
        ) : (
          <PaneMessage toolbar={toolbar(leaf)} title="Empty pane" text="Pick an agent in the sidebar, or drag one here." hint="⌘-click a sidebar item to open it in a new split" />
        )}
        {zone && <div className={`drop-zone ${zone}`} />}
      </div>
    )
  }

  const renderNode = (n: Node): ReactNode => {
    if (n.type === 'leaf') return renderLeaf(n)
    const minA = isMin(n.children[0])
    const minB = isMin(n.children[1])
    if (minA || minB) {
      // Minimized children shrink to their headers and the other child takes the rest.
      // Side by side, a minimized header moves up into a strip above its full-width sibling.
      const order = n.dir === 'row' && minB && !minA ? [n.children[1], n.children[0]] : n.children
      return (
        <div key={n.id} className="pane-split is-col">
          {order.map((c, i) => (
            <div key={c.id} className="pane-slot" style={{ flex: isMin(c) ? '0 0 auto' : '1 1 0', marginTop: i ? 12 : 0 }}>
              {renderNode(c)}
            </div>
          ))}
        </div>
      )
    }
    const startDrag = (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault()
      const box = e.currentTarget.parentElement!.getBoundingClientRect()
      document.body.classList.add(n.dir === 'row' ? 'resizing-row' : 'resizing-col')
      const move = (ev: MouseEvent) => {
        const ratio = n.dir === 'row' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height
        onChange(setRatio(latest.current, n.id, ratio))
      }
      const up = () => {
        document.body.classList.remove('resizing-row', 'resizing-col')
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    }
    return (
      <div key={n.id} className={`pane-split is-${n.dir}`}>
        <div className="pane-slot" style={{ flex: `${n.ratio} 1 0` }}>
          {renderNode(n.children[0])}
        </div>
        <div
          className={`pane-divider is-${n.dir}`}
          onMouseDown={startDrag}
          onDoubleClick={() => onChange(setRatio(latest.current, n.id, 0.5))}
          title="Drag to resize · double-click to even out"
        />
        <div className="pane-slot" style={{ flex: `${1 - n.ratio} 1 0` }}>
          {renderNode(n.children[1])}
        </div>
      </div>
    )
  }

  return <div className={`panes${multi && !zoomedLeaf ? ' multi' : ''}`}>{zoomedLeaf ? renderLeaf(zoomedLeaf) : renderNode(layout.root)}</div>
}

/** Header plus a centred note, for empty panes and items that went away. */
export function PaneMessage({ toolbar, title, text, hint }: { toolbar: ReactNode; title: string; text: string; hint?: string }) {
  return (
    <div className="view">
      <header className="view-header">
        <div className="view-title">
          <div className="view-title-text">
            <div className="title-line">
              <h1 className="muted">{title}</h1>
            </div>
          </div>
        </div>
        <div className="actions">{toolbar}</div>
      </header>
      <div className="empty-state">
        <p>{text}</p>
        {hint && <p className="muted" style={{ fontSize: 12.5 }}>{hint}</p>}
      </div>
    </div>
  )
}
