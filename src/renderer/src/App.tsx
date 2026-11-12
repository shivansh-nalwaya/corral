import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { CorralState } from '../../shared/types'
import { AgentView } from './components/AgentView'
import { NewAgentDialog } from './components/NewAgentDialog'
import { Palette } from './components/Palette'
import { Overview } from './components/Overview'
import { PaneMessage, Panes } from './components/Panes'
import { SettingsView } from './components/SettingsView'
import { ShellView } from './components/ShellView'
import { Sidebar, type Selection } from './components/Sidebar'
import { WorkspaceView } from './components/WorkspaceView'
import {
  type Content,
  type Edge,
  type Layout,
  type Leaf,
  closeLeaf,
  findLeaf,
  leafShowing,
  leaves,
  loadLayout,
  neighbor,
  saveLayout,
  setContent,
  splitLeaf
} from './layout'
import { useCorralState } from './useCorral'
import { Icon } from './components/ui'

const SIDEBAR_KEY = 'corral.sidebar'

export interface OpenOptions {
  /** open in a new split next to the focused pane instead of replacing it */
  split?: boolean
}

const ARROW_EDGE: Record<string, Edge> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' }

export function App() {
  const state = useCorralState()
  const [layout, setLayoutState] = useState<Layout>(loadLayout)
  const [newAgentFolder, setNewAgentFolder] = useState<string | null | undefined>(undefined)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [sidebarHidden, setSidebarHidden] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'hidden'
    } catch {
      return false
    }
  })
  const toggleSidebar = useCallback(
    () =>
      setSidebarHidden((h) => {
        try {
          localStorage.setItem(SIDEBAR_KEY, h ? 'shown' : 'hidden')
        } catch {
          /* per-viewer convenience only */
        }
        return !h
      }),
    []
  )

  const modalRef = useRef(false)
  modalRef.current = paletteOpen || newAgentFolder !== undefined
  const layoutRef = useRef(layout)
  const setLayout = useCallback((l: Layout) => {
    layoutRef.current = l
    setLayoutState(l)
    saveLayout(l)
  }, [])

  const stateRef = useRef(state)
  stateRef.current = state

  /** Resolve a pane's content to the live item (agents also by session id). */
  const resolve = (c: Content | null, s: CorralState = state) => {
    if (!c) return null
    if (c.kind === 'agent') {
      const agent = s.agents.find((a) => a.id === c.id) ?? (c.sessionId ? s.agents.find((a) => a.sessionId === c.sessionId) : undefined)
      return agent ? { kind: 'agent' as const, agent } : null
    }
    if (c.kind === 'shell') {
      const shell = s.shells.find((x) => x.id === c.id)
      return shell ? { kind: 'shell' as const, shell } : null
    }
    if (c.kind === 'workspace') {
      const workspace = s.workspaces.find((w) => w.id === c.id)
      return workspace ? { kind: 'workspace' as const, workspace } : null
    }
    return { kind: 'settings' as const }
  }

  /** Show an item. Each item appears in at most one pane: if it is already on screen, focus it. */
  const open = useCallback(
    (sel: Selection, opts: OpenOptions = {}) => {
      if (!sel) return
      let content: Content = sel
      if (sel.kind === 'agent' && !sel.sessionId) {
        const a = stateRef.current.agents.find((x) => x.id === sel.id)
        if (a?.sessionId) content = { ...sel, sessionId: a.sessionId }
      }
      const l = layoutRef.current
      const existing = leafShowing(l.root, content)
      if (existing) {
        setLayout({ ...l, focused: existing.id, zoomed: l.zoomed && l.zoomed !== existing.id ? null : l.zoomed })
        return
      }
      const focused = findLeaf(l.root, l.focused)
      if (opts.split && focused?.content) setLayout(splitLeaf(l, l.focused, 'right', content))
      else setLayout({ ...setContent(l, l.focused, content), focused: l.focused })
    },
    [setLayout]
  )

  const onDrop = (leafId: string, zone: Edge | 'center', content: Content) => {
    let l = layoutRef.current
    const existing = leafShowing(l.root, content)
    if (existing?.id === leafId) return setLayout({ ...l, focused: leafId })
    // Moving an item that is already on screen: take it out of its old pane first.
    if (existing) l = closeLeaf(l, existing.id)
    if (!findLeaf(l.root, leafId)) return setLayout(l)
    setLayout(zone === 'center' ? { ...setContent(l, leafId, content), focused: leafId } : splitLeaf(l, leafId, zone, content))
  }

  useEffect(() => window.corral.on('palette:open', () => setPaletteOpen(true)), [])
  useEffect(() => {
    // Capture phase so shortcuts work while a terminal has focus.
    const onKey = (e: KeyboardEvent) => {
      const l = layoutRef.current
      const handled = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.metaKey && !e.altKey && e.key.toLowerCase() === 'k') {
        handled()
        setPaletteOpen(true)
      } else if (e.metaKey && !e.altKey && e.key.toLowerCase() === 'd' && !modalRef.current) {
        handled()
        setLayout(splitLeaf(l, l.focused, e.shiftKey ? 'bottom' : 'right', null))
      } else if (e.metaKey && e.shiftKey && e.key === 'Enter') {
        handled()
        if (leaves(l.root).length > 1) setLayout({ ...l, zoomed: l.zoomed ? null : l.focused })
      } else if (e.metaKey && e.altKey && ARROW_EDGE[e.key]) {
        handled()
        const next = neighbor(l.root, l.focused, ARROW_EDGE[e.key])
        if (next) setLayout({ ...l, focused: next, zoomed: l.zoomed ? next : null })
      } else if (e.metaKey && !e.altKey && !e.shiftKey && e.key === '\\') {
        handled()
        toggleSidebar()
      } else if (e.key === 'Escape') setPaletteOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [setLayout, toggleSidebar])

  const all = leaves(layout.root)
  const focusedLeaf = findLeaf(layout.root, layout.focused)
  const focusedItem = resolve(focusedLeaf?.content ?? null)
  // Sidebar highlight follows the focused pane, with the live id.
  const selection: Selection =
    focusedItem?.kind === 'agent'
      ? { kind: 'agent', id: focusedItem.agent.id }
      : focusedItem?.kind === 'shell'
        ? { kind: 'shell', id: focusedItem.shell.id }
        : focusedItem?.kind === 'workspace'
          ? { kind: 'workspace', id: focusedItem.workspace.id }
          : focusedItem?.kind === 'settings'
            ? { kind: 'settings' }
            : null
  const onScreen = (c: Content) => all.length > 1 && !!leafShowing(layout.root, c)

  const renderPane = (leaf: Leaf, toolbar: ReactNode) => {
    const item = resolve(leaf.content)
    const focused = layout.focused === leaf.id
    if (!item) {
      return (
        <PaneMessage
          toolbar={toolbar}
          title={leaf.content?.kind === 'agent' ? 'Agent ended' : 'No longer available'}
          text={`This ${leaf.content?.kind ?? 'item'} is gone. Pick something else in the sidebar, or close the pane.`}
        />
      )
    }
    if (item.kind === 'agent') return <AgentView key={item.agent.id} agent={item.agent} state={state} onSelect={open} toolbar={toolbar} focused={focused} />
    if (item.kind === 'shell') return <ShellView key={item.shell.id} shell={item.shell} toolbar={toolbar} />
    if (item.kind === 'workspace')
      return (
        <WorkspaceView
          workspace={item.workspace}
          state={state}
          onSelect={open}
          onNewAgent={() => setNewAgentFolder(item.workspace.folder)}
          toolbar={toolbar}
        />
      )
    return <SettingsView state={state} toolbar={toolbar} />
  }

  const blank = layout.root.type === 'leaf' && !layout.root.content

  return (
    <div className={`app${sidebarHidden ? ' sidebar-hidden' : ''}`}>
      {/* Stays mounted so collapsing can animate; inert keeps it out of Tab order while hidden. */}
      <div className="sidebar-shell" inert={sidebarHidden} aria-hidden={sidebarHidden}>
        <Sidebar
          state={state}
          selection={selection}
          onSelect={open}
          onScreen={onScreen}
          onNewAgent={(f) => setNewAgentFolder(f ?? null)}
          onSearch={() => setPaletteOpen(true)}
        />
      </div>
      <main className="detail">
        <div className="titlebar-drag" />
        {blank ? (
          <Overview
            state={state}
            onSelect={open}
            onNewAgent={() => setNewAgentFolder(null)}
            onSplit={() => setLayout(splitLeaf(layoutRef.current, layoutRef.current.focused, 'right', null))}
            onDropItem={(raw) => open(JSON.parse(raw) as Content)}
          />
        ) : (
          <Panes layout={layout} onChange={setLayout} render={renderPane} onDrop={onDrop} />
        )}
      </main>
      {newAgentFolder !== undefined && (
        <NewAgentDialog
          state={state}
          initialFolder={newAgentFolder}
          onClose={() => setNewAgentFolder(undefined)}
          onCreated={(id) => {
            setNewAgentFolder(undefined)
            open({ kind: 'agent', id })
          }}
        />
      )}
      {paletteOpen && <Palette state={state} onClose={() => setPaletteOpen(false)} onSelect={open} />}
      {/* Last in the DOM: Electron applies app-region in document order, so a later
          drag strip would swallow clicks on this button. */}
      <button
        className="icon-btn sm sidebar-toggle"
        aria-label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
        aria-pressed={!sidebarHidden}
        title={`${sidebarHidden ? 'Show' : 'Hide'} sidebar (⌘\\)`}
        onClick={toggleSidebar}
      >
        {Icon.sidebar()}
      </button>
    </div>
  )
}
