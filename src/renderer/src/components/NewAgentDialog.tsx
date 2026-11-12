import { useEffect, useState } from 'react'
import type { Agent, CorralState, PermissionMode } from '../../../shared/types'
import { Acct, Icon, tildify } from './ui'

interface Props {
  state: CorralState
  initialFolder: string | null
  onClose: () => void
  onCreated: (agentId: string) => void
}

const CLAUDE_MODELS = ['opus-5-5', 'sonnet-5-5', 'haiku-5-5', 'fable-5-2']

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
        model: model ? (account?.kind === 'claude' && CLAUDE_MODELS.includes(model) ? `claude-${model}` : model) : undefined,
        permissionMode: effectiveMode
      })
      onCreated(agent.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.metaKey && e.key === 'Enter') {
        e.preventDefault()
        void create()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="modal-backdrop center" onMouseDown={onClose}>
      <form
        className="dialog"
        role="dialog"
        aria-labelledby="na-title"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <div className="dialog-head">
          <div>
            <h2 id="na-title">New agent</h2>
            <p>Start a coding agent in a folder</p>
          </div>
          <button type="button" className="icon-btn sm" aria-label="Close" onClick={onClose}>
            {Icon.close()}
          </button>
        </div>

        <div className="dialog-body">
          <fieldset>
            <legend>Account</legend>
            <div className="choice-grid">
              {state.accounts.map((a) => (
                <button
                  type="button"
                  key={a.id}
                  className="choice"
                  aria-pressed={a.id === accountId}
                  onClick={() => {
                    setAccountId(a.id)
                    setModel('')
                  }}
                >
                  <Acct id={a.id} />
                  <span className="mono">{tildify(a.configDir)}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="na-folder">Folder</label>
            <div className="folder-input">
              <div className="input-box">
                {Icon.folder()}
                <input id="na-folder" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/Users/you/Projects/app" />
              </div>
              <button type="button" className="btn" onClick={async () => setCwd((await window.corral.pickFolder()) ?? cwd)}>
                Choose…
              </button>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="na-name">Name</label>
              <input id="na-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${cwd.split('/').pop() || 'folder'}-xx`} />
            </div>
            <div className="field">
              <label htmlFor="na-model">Model</label>
              {account?.kind === 'claude' ? (
                <select id="na-model" className="input" value={model} onChange={(e) => setModel(e.target.value)}>
                  <option value="">Default</option>
                  {CLAUDE_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input id="na-model" className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Default" />
              )}
            </div>
          </div>

          <fieldset>
            <legend>Permissions</legend>
            <div className="grid-2" style={{ gap: 8 }}>
              <button type="button" className="choice lg" aria-pressed={effectiveMode === 'skip'} onClick={() => setPermissionMode('skip')}>
                <strong>Skip prompts</strong>
                <small>Runs tools without asking</small>
              </button>
              <button type="button" className="choice lg" aria-pressed={effectiveMode === 'default'} onClick={() => setPermissionMode('default')}>
                <strong>Ask</strong>
                <small>Asks before each tool use</small>
              </button>
            </div>
          </fieldset>
          {error && <p className="error">{error}</p>}
        </div>

        <div className="dialog-foot">
          <span>Opens in the focused pane</span>
          <div>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? 'Starting…' : 'Start agent'}
              <kbd>⌘↵</kbd>
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
