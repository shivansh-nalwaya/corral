import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Notification, Tray, app, dialog, globalShortcut, ipcMain, nativeImage, screen, shell } from 'electron'
import type { CorralState } from '../shared/types'
import { HelperClient, helperPaths } from './helperClient'

const isDev = !!process.env.ELECTRON_RENDERER_URL
// Menu items ("Quit Corral", "Hide Corral") use app.name; in dev it would be the package name.
app.setName('Corral')
const paths = helperPaths(app.getAppPath(), app.isPackaged)
const helper = new HelperClient(paths.script, paths.resources)

let mainWindow: BrowserWindow | null = null
let menuWindow: BrowserWindow | null = null
let tray: Tray | null = null
let lastState: CorralState | null = null

// Sessions with notifications turned off, keyed by session id (else agent id). Kept here, next
// to the notifications, so it works with whatever helper build is running.
const MUTED_PATH = join(app.getPath('userData'), 'muted.json')
let muted = new Set<string>()
try {
  muted = new Set(JSON.parse(readFileSync(MUTED_PATH, 'utf8')) as string[])
} catch {
  /* none yet */
}
const isMuted = (a: { id: string; sessionId?: string }) => muted.has(a.sessionId ?? '') || muted.has(a.id)
function saveMuted(): void {
  try {
    writeFileSync(MUTED_PATH, JSON.stringify([...muted]))
  } catch {
    /* best effort */
  }
  broadcastToWindows('app:muted', [...muted])
}
/** /clear and /resume give the same agent a new session id: keep it muted. */
function carryMuted(prev: CorralState | null, next: CorralState): void {
  if (!prev) return
  const before = new Map(prev.agents.map((a) => [a.id, a]))
  let changed = false
  for (const a of next.agents) {
    const old = before.get(a.id)
    if (old?.sessionId && a.sessionId && old.sessionId !== a.sessionId && muted.has(old.sessionId) && !muted.has(a.sessionId)) {
      muted.add(a.sessionId)
      changed = true
    }
  }
  if (changed) saveMuted()
}

