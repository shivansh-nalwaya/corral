import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import { useEffect, useRef } from 'react'
import type { PtyData } from '../../../shared/types'

/** xterm.js view attached to a PTY owned by corrald. Reattaches with scrollback on mount. */
export function Terminal({ ptyId, focused = true }: { ptyId: string; focused?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const focusedRef = useRef(focused)
  focusedRef.current = focused

  useEffect(() => {
    if (!host.current) return
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const term = new XTerm({
      fontFamily: 'SF Mono, Menlo, monospace',
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      allowTransparency: true,
      macOptionIsMeta: true,
      scrollback: 10_000,
      theme: dark
        ? { background: '#00000000', foreground: '#e6e6e6', cursor: '#e6e6e6', selectionBackground: '#ffffff33' }
        : { background: '#00000000', foreground: '#1d1d1f', cursor: '#1d1d1f', selectionBackground: '#0000001f' }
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

  // Moving pane focus (click, ⌘⌥-arrows) hands the keyboard to this terminal.
  useEffect(() => {
    if (focused) termRef.current?.focus()
  }, [focused])

  return <div className="terminal" ref={host} />
}
