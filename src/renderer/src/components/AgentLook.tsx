import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import type { Agent } from '../../../shared/types'
import { Icon } from './ui'

// Per-agent header icon and colour. Choices are stored by the helper (agent.appearance),
// keyed like renames, so they survive restarts and Take over.

const stroke = (paths: ReactNode, size = 20) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
)

export const AGENT_ICONS: Record<string, { label: string; draw: (size?: number) => ReactNode }> = {
  spark: { label: 'Spark', draw: (s) => Icon.spark({ size: s ?? 20 }) },
  bolt: { label: 'Bolt', draw: (s) => stroke(<path d="M13 3 5 14h6l-1 7 8-11h-6z" />, s) },
  code: { label: 'Code', draw: (s) => stroke(<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />, s) },
  bug: {
    label: 'Bug',
    draw: (s) =>
      stroke(
        <>
          <rect x="7" y="8" width="10" height="12" rx="5" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 19l3-2M20 19l-3-2" />
        </>,
        s
      )
  },
  rocket: {
    label: 'Rocket',
    draw: (s) =>
      stroke(
        <>
          <path d="M14 4c3 0 6 3 6 6l-7 7-6-6z" />
          <path d="M7 11H4l3-3h4M13 17v3l3-3v-4" />
          <circle cx="15" cy="9" r="1.5" />
        </>,
        s
      )
  },
  flask: { label: 'Flask', draw: (s) => stroke(<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9" />, s) },
  book: { label: 'Book', draw: (s) => stroke(<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7" />, s) },
  globe: {
    label: 'Globe',
    draw: (s) =>
      stroke(
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
        </>,
        s
      )
  },
  database: {
    label: 'Database',
    draw: (s) =>
      stroke(
        <>
          <ellipse cx="12" cy="5.5" rx="7" ry="2.5" />
          <path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
        </>,
        s
      )
  },
  shield: { label: 'Shield', draw: (s) => stroke(<path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z" />, s) },
  leaf: { label: 'Leaf', draw: (s) => stroke(<path d="M5 19c0-9 5-14 14-14 0 9-5 14-14 14zM5 19l7-7" />, s) },
  star: { label: 'Star', draw: (s) => stroke(<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />, s) }
}

export const AGENT_COLORS: Record<string, { label: string; hex: string }> = {
  amber: { label: 'Amber', hex: '#F5B23D' },
  orange: { label: 'Orange', hex: '#FF9F5A' },
  red: { label: 'Red', hex: '#F26D6D' },
  pink: { label: 'Pink', hex: '#F27BB5' },
  purple: { label: 'Purple', hex: '#B794FF' },
  blue: { label: 'Blue', hex: '#5B8CFF' },
  cyan: { label: 'Cyan', hex: '#5CC8E8' },
  green: { label: 'Green', hex: '#46D18A' },
  gray: { label: 'Gray', hex: '#A1A6B0' }
}

/** Inline tint for a chosen colour; undefined = the status-coloured tile from CSS. */
export function tintStyle(color?: string): CSSProperties | undefined {
  const hex = color && AGENT_COLORS[color]?.hex
  if (!hex) return undefined
  return {
    color: hex,
    background: `color-mix(in srgb, ${hex} 10%, transparent)`,
    borderColor: `color-mix(in srgb, ${hex} 25%, transparent)`
  }
}

/** Header tile: shows the agent's icon; click to choose icon and colour. */
export function AgentTile({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const look = agent.appearance ?? {}
  const icon = AGENT_ICONS[look.icon ?? ''] ?? AGENT_ICONS.spark

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])

  const set = async (patch: { icon?: string | null; color?: string | null }) => {
    setError(null)
    try {
      await window.corral.request('agent.appearance', { key: agent.sessionId ?? agent.id, ...patch })
    } catch (e) {
      const msg = String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      // An older helper or main process (started before this build) does not know the method.
      setError(/unknown method|not allowed/.test(msg) ? 'Restart Corral to save this' : msg)
    }
  }

  return (
    <div className="popover-anchor tile-anchor" ref={ref}>
      <button
        className={`tile tile-btn ${agent.status}`}
        style={tintStyle(look.color)}
        aria-label="Change icon and colour"
        aria-expanded={open}
        title="Change icon and colour"
        onClick={() => setOpen(!open)}
      >
        {icon.draw()}
      </button>
      {open && (
        <div className="popover look-picker" role="dialog" aria-label="Icon and colour">
          <div className="popover-head">
            <h2>Colour</h2>
          </div>
          <div className="swatches">
            <button
              className={`swatch-btn auto${!look.color ? ' on' : ''}`}
              aria-label="Follow status"
              aria-pressed={!look.color}
              title="Follow status"
              onClick={() => set({ color: null })}
            />
            {Object.entries(AGENT_COLORS).map(([key, c]) => (
              <button
                key={key}
                className={`swatch-btn${look.color === key ? ' on' : ''}`}
                style={{ background: c.hex }}
                aria-label={c.label}
                aria-pressed={look.color === key}
                title={c.label}
                onClick={() => set({ color: key })}
              />
            ))}
          </div>
          <div className="popover-head" style={{ borderTop: '1px solid var(--border-3)' }}>
            <h2>Icon</h2>
          </div>
          <div className="icon-grid">
            {Object.entries(AGENT_ICONS).map(([key, it]) => {
              const on = (look.icon ?? 'spark') === key
              return (
                <button
                  key={key}
                  className={`icon-btn sm${on ? ' on' : ''}`}
                  style={on ? tintStyle(look.color) : undefined}
                  aria-label={it.label}
                  aria-pressed={on}
                  title={it.label}
                  onClick={() => set({ icon: key === 'spark' ? null : key })}
                >
                  {it.draw(17)}
                </button>
              )
            })}
          </div>
          {error && <p className="error" style={{ padding: '0 16px 14px' }}>{error}</p>}
        </div>
      )}
    </div>
  )
}
