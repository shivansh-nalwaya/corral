import { type ReactNode, useEffect, useState } from 'react'
import type { CorralState } from '../../../shared/types'

interface Settings {
  hideDock: boolean
  editor: string
  paletteShortcut: string
}

export function SettingsView({ state, toolbar }: { state: CorralState; toolbar?: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [hooks, setHooks] = useState<{ accountId: string; installed: boolean }[]>([])
  const [error, setError] = useState<string | null>(null)

  const loadHooks = () => void window.corral.request<typeof hooks>('hooks.status').then(setHooks)
  useEffect(() => {
    void window.corral.request<Settings>('settings.get').then(setSettings)
    loadHooks()
  }, [])

  const update = async (patch: Partial<Settings>) => {
    setSettings(await window.corral.request<Settings>('settings.set', patch))
    if (patch.hideDock !== undefined) await window.corral.setDockHidden(patch.hideDock)
  }

  const toggleHooks = async (accountId: string, installed: boolean) => {
    const verb = installed ? 'Remove' : 'Install'
    if (!confirm(`${verb} Corral hooks in ${accountId}'s settings.json? A backup is written first.`)) return
    try {
      await window.corral.request(installed ? 'hooks.uninstall' : 'hooks.install', { accountId })
      loadHooks()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!settings) return null
  return (
    <div className="settings-view">
      <header className="detail-header">
        <div className="header-text">
          <h2>Settings</h2>
        </div>
        <div className="header-actions">{toolbar}</div>
      </header>

      <div className="glass pane form">
        <h4>App</h4>
        <label className="check">
          <input type="checkbox" checked={settings.hideDock} onChange={(e) => update({ hideDock: e.target.checked })} />
          Hide Dock icon (menu bar only)
        </label>
        <label>
          Editor (app name for “Open in editor”)
          <input value={settings.editor} onChange={(e) => setSettings({ ...settings, editor: e.target.value })} onBlur={() => update({ editor: settings.editor })} />
        </label>
        <label>
          Palette shortcut (restart to apply)
          <input value={settings.paletteShortcut} onChange={(e) => setSettings({ ...settings, paletteShortcut: e.target.value })} onBlur={() => update({ paletteShortcut: settings.paletteShortcut })} />
        </label>
      </div>

      {state.hiddenShells.length > 0 && (
        <div className="glass pane form">
          <h4>Hidden shells</h4>
          {state.hiddenShells.map((h) => (
            <div key={h.id} className="row static">
              <span className="row-name">{h.name}</span>
              <span className="muted small mono">{h.id.split(':')[0]}</span>
              <button className="btn small" onClick={() => void window.corral.request('shell.hide', { id: h.id, hidden: false })}>
                Unhide
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="glass pane form">
        <h4>Accounts</h4>
        {state.accounts.map((a) => (
          <div key={a.id} className="row static">
            <span className={`badge acct-${a.id}`}>{a.label}</span>
            <span className="row-name mono small">{a.configDir}</span>
            {a.kind === 'claude' ? (
              <button className="btn small" onClick={() => toggleHooks(a.id, !!hooks.find((h) => h.accountId === a.id)?.installed)}>
                {hooks.find((h) => h.accountId === a.id)?.installed ? 'Remove status hooks' : 'Install status hooks'}
              </button>
            ) : (
              <span className="muted small">notify wrapper — TODO</span>
            )}
          </div>
        ))}
        {error && <p className="error small">{error}</p>}
      </div>

      <div className="glass pane form">
        <h4>Corral</h4>
        <button className="btn danger" onClick={() => window.corral.quitAll()}>
          Quit and stop all agents and servers…
        </button>
      </div>
    </div>
  )
}
