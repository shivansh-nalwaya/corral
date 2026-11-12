import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import { useEffect, useRef } from 'react'
import type { PtyData } from '../../../shared/types'
import { useTerminalProfile, xtermTheme } from '../terminalProfile'

/** xterm.js view attached to a PTY owned by corrald. Reattaches with scrollback on mount. */
export function Terminal({ ptyId, focused = true }: { ptyId: string; focused?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const focusedRef = useRef(focused)
  focusedRef.current = focused
  const profile = useTerminalProfile()
  const profileRef = useRef(profile)
  profileRef.current = profile

  useEffect(() => {
    if (!host.current) return
    const term = new XTerm({
      fontFamily: 'SF Mono, Menlo, monospace',
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      allowTransparency: true,
      macOptionIsMeta: true,
      scrollback: 10_000,
      theme: xtermTheme(profileRef.current)
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host.current)

    const resize = () => {
      try {
        fit.fit()
        void window.corral.request('pty.resize', { ptyId, cols: term.cols, rows: term.rows })
      } catch {
        /* not visible yet */
      }
    }

    let attached = false
    const queued: string[] = []
    const offData = window.corral.on('pty.data', (d) => {
      const { ptyId: id, data } = d as PtyData
      if (id !== ptyId) return
      if (attached) term.write(data)
      else queued.push(data)
    })
    const offExit = window.corral.on('pty.exit', (d) => {
      if ((d as { ptyId: string }).ptyId === ptyId) term.write('\r\n\x1b[2m[session ended]\x1b[0m\r\n')
    })

    void window.corral.request<{ scrollback: string | null }>('pty.attach', { ptyId }).then(({ scrollback }) => {
      if (scrollback) term.write(scrollback)
      // Data that raced the attach may duplicate the scrollback tail; acceptable for v1.
      attached = true
      resize()
    })

    const input = term.onData((data) => void window.corral.request('pty.write', { ptyId, data }))
    const ro = new ResizeObserver(resize)
    ro.observe(host.current)
    termRef.current = term
    if (focusedRef.current) term.focus()

    return () => {
      ro.disconnect()
      input.dispose()
      offData()
      offExit()
      termRef.current = null
      term.dispose()
    }
  }, [ptyId])

  // Profile picked in Settings: restyle in place, no reattach.
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = xtermTheme(profile)
  }, [profile])

  // Moving pane focus (click, ⌘⌥-arrows) hands the keyboard to this terminal.
  useEffect(() => {
    if (focused) termRef.current?.focus()
  }, [focused])

  // Padding around the grid takes the profile's background too; Corral's stays transparent.
  return <div className="terminal" ref={host} style={profile.background ? { background: profile.background } : undefined} />
}
