import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import { useEffect, useRef } from 'react'
import type { PtyData } from '../../../shared/types'
import type { TerminalProfile } from '../../../shared/terminalProfiles'
import { useTerminalProfile, xtermTheme } from '../terminalProfile'

/**
 * One live xterm per PTY, kept for the life of the renderer.
 *
 * Switching views or rearranging panes unmounts <Terminal>. Rebuilding xterm then meant
 * replaying the raw PTY byte stream into a fresh grid of a different size, and TUIs like
 * Claude Code (which draw with relative cursor moves sized to the old width) came out
 * garbled. Keeping the xterm and moving its element keeps the screen exactly as drawn;
 * xterm reflows it and the PTY resize lets the app repaint.
 */
interface LiveTerminal {
  term: XTerm
  el: HTMLDivElement
  mounts: number
  ended: boolean
  /** Fit to the current host and tell the PTY. */
  resize: () => void
  /** Replay scrollback once, the first time the terminal is on screen. */
  attach: () => void
  dispose: () => void
}

const live = new Map<string, LiveTerminal>()

function acquire(ptyId: string, profile: TerminalProfile): LiveTerminal {
  const existing = live.get(ptyId)
  if (existing) return existing

  const el = document.createElement('div')
  el.style.width = '100%'
  el.style.height = '100%'
  const term = new XTerm({
    fontFamily: 'SF Mono, Menlo, monospace',
    fontSize: 13,
    lineHeight: 1.2,
    cursorBlink: true,
    allowTransparency: true,
    macOptionIsMeta: true,
    scrollback: 10_000,
    theme: xtermTheme(profile),
    // OSC 8 hyperlinks (agents print these): open in the default browser, no confirm() prompt.
    linkHandler: { activate: (_e, uri) => void window.corral.openExternal(uri) }
  })
  const fit = new FitAddon()
  term.loadAddon(fit)

  let attachStarted = false
  let attached = false
  const sendSize = (cols: number, rows: number) => void window.corral.request('pty.resize', { ptyId, cols, rows })

  // Anything that arrives before the attach reply is already in the scrollback it returns.
  const offData = window.corral.on('pty.data', (d) => {
    const { ptyId: id, data } = d as PtyData
    if (id === ptyId && attached) term.write(data)
  })
  const offExit = window.corral.on('pty.exit', (d) => {
    if ((d as { ptyId: string }).ptyId !== ptyId) return
    t.ended = true
    term.write('\r\n\x1b[2m[session ended]\x1b[0m\r\n')
    if (t.mounts === 0) t.dispose()
  })
  const input = term.onData((data) => void window.corral.request('pty.write', { ptyId, data }))

  const t: LiveTerminal = {
    term,
    el,
    mounts: 0,
    ended: false,
    resize: () => {
      if (!el.isConnected) return
      try {
        fit.fit()
        if (attached) sendSize(term.cols, term.rows)
      } catch {
        /* not visible yet */
      }
    },
    attach: () => {
      if (attachStarted) return
      attachStarted = true
      void window.corral.request<{ scrollback: string | null }>('pty.attach', { ptyId }).then(({ scrollback }) => {
        if (scrollback) term.write(scrollback)
        attached = true
        // The replayed bytes were drawn at whatever size the PTY had then, so the live region
        // can still be off. Nudge the size so the app gets SIGWINCH and repaints cleanly,
        // even when the size hasn't changed.
        t.resize()
        if (term.cols > 2) {
          sendSize(term.cols - 1, term.rows)
          sendSize(term.cols, term.rows)
        }
      })
    },
    dispose: () => {
      live.delete(ptyId)
      offData()
      offExit()
      input.dispose()
      term.dispose()
    }
  }
  live.set(ptyId, t)
  return t
}

/** xterm.js view attached to a PTY owned by corrald. Survives remounts; replays scrollback only on first show. */
export function Terminal({ ptyId, focused = true }: { ptyId: string; focused?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const liveRef = useRef<LiveTerminal | null>(null)
  const focusedRef = useRef(focused)
  focusedRef.current = focused
  const profile = useTerminalProfile()
  const profileRef = useRef(profile)
  profileRef.current = profile

  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const t = acquire(ptyId, profileRef.current)
    t.mounts++
    parent.appendChild(t.el)
    if (!t.term.element) t.term.open(t.el)
    t.term.options.theme = xtermTheme(profileRef.current)
    t.resize()
    t.term.refresh(0, t.term.rows - 1)
    t.attach()

    const ro = new ResizeObserver(() => t.resize())
    ro.observe(parent)
    liveRef.current = t
    if (focusedRef.current) t.term.focus()

    return () => {
      ro.disconnect()
      liveRef.current = null
      t.mounts--
      // Another pane may already have taken the element; only detach it from ours.
      if (t.el.parentElement === parent) t.el.remove()
      if (t.ended && t.mounts === 0) t.dispose()
    }
  }, [ptyId])

  // Profile picked in Settings: restyle in place, no reattach.
  useEffect(() => {
    if (liveRef.current) liveRef.current.term.options.theme = xtermTheme(profile)
  }, [profile])

  // Moving pane focus (click, ⌘⌥-arrows) hands the keyboard to this terminal.
  useEffect(() => {
    if (focused) liveRef.current?.term.focus()
  }, [focused])

  // Padding around the grid takes the profile's background too; Corral's stays transparent.
  return <div className="terminal" ref={host} style={profile.background ? { background: profile.background } : undefined} />
}
