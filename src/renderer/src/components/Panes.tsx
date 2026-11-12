import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type Content, type Edge, type Layout, type Leaf, type Node, closeLeaf, findLeaf, leaves, setRatio, splitLeaf } from '../layout'

/** MIME type for sidebar rows dragged onto panes. */
export const DRAG_MIME = 'application/x-corral-item'

type Zone = Edge | 'center'

interface Props {
  layout: Layout
  onChange: (l: Layout) => void
  /** Render a pane's content. `toolbar` holds the pane controls and goes in the view's header. */
  render: (leaf: Leaf, toolbar: ReactNode) => ReactNode
  /** Something was dropped on a pane: replace it (center) or split it on `zone`. */
  onDrop: (leafId: string, zone: Zone, content: Content) => void
}

export function Panes({ layout, onChange, render, onDrop }: Props) {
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

  const toolbar = (leaf: Leaf) => (
    <div className="pane-tools">
      <button className="pane-tool" title="Split right (⌘D)" onClick={() => onChange(splitLeaf(latest.current, leaf.id, 'right', null))}>
        <SplitIcon dir="row" />
      </button>
      <button className="pane-tool" title="Split down (⇧⌘D)" onClick={() => onChange(splitLeaf(latest.current, leaf.id, 'bottom', null))}>
        <SplitIcon dir="col" />
      </button>
      {multi && (
        <button
          className="pane-tool"
          title={layout.zoomed === leaf.id ? 'Restore (⇧⌘↩)' : 'Maximize (⇧⌘↩)'}
          onClick={() => onChange({ ...latest.current, zoomed: latest.current.zoomed === leaf.id ? null : leaf.id, focused: leaf.id })}
        >
          {layout.zoomed === leaf.id ? <RestoreIcon /> : <MaximizeIcon />}
        </button>
      )}
      {(multi || leaf.content) && (
        <button className="pane-tool" title="Close pane" onClick={() => onChange(closeLeaf(latest.current, leaf.id))}>
          <CloseIcon />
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
    return (
      <div
        key={leaf.id}
        className={`pane-leaf${multi && !zoomedLeaf ? ' compact' : ''}${focused ? ' focused' : ''}`}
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
          render(leaf, toolbar(leaf))
        ) : (
          <div className="pane-empty-view">
            <header className="detail-header">
              <div className="header-text">
                <h3 className="muted">Empty pane</h3>
              </div>
              <div className="header-actions">{toolbar(leaf)}</div>
            </header>
            <div className="empty small">
              <p>Pick an agent or shell in the sidebar, or drag one here.</p>
              <p className="hint">⌘-click a sidebar item to open it in a new split</p>
            </div>
          </div>
        )}
        {zone && <div className={`drop-zone ${zone}`} />}
      </div>
    )
  }

  const renderNode = (n: Node): ReactNode => {
    if (n.type === 'leaf') return renderLeaf(n)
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

  return <div className="panes">{zoomedLeaf ? renderLeaf(zoomedLeaf) : renderNode(layout.root)}</div>
}

// 14px stroke icons
const ico = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, 'aria-hidden': true }

function SplitIcon({ dir }: { dir: 'row' | 'col' }) {
  return (
    <svg {...ico}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
      {dir === 'row' ? <path d="M8 2.5v11" /> : <path d="M1.5 8h13" />}
    </svg>
  )
}
function MaximizeIcon() {
  return (
    <svg {...ico}>
      <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" />
    </svg>
  )
}
function RestoreIcon() {
  return (
    <svg {...ico}>
      <path d="M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5 14 2M6.5 9.5 2 14" />
    </svg>
  )
}
function CloseIcon() {
  return (
    <svg {...ico}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  )
}
