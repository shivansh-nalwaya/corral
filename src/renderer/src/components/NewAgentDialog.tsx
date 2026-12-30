import { useEffect, useRef, useState } from 'react'
import type { Agent, CorralState, PermissionMode } from '../../../shared/types'
import { Acct, Icon, tildify } from './ui'

interface Props {
  state: CorralState
  initialFolder: string | null
  onClose: () => void
  onCreated: (agentId: string) => void
}

const CLAUDE_MODELS = ['opus-5-5', 'sonnet-5-5', 'haiku-5-5', 'fable-5-2']

// Recently started agent setups, newest first, for one-click re-creation.
interface Recent {
  accountId: string
  cwd: string
  model: string
  permissionMode: PermissionMode
}
const RECENTS_KEY = 'corral.recentAgents'
const MAX_RECENTS = 4
const sameRecent = (a: Recent, b: Recent) =>
  a.accountId === b.accountId && a.cwd === b.cwd && a.model === b.model && a.permissionMode === b.permissionMode

function loadRecents(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]')
    return Array.isArray(v) ? (v as Recent[]) : []
  } catch {
    return []
  }
}

function saveRecent(r: Recent) {
  try {
    const next = [r, ...loadRecents().filter((x) => !sameRecent(x, r))].slice(0, MAX_RECENTS)
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next))
  } catch {
    // storage unavailable: recents are a convenience only
  }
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
  const [recents] = useState(() =>
    loadRecents().filter((r) => state.accounts.some((a) => a.id === r.accountId))
  )

  const spawn = async (r: Recent, agentName?: string) => {
    if (!r.cwd) return setError('Choose a folder')
    const kind = state.accounts.find((a) => a.id === r.accountId)?.kind
    setBusy(true)
    setError(null)
    try {
      const agent = await window.corral.request<Agent>('agent.spawn', {
        accountId: r.accountId,
        cwd: r.cwd,
        name: agentName || undefined,
        model: r.model ? (kind === 'claude' && CLAUDE_MODELS.includes(r.model) ? `claude-${r.model}` : r.model) : undefined,
        permissionMode: r.permissionMode
      })
      saveRecent(r)
      onCreated(agent.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  const nameRef = useRef<HTMLInputElement>(null)
  const folderRef = useRef<HTMLInputElement>(null)
  // Opened with ⌘N, the keyboard would otherwise stay with the terminal behind the dialog.
  useEffect(() => {
    const before = document.activeElement
    ;(cwd ? nameRef : folderRef).current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])
  const current: Recent = { accountId, cwd: cwd.trim(), model: model.trim(), permissionMode: effectiveMode }
  const fill = (r: Recent) => {
    setAccountId(r.accountId)
    setCwd(r.cwd)
    setModel(r.model)
    setPermissionMode(r.permissionMode)
    setError(null)
    nameRef.current?.focus()
  }

  const create = () => spawn({ accountId, cwd: cwd.trim(), model: model.trim(), permissionMode: effectiveMode }, name)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.metaKey && !e.shiftKey && e.key === 'Enter') {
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
          {recents.length > 0 && (
            <fieldset>
              <legend>Recent</legend>
              <div className="recent-list">
                {recents.map((r) => (
                  <button
                    type="button"
                    key={`${r.accountId}|${r.cwd}|${r.model}|${r.permissionMode}`}
                    className="recent"
                    aria-pressed={sameRecent(r, current)}
                    title={r.cwd}
                    onClick={() => fill(r)}
                  >
                    <Acct id={r.accountId} />
                    <span className="recent-path">{tildify(r.cwd)}</span>
                    <span className="recent-meta">
                      {[r.model, r.permissionMode === 'skip' ? 'Skip prompts' : 'Ask'].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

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
                <input id="na-folder" ref={folderRef} value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/Users/you/Projects/app" />
              </div>
              <button type="button" className="btn" onClick={async () => setCwd((await window.corral.pickFolder()) ?? cwd)}>
                Choose…
              </button>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="na-name">Name</label>
              <input id="na-name" ref={nameRef} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${cwd.split('/').pop() || 'folder'}-xx`} />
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
