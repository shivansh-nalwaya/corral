import { homedir } from 'node:os'
import { join } from 'node:path'

// Wire protocol between corrald (helper) and its clients (Electron main, corral-hook.sh).
// Newline-delimited JSON over a Unix domain socket.
//   client -> helper: { id?, method, params }   (no id = fire-and-forget, used by hooks)
//   helper -> client: { id, result } | { id, error } | { event, data }

export const SUPPORT_DIR = join(homedir(), 'Library', 'Application Support', 'Corral')
export const SOCKET_PATH = join(SUPPORT_DIR, 'corrald.sock')
export const STORE_PATH = join(SUPPORT_DIR, 'store.json')
export const HELPER_LOG = join(SUPPORT_DIR, 'corrald.log')

export interface RequestMsg {
  id?: number
  method: string
  params?: unknown
}
export interface ResponseMsg {
  id: number
  result?: unknown
  error?: string
}
export interface EventMsg {
  event: string
  data: unknown
}

/** Splits a byte stream into JSON lines. Malformed lines are dropped. */
export function lineParser(onMessage: (msg: unknown) => void): (chunk: Buffer | string) => void {
  let buf = ''
  return (chunk) => {
    buf += chunk.toString()
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      if (!line.trim()) continue
      try {
        onMessage(JSON.parse(line))
      } catch {
        // ignore malformed line
      }
    }
  }
}
