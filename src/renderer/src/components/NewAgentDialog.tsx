import { useState } from 'react'
import type { Agent, CorralState, PermissionMode } from '../../../shared/types'

interface Props {
  state: CorralState
  initialFolder: string | null
  onClose: () => void
  onCreated: (agentId: string) => void
}

export function NewAgentDialog({ state, initialFolder, onClose, onCreated }: Props) {
  const [accountId, setAccountId] = useState(state.accounts[0]?.id ?? 'claudeo')
  const [cwd, setCwd] = useState(initialFolder ?? state.workspaces[0]?.folder ?? '')
  const [name, setName] = useState('')
  const [model, setModel] = useState('')
  const account = state.accounts.find((a) => a.id === accountId)
  // Claude default matches the claudeo/claudep launcher; Codex defaults to its own approvals.
  const [permissionMode, setPermissionMode] = useState<PermissionMode | null>(null)
  const effectiveMode: PermissionMode = permissionMode ?? (account?.kind === 'claude' ? 'skip' : 'default')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const create = async () => {
    if (!cwd) return setError('Choose a folder')
    setBusy(true)
    setError(null)
    try {
      const agent = await window.corral.request<Agent>('agent.spawn', {
        accountId,
        cwd,
        name: name || undefined,
        model: model || undefined,
        permissionMode: effectiveMode
      })
      onCreated(agent.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal glass" onClick={(e) => e.stopPropagation()}>
        <h3>New agent</h3>
        <label>
          Account
          <div className="segmented">
            {state.accounts.map((a) => (
              <button key={a.id} className={a.id === accountId ? 'on' : ''} onClick={() => setAccountId(a.id)}>
                {a.label}
              </button>
            ))}
          </div>
        </label>
        <label>
          Folder
          <div className="input-row">
            <input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/Users/you/Projects/app" className="mono" />
            <button className="btn" onClick={async () => setCwd((await window.corral.pickFolder()) ?? cwd)}>
              Choose…
            </button>
          </div>
        </label>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${cwd.split('/').pop() || 'folder'}-xx`} />
        </label>
        <label>
          Model
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="default" />
        </label>
        <label>
          Permissions
          <div className="segmented">
            <button className={effectiveMode === 'skip' ? 'on' : ''} onClick={() => setPermissionMode('skip')}>
              Skip prompts
            </button>
            <button className={effectiveMode === 'default' ? 'on' : ''} onClick={() => setPermissionMode('default')}>
              Ask
            </button>
          </div>
        </label>
        {error && <p className="error small">{error}</p>}
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={create} disabled={busy}>
            Start
          </button>
        </div>
      </div>
    </div>
  )
}
