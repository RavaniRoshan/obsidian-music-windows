import { BrowserWindow, nativeImage, screen, shell } from 'electron'
import path from 'node:path'
import { EVENTS } from '../../shared/ipc'
import { broadcast } from '../events'
import { log } from '../logging/logger'
import type { SettingsStore } from '../settings/SettingsStore'

const TAG = 'MainWindow'

let mainWindow: BrowserWindow | null = null
let boundsTimer: NodeJS.Timeout | null = null
let quitting = false

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

/** Called before the app actually quits so the close-to-tray handler lets the window close. */
export function markQuitting(): void {
  quitting = true
}

export function resourcePath(name: string): string {
  return path.join(__dirname, '../../resources', name)
}

function installThumbarButtons(win: BrowserWindow): void {
  try {
    const icon = (name: string): Electron.NativeImage => nativeImage.createFromPath(resourcePath(name))
    win.setThumbarButtons([
      { tooltip: 'Previous', icon: icon('thumbar-prev.png'), click: () => broadcast(EVENTS.trayCommand, { command: 'previous' }) },
      { tooltip: 'Play / Pause', icon: icon('thumbar-play.png'), click: () => broadcast(EVENTS.trayCommand, { command: 'playPause' }) },
      { tooltip: 'Next', icon: icon('thumbar-next.png'), click: () => broadcast(EVENTS.trayCommand, { command: 'next' }) }
    ])
  } catch (error) {
    log.warn(TAG, `Could not set taskbar thumbnail buttons: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function createMainWindow(settings: SettingsStore): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  const saved = settings.get('window_bounds')
  const workArea = screen.getPrimaryDisplay().workAreaSize
  let x: number | undefined
  let y: number | undefined
  let width = 1280
  let height = 820
  if (saved) {
    width = Math.min(Math.max(saved.width ?? 1280, 1024), workArea.width)
    height = Math.min(Math.max(saved.height ?? 820, 680), workArea.height)
    if (typeof saved.x === 'number' && typeof saved.y === 'number' && saved.x >= 0 && saved.y >= 0 && saved.x < workArea.width && saved.y < workArea.height) {
      x = saved.x
      y = saved.y
    }
  }

  mainWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    title: 'Obsidian Music',
    icon: resourcePath('icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    const win = mainWindow
    if (!win) return
    win.show()
    if (saved?.maximized) win.maximize()
    installThumbarButtons(win)
  })

  mainWindow.on('close', (event) => {
    if (!quitting && settings.get('close_to_tray') === true) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file://')) return
    event.preventDefault()
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
  })

  const persistBounds = (): void => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return
      const isMax = mainWindow.isMaximized()
      const b = mainWindow.getNormalBounds()
      settings.set('window_bounds', { x: b.x, y: b.y, width: b.width, height: b.height, maximized: isMax })
    }, 300)
  }
  mainWindow.on('resize', persistBounds)
  mainWindow.on('move', persistBounds)
  mainWindow.on('maximize', persistBounds)
  mainWindow.on('unmaximize', persistBounds)

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void mainWindow.loadURL(devUrl).catch((error) => log.error(TAG, `Failed to load dev URL: ${error.message}`))
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html')).catch((error) => log.error(TAG, `Failed to load renderer: ${error.message}`))
  }
  return mainWindow
}
