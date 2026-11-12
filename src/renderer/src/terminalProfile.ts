import type { ITheme } from '@xterm/xterm'
import { useSyncExternalStore } from 'react'
import { DEFAULT_TERMINAL_PROFILE, type TerminalProfile, terminalProfile } from '../../shared/terminalProfiles'

// One subscription for the whole window: every Terminal reads the selected profile from here,
// and the helper's 'settings' event (sent on every settings.set) switches them all at once.
let current = terminalProfile(DEFAULT_TERMINAL_PROFILE)
const listeners = new Set<() => void>()

/** Also called with settings.set's reply, so this window switches even if the broadcast is missed. */
export function applyTerminalProfile(id: string | undefined): void {
  const next = terminalProfile(id)
  if (next === current) return
  current = next
  for (const l of listeners) l()
}

void window.corral.request<{ terminalProfile?: string }>('settings.get').then((s) => applyTerminalProfile(s.terminalProfile))
window.corral.on('settings', (s) => applyTerminalProfile((s as { terminalProfile?: string }).terminalProfile))

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useTerminalProfile(): TerminalProfile {
  return useSyncExternalStore(subscribe, () => current)
}

export function xtermTheme(p: TerminalProfile): ITheme {
  const [black, red, green, yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite] = p.ansi
  return {
    background: p.background ?? '#00000000',
    foreground: p.foreground,
    cursor: p.cursor,
    cursorAccent: p.background ?? '#0c0d10',
    selectionBackground: p.selection,
    black, red, green, yellow, blue, magenta, cyan, white,
    brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite
  }
}
