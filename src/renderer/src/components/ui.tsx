import type React from 'react'
import type { ReactNode, SVGProps } from 'react'
import type { AgentStatus, Shell } from '../../../shared/types'

// Shared atoms: stroke icons (24-unit grid), status dots, account badges and number formatting.

type IconProps = { size?: number } & Omit<SVGProps<SVGSVGElement>, 'width' | 'height'>

function svg(paths: ReactNode, { size = 16, strokeWidth = 1.8, ...rest }: IconProps, fill = false) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke={fill ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths}
    </svg>
  )
}

export const Icon = {
  search: (p: IconProps = {}) => svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>, { size: 15, strokeWidth: 2, ...p }),
  plus: (p: IconProps = {}) => svg(<path d="M12 5v14M5 12h14" />, { size: 14, strokeWidth: 2, ...p }),
  sliders: (p: IconProps = {}) =>
    svg(
      <>
        <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
        <circle cx="15" cy="6" r="2" />
        <circle cx="9" cy="12" r="2" />
        <circle cx="17" cy="18" r="2" />
      </>,
      p
    ),
  sidebar: (p: IconProps = {}) => svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>, p),
  splitRow: (p: IconProps = {}) => svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16" /></>, p),
  splitCol: (p: IconProps = {}) => svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 12h18" /></>, p),
  close: (p: IconProps = {}) => svg(<path d="M6 6l12 12M18 6 6 18" />, p),
  maximize: (p: IconProps = {}) => svg(<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />, { size: 15, ...p }),
  restore: (p: IconProps = {}) => svg(<path d="M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7" />, { size: 15, ...p }),
  code: (p: IconProps = {}) => svg(<path d="m8 8-4 4 4 4M16 8l4 4-4 4" />, { size: 15, ...p }),
  terminal: (p: IconProps = {}) => svg(<path d="m5 8 4 4-4 4M12 16h7" />, p),
  stop: (p: IconProps = {}) => svg(<rect x="5" y="5" width="14" height="14" rx="2" />, { size: 13, ...p }, true),
  restart: (p: IconProps = {}) => svg(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>, { size: 14, strokeWidth: 2, ...p }),
  info: (p: IconProps = {}) => svg(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>, { size: 17, ...p }),
  copy: (p: IconProps = {}) => svg(<><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a1 1 0 0 1 1-1h9" /></>, { size: 15, ...p }),
  box: (p: IconProps = {}) => svg(<><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></>, { size: 20, ...p }),
  folder: (p: IconProps = {}) => svg(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />, { size: 15, ...p }),
  trash: (p: IconProps = {}) => svg(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />, { size: 14, ...p }),
  spark: (p: IconProps = {}) =>
    svg(<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />, { size: 20, ...p }),
  gauge: (p: IconProps = {}) => svg(<><path d="M3.3 19a10 10 0 1 1 17.4 0" /><path d="m12 14 4-4" /></>, { size: 17, strokeWidth: 2, ...p }),
  arrows: (p: IconProps = {}) => svg(<><path d="M7 19V5M3 9l4-4 4 4" /><path d="M17 5v14M13 15l4 4 4-4" /></>, { size: 17, strokeWidth: 2, ...p }),
  branch: (p: IconProps = {}) =>
    svg(
      <>
        <circle cx="6" cy="6" r="2.5" />
        <circle cx="18" cy="6" r="2.5" />
        <circle cx="18" cy="18" r="2.5" />
        <path d="M8.5 6h7M6 8.5v4.5a3 3 0 0 0 3 3h6.5" />
      </>,
      { size: 17, strokeWidth: 2, ...p }
    ),
  eyeOff: (p: IconProps = {}) =>
    svg(
      <>
        <path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 9 7a8.6 8.6 0 0 1-2.2 3.3M6.2 6.6C4.1 8 3 10.2 3 12c0 2 4 7 9 7a9.3 9.3 0 0 0 4.4-1.1" />
        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
      </>,
      p
    ),
  play: (p: IconProps = {}) => svg(<path d="M7 5v14l12-7z" />, { size: 14, ...p }, true),
  pause: (p: IconProps = {}) => svg(<><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></>, p),
  power: (p: IconProps = {}) => svg(<><path d="M12 3v9" /><path d="M6.3 6.3a8 8 0 1 0 11.4 0" /></>, p),
  takeOver: (p: IconProps = {}) => svg(<><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M3 12h11M10 8l4 4-4 4" /></>, p),
  lines: (p: IconProps = {}) => svg(<path d="M4 6h16M4 10h10M4 14h16M4 18h7" />, { size: 20, ...p })
}

/** Icon-only action button; `label` is the tooltip and accessible name. */
export function IconButton({
  label,
  tone,
  className = '',
  children,
  ...rest
}: { label: string; tone?: 'primary' | 'danger' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={`icon-btn${tone ? ` ${tone}` : ''} ${className}`} aria-label={label} title={label}>
      {children}
    </button>
  )
}

export const STATUS_WORD: Record<AgentStatus, string> = { idle: 'Idle', running: 'Working', waiting: 'Needs input' }

export function Dot({ tone, small }: { tone: string; small?: boolean }) {
  return <span className={`dot ${tone}${small ? ' sm' : ''}`} />
}

export function Acct({ id, className = '' }: { id: string | null | undefined; className?: string }) {
  if (!id) return null
  return <span className={`acct acct-${id} ${className}`}>{id}</span>
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k`
  return String(n)
}

export function fmtCost(usd: number): string {
  return `$${usd < 10 ? usd.toFixed(2) : Math.round(usd)}`
}

/** "2m" → value "2", unit "m" for the big card numbers. */
export function splitUnit(s: string): [string, string] {
  const m = s.match(/^([\d.]+)(.*)$/)
  return m ? [m[1], m[2]] : [s, '']
}

export function tildify(p: string | undefined): string {
  if (!p) return ''
  return p.replace(/^\/Users\/[^/]+/, '~')
}

export interface ContainerHealth {
  name: string
  tone: 'ok' | 'bad' | 'off' | 'dim'
  dot: string
  health: string
  uptime: string
  issue: boolean
}

/** Health and uptime of a compose container from `docker compose ps` fields. */
export function containerHealth(c: NonNullable<Shell['containers']>[number]): ContainerHealth {
  if (c.state !== 'running') {
    const code = c.status.match(/\((\d+)\)/)?.[1]
    const ago = c.status.replace(/^\w+(\s*\(\d+\))?\s*/, '')
    return { name: c.name, tone: 'off', dot: 'off', health: code ? `Exited (${code})` : cap(c.state), uptime: ago, issue: true }
  }
  const uptime = c.status.replace(/^Up\s+/, '').replace(/\s*\(.*\)$/, '')
  if (c.health === 'unhealthy') return { name: c.name, tone: 'bad', dot: 'bad', health: 'Unhealthy', uptime, issue: true }
  if (c.health === 'healthy') return { name: c.name, tone: 'ok', dot: 'ok', health: 'Healthy', uptime, issue: false }
  if (c.health === 'starting') return { name: c.name, tone: 'dim', dot: 'running', health: 'Starting', uptime, issue: false }
  return { name: c.name, tone: 'dim', dot: 'ok', health: 'No check', uptime, issue: false }
}

/** Unhealthy or stopped containers of a compose project. */
export function composeIssues(s: Shell): ContainerHealth[] {
  return (s.containers ?? []).map(containerHealth).filter((c) => c.issue)
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function copy(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined)
}
