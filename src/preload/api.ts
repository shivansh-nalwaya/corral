export interface CorralApi {
  request<T = unknown>(method: string, params?: unknown): Promise<T>
  /** Helper events: 'state', 'settings', 'pty.data', 'pty.exit', 'shell.log', 'shell.crashed'; plus 'palette:open'. */
  on(event: string, cb: (data: unknown) => void): () => void
  pickFolder(): Promise<string | null>
  openIn(target: 'editor' | 'iterm', folder: string): Promise<void>
  openMain(): Promise<void>
  setDockHidden(hidden: boolean): Promise<void>
  quitAll(): Promise<void>
  /** http(s) URLs only */
  openExternal(url: string): Promise<void>
}
