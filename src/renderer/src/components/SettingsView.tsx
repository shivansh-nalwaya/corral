import { type ReactNode, useEffect, useState } from 'react'
import { TERMINAL_PROFILES, type TerminalProfile } from '../../../shared/terminalProfiles'
import type { CorralState } from '../../../shared/types'
import { applyTerminalProfile, useTerminalProfile } from '../terminalProfile'
import { Acct, tildify } from './ui'

interface Settings {
  hideDock: boolean
  editor: string
  paletteShortcut: string
  terminalProfile: string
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
    const next = await window.corral.request<Settings>('settings.set', patch)
    setSettings(next)
    applyTerminalProfile(next.terminalProfile)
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
    <div className="view settings-view">
      <header className="settings-header">
        <div>
          <h1>Settings</h1>
          <p>App preferences, hidden shells and agent accounts</p>
        </div>
        <div className="actions">{toolbar}</div>
      </header>

      <div className="settings-body">
        <section className="panel">
          <div className="panel-head settings">
            <h2>App</h2>
          </div>
          <div className="s-row">
            <div className="s-label">
              <span>Hide Dock icon</span>
              <span>Run from the menu bar only</span>
            </div>
            <button
              className={`switch${settings.hideDock ? ' on' : ''}`}
              role="switch"
              aria-checked={settings.hideDock}
              aria-label="Hide Dock icon"
              onClick={() => update({ hideDock: !settings.hideDock })}
            />
          </div>
          <div className="s-row">
            <div className="s-label">
              <label htmlFor="set-editor">Editor</label>
              <span>App used by “Open in editor”</span>
            </div>
            <input
              id="set-editor"
              className="input"
              value={settings.editor}
              onChange={(e) => setSettings({ ...settings, editor: e.target.value })}
              onBlur={() => update({ editor: settings.editor })}
            />
          </div>
          <div className="s-row">
            <div className="s-label">
              <label htmlFor="set-shortcut">Palette shortcut</label>
              <span>Takes effect after restart</span>
            </div>
            <div className="input-box">
              <input
                id="set-shortcut"
                className="mono"
                style={{ fontSize: 13 }}
                value={settings.paletteShortcut}
                onChange={(e) => setSettings({ ...settings, paletteShortcut: e.target.value })}
                onBlur={() => update({ paletteShortcut: settings.paletteShortcut })}
              />
              <kbd>{prettyAccelerator(settings.paletteShortcut)}</kbd>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head settings">
            <h2>Terminal</h2>
            <span className="muted">Colour profile for agent and shell terminals</span>
          </div>
          <TerminalProfiles onPick={(id) => update({ terminalProfile: id })} />
        </section>

        {state.hiddenShells.length > 0 && (
          <section className="panel">
            <div className="panel-head settings">
              <h2>Hidden shells</h2>
              <span className="muted">{state.hiddenShells.length} hidden from the sidebar</span>
            </div>
            {state.hiddenShells.map((h) => (
              <div key={h.id} className="s-row tight">
                <span className="grow" style={{ fontSize: 13.5, fontWeight: 500 }}>
                  {h.name}
                </span>
                <span className="mono muted" style={{ fontSize: 12 }}>
                  {h.id.split(':')[0]}
                </span>
                <button className="btn sm" onClick={() => void window.corral.request('shell.hide', { id: h.id, hidden: false })}>
                  Unhide
                </button>
              </div>
            ))}
          </section>
        )}

        <section className="panel">
          <div className="panel-head settings">
            <h2>Accounts</h2>
            <span className="muted">Status hooks report agent state to Corral</span>
          </div>
          {state.accounts.map((a) => {
            const installed = !!hooks.find((h) => h.accountId === a.id)?.installed
            return (
              <div key={a.id} className="s-row tight">
                <Acct id={a.id} className="fixed" />
                <span className="grow mono" style={{ minWidth: 160, fontSize: 12.5, color: '#C9CCD2' }}>
                  {tildify(a.configDir)}
                </span>
                {a.kind === 'claude' ? (
                  <button className="btn sm" onClick={() => toggleHooks(a.id, installed)}>
                    {installed ? 'Remove status hooks' : 'Install status hooks'}
                  </button>
                ) : (
                  <span className="muted" style={{ fontSize: 12.5, padding: '0 4px' }}>
                    Notify wrapper — coming soon
                  </span>
                )}
              </div>
            )
          })}
          {error && <p className="error s-row">{error}</p>}
        </section>

        <section className="card danger-zone">
          <div className="s-label" style={{ flex: '1 1 280px' }}>
            <h2>Quit Corral</h2>
            <span>Stops every agent and server Corral started</span>
          </div>
          <button className="btn danger" onClick={() => window.corral.quitAll()}>
            Quit and stop all…
          </button>
        </section>
      </div>
    </div>
  )
}

function TerminalProfiles({ onPick }: { onPick: (id: string) => void }) {
  const selected = useTerminalProfile()
  return (
    <div className="profile-grid" role="radiogroup" aria-label="Terminal colour profile">
      {TERMINAL_PROFILES.map((p) => (
        <button
          key={p.id}
          className={`profile-tile${p.id === selected.id ? ' selected' : ''}`}
          role="radio"
          aria-checked={p.id === selected.id}
          onClick={() => onPick(p.id)}
        >
          <ProfilePreview profile={p} />
          <span className="profile-name">{p.name}</span>
        </button>
      ))}
    </div>
  )
}

/** Miniature prompt in the profile's own colours, plus its six chromatic ANSI colours. */
function ProfilePreview({ profile: p }: { profile: TerminalProfile }) {
  return (
    <span className="profile-preview mono" style={{ background: p.background ?? 'var(--sunken)', color: p.foreground }}>
      <span>
        <span style={{ color: p.ansi[2] }}>~</span> $ ls<span className="profile-cursor" style={{ background: p.cursor }} />
      </span>
      <span className="profile-swatches">
        {p.ansi.slice(1, 7).map((c, i) => (
          <span key={i} style={{ background: c }} />
        ))}
      </span>
    </span>
  )
}

/** "Alt+Space" → "⌥ Space" */
function prettyAccelerator(acc: string): string {
  const map: Record<string, string> = { alt: '⌥', option: '⌥', cmd: '⌘', command: '⌘', commandorcontrol: '⌘', cmdorctrl: '⌘', shift: '⇧', ctrl: '⌃', control: '⌃' }
  return acc
    .split('+')
    .map((k) => map[k.trim().toLowerCase()] ?? k.trim())
    .join(' ')
}