const webPreferences = {
  preload: join(__dirname, '../preload/index.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true
}

function loadRenderer(win: BrowserWindow, view: 'main' | 'menubar'): void {
  // Links never open inside Corral: web URLs go to the default browser, the rest are dropped.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url === win.webContents.getURL()) return
    e.preventDefault()
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  })
  if (isDev) void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${view}`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: view })
}

function createMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show()
    mainWindow.focus()
    return
  }
  // Open filling the work area (screen minus menu bar and Dock) of the display under the cursor.
  // Not macOS full-screen mode: the window stays a normal, resizable window.
  const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  mainWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    minWidth: 900,
    minHeight: 560,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: '#0C0D10',
    show: false,
    webPreferences
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  // Closing the window keeps agents and servers running (they live in corrald).
  mainWindow.on('closed', () => (mainWindow = null))
  loadRenderer(mainWindow, 'main')
}

const MENU_WIDTH = 360
let menuHeight = 320 // replaced by the content's height as soon as the dropdown has rendered

/** Created at startup and kept hidden: it also draws the menu bar image. */
function ensureMenuWindow(): BrowserWindow {
  if (menuWindow && !menuWindow.isDestroyed()) return menuWindow
  menuWindow = new BrowserWindow({
    width: MENU_WIDTH,
    height: menuHeight,
    frame: false,
    resizable: false,
    movable: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#111317',
    roundedCorners: true,
    webPreferences: { ...webPreferences, backgroundThrottling: false }
  })
  menuWindow.on('blur', () => menuWindow?.hide())
  loadRenderer(menuWindow, 'menubar')
  return menuWindow
}

/** Under the tray icon, as tall as its content; past the bottom of the screen it scrolls. */
function placeMenuWindow(win: BrowserWindow): void {
  if (!tray) return
  const b = tray.getBounds()
  const { workArea } = screen.getDisplayNearestPoint({ x: b.x, y: b.y })
  const x = Math.min(Math.round(b.x + b.width / 2 - MENU_WIDTH / 2), workArea.x + workArea.width - MENU_WIDTH - 8)
  const y = Math.round(b.y + b.height + 4)
  const height = Math.min(menuHeight, workArea.y + workArea.height - y - 8)
  win.setBounds({ x, y, width: MENU_WIDTH, height })
}

function toggleMenuWindow(): void {
  if (!tray) return
  if (menuWindow?.isVisible()) {
    menuWindow.hide()
    return
  }
  const win = ensureMenuWindow()
  placeMenuWindow(win)
  win.show()
  win.focus()
  void helper.request('usage.refresh').catch(() => undefined)
}

/** Tooltip only: the counts are in the image that the dropdown's renderer draws. */
function updateTray(state: CorralState): void {
  if (!tray) return
  const running = state.agents.filter((a) => a.status === 'running').length
  const waiting = state.agents.filter((a) => a.status === 'waiting').length
  tray.setToolTip(`Corral: ${running} running, ${waiting} waiting for input, ${state.agents.length} total`)
}

/** Notifications for state transitions (requirements §12). */
function notifyTransitions(prev: CorralState | null, next: CorralState): void {
  if (!prev) return
  const before = new Map(prev.agents.map((a) => [a.id, a.status]))
  for (const a of next.agents) {
    const was = before.get(a.id)
    if (!was || was === a.status || isMuted(a)) continue
    if (a.status === 'waiting') new Notification({ title: `${a.name} needs input`, body: a.cwd }).show()
    else if (was === 'running' && a.status === 'idle') new Notification({ title: `${a.name} finished`, body: a.cwd }).show()
  }
  // TODO: usage 80%/95% alerts once usage polling is periodic.
}

function broadcastToWindows(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload)
}

// Renderer -> helper bridge. The renderer never sees the socket or any credentials.
const ALLOWED_METHODS = new Set([
  'state.get',
  'settings.get',
  'settings.set',
  'agent.spawn',
  'agent.takeOver',
  'agent.rename',
  'agent.archive',
  'agent.appearance',
  'pty.attach',
  'pty.write',
  'pty.resize',
  'pty.kill',
  'process.killTree',
  'workspace.add',
  'workspace.update',
  'workspace.remove',
  'usage.refresh',
  'hooks.status',
  'hooks.install',
  'hooks.uninstall'
])

ipcMain.handle('helper:request', (_e, method: string, params: unknown) => {
  if (!ALLOWED_METHODS.has(method)) throw new Error(`method not allowed: ${method}`)
  return helper.request(method, params)
})

ipcMain.handle('app:pickFolder', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
  return r.canceled ? null : r.filePaths[0]
})

ipcMain.handle('app:openIn', async (_e, target: 'editor' | 'iterm', folder: string) => {
  const settings = await helper.request<{ editor: string }>('settings.get')
  const appName = target === 'iterm' ? 'iTerm' : settings.editor
  const { execFile } = await import('node:child_process')
  execFile('/usr/bin/open', ['-a', appName, folder])
})

ipcMain.handle('app:openMain', () => {
  menuWindow?.hide()
  createMainWindow()
})

ipcMain.on('app:menuHeight', (e, height: number) => {
  if (!menuWindow || e.sender !== menuWindow.webContents || !(height > 0)) return
  menuHeight = Math.ceil(height)
  if (menuWindow.isVisible()) placeMenuWindow(menuWindow)
})

ipcMain.on('app:trayImage', (e, images: { x1: string; x2: string }) => {
  if (!tray || e.sender !== menuWindow?.webContents) return
  const image = nativeImage.createEmpty()
  image.addRepresentation({ scaleFactor: 1, dataURL: images.x1 })
  image.addRepresentation({ scaleFactor: 2, dataURL: images.x2 })
  image.setTemplateImage(true)
  tray.setImage(image)
  tray.setTitle('')
})

ipcMain.handle('app:setDockHidden', (_e, hidden: boolean) => {
  if (hidden) app.dock?.hide()
  else void app.dock?.show()
})

ipcMain.handle('app:quitAll', async () => {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    message: 'Quit Corral and stop all agents?',
    detail: 'Every agent session started by Corral will be terminated.',
    buttons: ['Stop everything', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })
  if (response === 0) {
    await helper.request('helper.shutdown').catch(() => undefined)
    app.quit()
  }
})

ipcMain.handle('app:getMuted', () => [...muted])
ipcMain.handle('app:setMuted', (_e, key: string, on: boolean) => {
  if (on) muted.add(key)
  else muted.delete(key)
  saveMuted()
})

ipcMain.handle('app:openExternal', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
})

app.whenReady().then(async () => {
  helper.onEvent((event, data) => {
    if (event === 'state') {
      const state = data as CorralState
      carryMuted(lastState, state)
      notifyTransitions(lastState, state)
      lastState = state
      updateTray(state)
    }
    broadcastToWindows(`helper:${event}`, data)
  })

  tray = new Tray(nativeImage.createEmpty())
  tray.setTitle('◆')
  tray.on('click', toggleMenuWindow)

  try {
    await helper.connect()
    if (await helper.ensureCurrent()) {
      void dialog.showMessageBox({
        type: 'info',
        message: 'Corral helper is out of date',
        detail: 'It is running agents or servers, so it was not restarted. Use Settings → Quit and stop all to pick up the new version.'
      })
    }
    const settings = await helper.request<{ hideDock: boolean; paletteShortcut: string }>('settings.get')
    if (settings.hideDock) app.dock?.hide()
    globalShortcut.register(settings.paletteShortcut || 'Alt+Space', () => {
      createMainWindow()
      mainWindow?.webContents.send('palette:open')
    })
    const state = await helper.request<CorralState>('state.get')
    lastState = state
    updateTray(state)
    ensureMenuWindow()
  } catch (e) {
    dialog.showErrorBox('Corral', (e as Error).message)
  }

  createMainWindow()
  app.on('activate', createMainWindow)
})

// Keep running in the menu bar when all windows close.
app.on('window-all-closed', () => undefined)
app.on('will-quit', () => globalShortcut.unregisterAll())
