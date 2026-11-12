import { randomUUID } from 'node:crypto'
import * as pty from 'node-pty'

const SCROLLBACK_LIMIT = 2 * 1024 * 1024 // chars kept per PTY for reattach

export interface PtySession {
  id: string
  proc: pty.IPty
  scrollback: string
}

/** Owns every PTY Corral starts. Lives in corrald so terminals survive the UI quitting. */
export class PtyManager {
  private sessions = new Map<string, PtySession>()

  constructor(
    private onData: (ptyId: string, data: string) => void,
    private onExit: (ptyId: string, exitCode: number) => void
  ) {}

  spawn(file: string, args: string[], cwd: string, env: Record<string, string>): PtySession {
    const id = randomUUID()
    const proc = pty.spawn(file, args, {
      name: 'xterm-256color',
      cols: 120,
      rows: 32,
      cwd,
      env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
    })
    const session: PtySession = { id, proc, scrollback: '' }
    proc.onData((data) => {
      session.scrollback += data
      if (session.scrollback.length > SCROLLBACK_LIMIT) {
        session.scrollback = session.scrollback.slice(-SCROLLBACK_LIMIT)
      }
      this.onData(id, data)
    })
    proc.onExit(({ exitCode }) => {
      this.sessions.delete(id)
      this.onExit(id, exitCode)
    })
    this.sessions.set(id, session)
    return session
  }

  get(id: string): PtySession | undefined {
    return this.sessions.get(id)
  }

  write(id: string, data: string): void {
    this.sessions.get(id)?.proc.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    if (cols > 0 && rows > 0) this.sessions.get(id)?.proc.resize(cols, rows)
  }

  kill(id: string): void {
    this.sessions.get(id)?.proc.kill()
  }

  killAll(): void {
    for (const s of this.sessions.values()) s.proc.kill()
  }
}
