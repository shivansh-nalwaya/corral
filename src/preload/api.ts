export interface CorralApi {
  request<T = unknown>(method: string, params?: unknown): Promise<T>
  /** Helper events: 'state', 'settings', 'pty.data', 'pty.exit'; plus app events 'palette:open', 'app:muted'. */
  on(event: string, cb: (data: unknown) => void): () => void
  pickFolder(): Promise<string | null>
  openIn(target: 'editor' | 'iterm', folder: string): Promise<void>
  openMain(): Promise<void>
  setDockHidden(hidden: boolean): Promise<void>
  quitAll(): Promise<void>
  /** keys (session id, else agent id) whose notifications are off */
  getMuted(): Promise<string[]>
  setMuted(key: string, muted: boolean): Promise<void>
  /** http(s) URLs only */
  openExternal(url: string): Promise<void>
}
