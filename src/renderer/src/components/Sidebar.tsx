import { useEffect, useState } from 'react'
import type { Agent, CorralState, Shell } from '../../../shared/types'
import { inFolder, primaryPort, sortAgents } from '../useCorral'
import { DRAG_MIME } from './Panes'
import { Acct, Icon, composeIssues } from './ui'

export type Selection =
  | { kind: 'agent'; id: string; sessionId?: string }
  | { kind: 'shell'; id: string }
  | { kind: 'workspace'; id: string }
  | { kind: 'settings' }
  | null

type Mode = 'type' | 'workspace'
const MODE_KEY = 'corral.sidebarMode'

function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'workspace' ? 'workspace' : 'type'
  } catch {
    return 'type'
  }
}

interface Props {
  state: CorralState
  selection: Selection
  /** ⌘-click passes { split: true } to open next to the focused pane */
  onSelect: (s: Selection, opts?: { split?: boolean }) => void
  /** whether an item is visible in one of several panes (shown with ▣) */
  onScreen: (s: Exclude<Selection, null>) => boolean
  onNewAgent: (folder?: string) => void
  onSearch: () => void
}

export function Sidebar({ state, selection, onSelect, onScreen, onNewAgent, onSearch }: Props) {
  const [mode, setMode] = useState<Mode>(readMode)
  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {
      /* ignore */
    }
  }, [mode])

  const isSel = (kind: string, id: string) => selection?.kind === kind && 'id' in selection && selection.id === id

  /** `agent:<id>` or `shell:<id>` of the row being renamed inline */
  const [renaming, setRenaming] = useState<string | null>(null)
  const renameAgent = (a: Agent, name: string) =>
    void window.corral.request('agent.rename', { key: a.sessionId ?? a.id, name })
  const renameShell = (s: Shell, name: string) => void window.corral.request('shell.rename', { id: s.id, name })

  // Click opens in the focused pane, ⌘-click in a new split; drag onto a pane to place it.
  // Double-click a row, or press Enter / F2 on a selected row (Finder-style), to rename it.
  const rowProps = (key: string, sel: Exclude<Selection, null>) => ({
    onClick: (e: React.MouseEvent) => onSelect(sel, { split: e.metaKey }),
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG_MIME, JSON.stringify(sel))
      e.dataTransfer.effectAllowed = 'move'
    },
    onDoubleClick: () => setRenaming(key),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault()
        setRenaming(key)
      }
    },
    title: 'Click to open · ⌘-click to open in a split · drag onto a pane · double-click to rename'
  })
  const screenMark = (sel: Exclude<Selection, null>) =>
    onScreen(sel) && (
      <span className="on-screen" title="Open in a pane">
        ▣
      </span>
    )

  const agentRow = (a: Agent) => {
    const key = `agent:${a.id}`
    const cls = `row ${isSel('agent', a.id) ? 'selected' : ''}`
    const inner = (name: React.ReactNode) => (
      <>
        <span className={`dot ${a.status}`} title={a.status} />
        {name}
        <Acct id={a.accountId} />
      </>
    )
    if (renaming === key)
      return (
        <div key={a.id} className={cls}>
          {inner(<RenameInput value={a.name} onDone={(v) => (setRenaming(null), v && renameAgent(a, v))} />)}
        </div>
      )
    return (
      <button key={a.id} className={cls} {...rowProps(key, { kind: 'agent', id: a.id, sessionId: a.sessionId })}>
        {inner(
          <>
            <span className="row-name">{a.name}</span>
            {screenMark({ kind: 'agent', id: a.id, sessionId: a.sessionId })}
          </>
        )}
      </button>
    )
  }

  const shellRow = (s: Shell) => {
    const key = `shell:${s.id}`
    const cls = `row ${isSel('shell', s.id) ? 'selected' : ''}`
    const issues = s.source === 'compose' && s.running ? composeIssues(s).length : 0
    const inner = (name: React.ReactNode) => (
      <>
        <span className={`dot ${s.running ? 'idle' : 'off'}`} />
        {name}
        {issues > 0 && <span className="count">{issues}</span>}
        <span className="row-meta">{s.source === 'compose' ? 'compose' : primaryPort(s)}</span>
      </>
    )
    if (renaming === key)
      return (
        <div key={s.id} className={cls}>
          {inner(<RenameInput value={s.name} onDone={(v) => (setRenaming(null), v && renameShell(s, v))} />)}
        </div>
      )
    return (
      <button key={s.id} className={cls} {...rowProps(key, { kind: 'shell', id: s.id })}>
        {inner(
          <>
            <span className="row-name">{s.name}</span>
            {screenMark({ kind: 'shell', id: s.id })}
          </>
        )}
      </button>
    )
  }

  const addWorkspace = async () => {
    const folder = await window.corral.pickFolder()
    if (!folder) return
    await window.corral.request('workspace.add', { name: folder.split('/').pop(), folder })
  }

  const agents = sortAgents(state.agents)
  const live = agents.filter((a) => a.status !== 'idle').length
  const otherAgents = agents.filter((a) => !state.workspaces.some((w) => inFolder(a.cwd, w.folder)))
  const otherShells = state.shells.filter((s) => !state.workspaces.some((w) => inFolder(s.cwd, w.folder)))

  return (
    <aside className="sidebar">
      <div className="titlebar-drag" />
      <button className="search-btn" onClick={onSearch}>
        {Icon.search()}
        <span className="grow">Search</span>
        <kbd>⌘K</kbd>
      </button>
      <div className="segmented wide" role="tablist">
        <button role="tab" aria-selected={mode === 'type'} className={mode === 'type' ? 'on' : ''} onClick={() => setMode('type')}>
          By type
        </button>
        <button role="tab" aria-selected={mode === 'workspace'} className={mode === 'workspace' ? 'on' : ''} onClick={() => setMode('workspace')}>
          By workspace
        </button>
      </div>

      <div className="sidebar-scroll">
        {mode === 'type' ? (
          <>
            <Section title="Agents" meta={live ? `${live} live` : undefined} onAdd={() => onNewAgent()}>
              {agents.map(agentRow)}
              {!agents.length && <p className="empty-note">No agents running</p>}
            </Section>
            <Section title="Shells">
              {state.shells.map(shellRow)}
              {!state.shells.length && <p className="empty-note">Nothing listening</p>}
            </Section>
          </>
        ) : (
          <>
            <Section title="Workspaces" onAdd={addWorkspace}>
              {state.workspaces.map((w) => {
                const wsAgents = agents.filter((a) => inFolder(a.cwd, w.folder))
                const wsShells = state.shells.filter((s) => inFolder(s.cwd, w.folder))
                return (
                  <div key={w.id} className="ws-group">
                    <button className={`row ${isSel('workspace', w.id) ? 'selected' : ''}`} onClick={(e) => onSelect({ kind: 'workspace', id: w.id }, { split: e.metaKey })}>
                      <span className="glyph sm">{w.name.slice(0, 1).toUpperCase()}</span>
                      <span className="row-name">{w.name}</span>
                      {(wsAgents.length > 0 || wsShells.some((s) => s.running)) && <span className="dot idle sm" />}
                    </button>
                    <div className="ws-children">
                      {wsAgents.map(agentRow)}
                      {wsShells.map(shellRow)}
                    </div>
                  </div>
                )
              })}
              {!state.workspaces.length && <p className="empty-note">Add a project folder with +</p>}
            </Section>
            {(otherAgents.length > 0 || otherShells.length > 0) && (
              <Section title="Other">
                {otherAgents.map(agentRow)}
                {otherShells.map(shellRow)}
              </Section>
            )}
          </>
        )}
      </div>

      <div className="sidebar-foot">
        <button className={`row settings ${selection?.kind === 'settings' ? 'selected' : ''}`} onClick={(e) => onSelect({ kind: 'settings' }, { split: e.metaKey })}>
          {Icon.sliders()}
          <span className="row-name">Settings</span>
        </button>
      </div>
    </aside>
  )
}

function Section({ title, meta, onAdd, children }: { title: string; meta?: string; onAdd?: () => void; children: React.ReactNode }) {
  return (
    <nav className="section" aria-label={title}>
      <div className="section-head">
        <span className="eyebrow">{title}</span>
        <div>
          {meta && <span className="live-pill">{meta}</span>}
          {onAdd && (
            <button className="icon-btn xs" onClick={onAdd} aria-label={`Add to ${title}`} title={`Add to ${title}`}>
              {Icon.plus()}
            </button>
          )}
        </div>
      </div>
      {children}
    </nav>
  )
}

/** Inline name editor for a sidebar row. Enter saves, Escape or an unchanged value cancels. */
function RenameInput({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [draft, setDraft] = useState(value)
  const finish = (save: boolean) => {
    const v = draft.trim()
    onDone(save && v && v !== value ? v : null)
  }
  return (
    <input
      className="row-name row-rename"
      autoFocus
      value={draft}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
    />
  )
}
