import { useEffect, useState } from 'react'
import { AgentView } from './components/AgentView'
import { NewAgentDialog } from './components/NewAgentDialog'
import { Palette } from './components/Palette'
import { SettingsView } from './components/SettingsView'
import { ShellView } from './components/ShellView'
import { Sidebar, type Selection } from './components/Sidebar'
import { WorkspaceView } from './components/WorkspaceView'
import { useCorralState } from './useCorral'

export function App() {
  const state = useCorralState()
  const [selection, setSelection] = useState<Selection>(null)
  const [newAgentFolder, setNewAgentFolder] = useState<string | null | undefined>(undefined)
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => window.corral.on('palette:open', () => setPaletteOpen(true)), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === 'k') setPaletteOpen(true)
      if (e.key === 'Escape') setPaletteOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const agent = selection?.kind === 'agent' ? state.agents.find((a) => a.id === selection.id) : undefined
  const shell = selection?.kind === 'shell' ? state.shells.find((s) => s.id === selection.id) : undefined
  const workspace = selection?.kind === 'workspace' ? state.workspaces.find((w) => w.id === selection.id) : undefined

  return (
    <div className="app">
      <Sidebar state={state} selection={selection} onSelect={setSelection} onNewAgent={(f) => setNewAgentFolder(f ?? null)} />
      <main className="detail">
        <div className="titlebar-drag" />
        {agent && <AgentView key={agent.id} agent={agent} state={state} onSelect={setSelection} />}
        {shell && <ShellView key={shell.id} shell={shell} />}
        {workspace && (
          <WorkspaceView
            workspace={workspace}
            state={state}
            onSelect={setSelection}
            onNewAgent={() => setNewAgentFolder(workspace.folder)}
          />
        )}
        {selection?.kind === 'settings' && <SettingsView state={state} />}
        {!agent && !shell && !workspace && selection?.kind !== 'settings' && (
          <div className="empty">
            <h1>Corral</h1>
            <p>
              {state.agents.length} agents · {state.shells.filter((s) => s.running).length} servers running
            </p>
            <button className="btn primary" onClick={() => setNewAgentFolder(null)}>
              New agent
            </button>
            <p className="hint">⌥Space or ⌘K to search</p>
          </div>
        )}
      </main>
      {newAgentFolder !== undefined && (
        <NewAgentDialog
          state={state}
          initialFolder={newAgentFolder}
          onClose={() => setNewAgentFolder(undefined)}
          onCreated={(id) => {
            setNewAgentFolder(undefined)
            setSelection({ kind: 'agent', id })
          }}
        />
      )}
      {paletteOpen && <Palette state={state} onClose={() => setPaletteOpen(false)} onSelect={setSelection} />}
    </div>
  )
}
