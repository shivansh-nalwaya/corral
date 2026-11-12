import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { CorralApi } from './api'

// Narrow API exposed to the renderer (window.corral). No Node, no socket, no credentials.
const api: CorralApi = {
  request: (method, params) => ipcRenderer.invoke('helper:request', method, params),
  on: (event, cb) => {
    const channel = event === 'palette:open' ? event : `helper:${event}`
    const listener = (_e: IpcRendererEvent, data: unknown) => cb(data)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
  pickFolder: () => ipcRenderer.invoke('app:pickFolder'),
  openIn: (target, folder) => ipcRenderer.invoke('app:openIn', target, folder),
  openMain: () => ipcRenderer.invoke('app:openMain'),
  setDockHidden: (hidden) => ipcRenderer.invoke('app:setDockHidden', hidden),
  quitAll: () => ipcRenderer.invoke('app:quitAll'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url)
}

contextBridge.exposeInMainWorld('corral', api)
