// Split-pane layout: a binary tree whose leaves each show one item (agent, workspace)
// or nothing. Pure functions; App owns the state and persists it.
import type { Selection } from './components/Sidebar'

/** What a pane can show. Settings is not among them: it always covers the whole window. */
export type Content = Exclude<Selection, null | { kind: 'settings' }>

export interface Leaf {
  type: 'leaf'
  id: string
  content: Content | null
}

export interface Split {
  type: 'split'
  id: string
  /** row: children side by side (vertical divider); col: stacked (horizontal divider) */
  dir: 'row' | 'col'
  /** share of the first child, 0..1 */
  ratio: number
  children: [Node, Node]
}

export type Node = Leaf | Split

export interface Layout {
  root: Node
  focused: string
  /** leaf shown alone, or null */
  zoomed: string | null
  /** leaves collapsed to their header */
  minimized?: string[]
}

export type Edge = 'left' | 'right' | 'top' | 'bottom'

let seq = 0
const newId = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`

export function emptyLayout(content: Content | null = null): Layout {
  const leaf: Leaf = { type: 'leaf', id: newId(), content }
  return { root: leaf, focused: leaf.id, zoomed: null }
}

export function leaves(n: Node): Leaf[] {
  return n.type === 'leaf' ? [n] : [...leaves(n.children[0]), ...leaves(n.children[1])]
}

export function findLeaf(n: Node, id: string): Leaf | undefined {
  return leaves(n).find((l) => l.id === id)
}

/** Same item? Agents also match by session id, which survives helper restarts and Take over. */
export function sameContent(a: Content | null, b: Content | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false
  if (a.id === b.id) return true
  return a.kind === 'agent' && b.kind === 'agent' && !!a.sessionId && a.sessionId === b.sessionId
}

export function leafShowing(n: Node, c: Content): Leaf | undefined {
  return leaves(n).find((l) => sameContent(l.content, c))
}

/** Replace nodes top-down. A node `f` replaced is not descended into (it may contain the original). */
function mapNode(n: Node, f: (n: Node) => Node): Node {
  const m = f(n)
  if (m !== n || m.type === 'leaf') return m
  const a = mapNode(m.children[0], f)
  const b = mapNode(m.children[1], f)
  return a !== m.children[0] || b !== m.children[1] ? { ...m, children: [a, b] } : m
}

/** Collapse a pane to its header, or expand it again. Minimizing leaves zoom. */
export function toggleMinimized(l: Layout, leafId: string): Layout {
  const min = l.minimized ?? []
  // Maximized while minimized: it is showing in full, so minimizing only has to end that.
  if (l.zoomed === leafId && min.includes(leafId)) return { ...l, zoomed: null }
  return min.includes(leafId)
    ? { ...l, minimized: min.filter((id) => id !== leafId), focused: leafId }
    : { ...l, minimized: [...min, leafId], zoomed: l.zoomed === leafId ? null : l.zoomed }
}

const unminimize = (l: Layout, leafId: string) => l.minimized?.filter((id) => id !== leafId)

/** New content always shows expanded. */
export function setContent(l: Layout, leafId: string, content: Content | null): Layout {
  return {
    ...l,
    minimized: unminimize(l, leafId),
    root: mapNode(l.root, (n) => (n.type === 'leaf' && n.id === leafId ? { ...n, content } : n))
  }
}

/** Split `leafId` and put `content` in the new pane on `edge`. Focuses the new pane. */
export function splitLeaf(l: Layout, leafId: string, edge: Edge, content: Content | null): Layout {
  const fresh: Leaf = { type: 'leaf', id: newId(), content }
  const dir = edge === 'left' || edge === 'right' ? 'row' : 'col'
  const first = edge === 'left' || edge === 'top'
  const root = mapNode(l.root, (n) =>
    n.type === 'leaf' && n.id === leafId
      ? { type: 'split', id: newId(), dir, ratio: 0.5, children: first ? [fresh, n] : [n, fresh] }
      : n
  )
  // Splitting a minimized pane expands it, or the split would have nowhere to go.
  return { root, focused: fresh.id, zoomed: null, minimized: unminimize(l, leafId) }
}

/** Remove a pane; its sibling takes the parent's place. The last pane is emptied instead. */
export function closeLeaf(l: Layout, leafId: string): Layout {
  if (l.root.type === 'leaf') return l.root.id === leafId ? { ...l, root: { ...l.root, content: null }, zoomed: null } : l
  let sibling: Node | null = null
  const root = mapNode(l.root, (n) => {
    if (n.type !== 'split') return n
    const i = n.children.findIndex((c) => c.type === 'leaf' && c.id === leafId)
    if (i < 0) return n
    sibling = n.children[1 - i]
    return sibling
  })
  if (!sibling) return l
  const focused = l.focused === leafId ? leaves(sibling)[0].id : l.focused
  return { root, focused, zoomed: l.zoomed === leafId ? null : l.zoomed, minimized: unminimize(l, leafId) }
}

export function setRatio(l: Layout, splitId: string, ratio: number): Layout {
  const r = Math.min(0.9, Math.max(0.1, ratio))
  return { ...l, root: mapNode(l.root, (n) => (n.type === 'split' && n.id === splitId ? { ...n, ratio: r } : n)) }
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

type IsMinimized = (leaf: Leaf) => boolean

function rects(n: Node, r: Rect, out: Map<string, Rect>, isMin: IsMinimized): Map<string, Rect> {
  if (n.type === 'leaf') return out.set(n.id, r)
  const [a, b] = n.children
  const minA = leaves(a).every(isMin)
  const minB = leaves(b).every(isMin)
  if (minA || minB) {
    // Same arrangement as Panes: always stacked, and side by side the minimized one goes on top.
    const [top, bottom] = n.dir === 'row' && minB && !minA ? [b, a] : [a, b]
    const share = minA && minB ? 0.5 : leaves(top).every(isMin) ? 0.1 : 0.9
    rects(top, { ...r, h: r.h * share }, out, isMin)
    rects(bottom, { ...r, y: r.y + r.h * share, h: r.h * (1 - share) }, out, isMin)
    return out
  }
  if (n.dir === 'row') {
    rects(a, { ...r, w: r.w * n.ratio }, out, isMin)
    rects(b, { ...r, x: r.x + r.w * n.ratio, w: r.w * (1 - n.ratio) }, out, isMin)
  } else {
    rects(a, { ...r, h: r.h * n.ratio }, out, isMin)
    rects(b, { ...r, y: r.y + r.h * n.ratio, h: r.h * (1 - n.ratio) }, out, isMin)
  }
  return out
}

/** The pane next to `from` in direction `edge`, preferring the most overlapping one. */
export function neighbor(root: Node, from: string, edge: Edge, isMin: IsMinimized = () => false): string | null {
  const all = rects(root, { x: 0, y: 0, w: 1, h: 1 }, new Map(), isMin)
  const r = all.get(from)
  if (!r) return null
  const eps = 1e-6
  let best: { id: string; overlap: number; dist: number } | null = null
  for (const [id, o] of all) {
    if (id === from) continue
    let ok: boolean
    let overlap: number
    let dist: number
    if (edge === 'left' || edge === 'right') {
      ok = edge === 'left' ? o.x + o.w <= r.x + eps : o.x >= r.x + r.w - eps
      overlap = Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y)
      dist = edge === 'left' ? r.x - (o.x + o.w) : o.x - (r.x + r.w)
    } else {
      ok = edge === 'top' ? o.y + o.h <= r.y + eps : o.y >= r.y + r.h - eps
      overlap = Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x)
      dist = edge === 'top' ? r.y - (o.y + o.h) : o.y - (r.y + r.h)
    }
    if (!ok || overlap <= eps) continue
    if (!best || dist < best.dist - eps || (Math.abs(dist - best.dist) <= eps && overlap > best.overlap)) {
      best = { id, overlap, dist }
    }
  }
  return best?.id ?? null
}

// ---- persistence ------------------------------------------------------------

const KEY = 'corral.layout'

function valid(n: unknown): n is Node {
  const x = n as Node
  if (!x || typeof x.id !== 'string') return false
  if (x.type === 'leaf') {
    // panes saved while Shells existed, or Settings opened in a pane, come back empty
    if (['shell', 'settings'].includes((x.content as { kind?: string } | null)?.kind ?? '')) x.content = null
    return true
  }
  return x.type === 'split' && Array.isArray(x.children) && x.children.length === 2 && x.children.every(valid)
}

export function loadLayout(): Layout {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Layout | null
    if (l && valid(l.root)) {
      const ids = leaves(l.root).map((x) => x.id)
      const minimized = Array.isArray(l.minimized) ? l.minimized.filter((id) => ids.includes(id)) : []
      return { root: l.root, focused: ids.includes(l.focused) ? l.focused : ids[0], zoomed: null, minimized }
    }
  } catch {
    /* fall through */
  }
  return emptyLayout()
}

export function saveLayout(l: Layout): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(l))
  } catch {
    /* per-viewer convenience only */
  }
}
