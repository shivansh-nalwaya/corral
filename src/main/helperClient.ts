import { spawn } from 'node:child_process'
import { mkdirSync, openSync, statSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { HELPER_LOG, type EventMsg, type ResponseMsg, SOCKET_PATH, SUPPORT_DIR, lineParser } from '../shared/protocol'

/** Connection from the Electron main process to corrald. Reconnects if the helper restarts. */
export class HelperClient {
  private sock: net.Socket | null = null
  private nextId = 1
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private listeners = new Set<(event: string, data: unknown) => void>()
  private restarting = false

  constructor(private helperScript: string, private resourcesDir: string) {}

  onEvent(fn: (event: string, data: unknown) => void): void {
    this.listeners.add(fn)
  }

  /**
   * corrald outlives the UI, so after a rebuild an old helper may still be running.
   * Restart it when its build differs — but only if it owns no agents/servers.
   * Returns true if a stale helper is still running (it owns work).
   */
  async ensureCurrent(): Promise<boolean> {
    let expected = 0
    try {
      expected = statSync(this.helperScript).mtimeMs
    } catch {
      return false
    }
    const info = await this.request<{ buildMtime: number; ownsWork: boolean }>('helper.info').catch(() => null)
    if (!info || info.buildMtime === expected) return false
    if (info.ownsWork) return true
    this.restarting = true
    await this.request('helper.shutdown').catch(() => undefined)
    await new Promise((r) => setTimeout(r, 600))
    this.restarting = false
    await this.connect()
    return false
  }

  async connect(): Promise<void> {
    if (await this.tryConnect()) return
    this.spawnHelper()
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100))
      if (await this.tryConnect()) return
    }
    throw new Error(`corrald did not start; see ${HELPER_LOG}`)
  }

  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (!this.sock) return Promise.reject(new Error('not connected to corrald'))
    const id = this.nextId++
    this.sock.write(JSON.stringify({ id, method, params }) + '\n')
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    })
  }

  /** Detached so it survives the UI quitting. Runs the Electron binary as plain Node. */
  private spawnHelper(): void {
    mkdirSync(SUPPORT_DIR, { recursive: true })
    const out = openSync(HELPER_LOG, 'a')
    const child = spawn(process.execPath, [this.helperScript], {
      detached: true,
      stdio: ['ignore', out, out],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CORRAL_RESOURCES: this.resourcesDir },
      cwd: SUPPORT_DIR
    })
    child.unref()
  }

  private tryConnect(): Promise<boolean> {
    return new Promise((resolve) => {
      const sock = net.connect(SOCKET_PATH)
      sock.once('connect', () => {
        this.sock = sock
        sock.on(
          'data',
          lineParser((m) => {
            const msg = m as ResponseMsg & EventMsg
            if (msg.event) {
              for (const l of this.listeners) l(msg.event, msg.data)
            } else if (typeof msg.id === 'number') {
              const p = this.pending.get(msg.id)
              this.pending.delete(msg.id)
              if (msg.error) p?.reject(new Error(msg.error))
              else p?.resolve(msg.result)
            }
          })
        )
        sock.on('close', () => {
          this.sock = null
          for (const p of this.pending.values()) p.reject(new Error('corrald disconnected'))
          this.pending.clear()
          if (!this.restarting) setTimeout(() => void this.connect().catch(() => undefined), 1000)
        })
        resolve(true)
      })
      sock.once('error', () => resolve(false))
    })
  }
}

export function helperPaths(appPath: string, isPackaged: boolean): { script: string; resources: string } {
  const resources = isPackaged ? join(process.resourcesPath, 'app.asar.unpacked', 'resources') : join(appPath, 'resources')
  return { script: join(__dirname, 'helper.js'), resources }
}
