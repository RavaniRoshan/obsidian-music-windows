import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import path from 'node:path'
import { EVENTS } from '../../shared/ipc'
import { broadcast } from '../events'
import { log } from '../logging/logger'

const TAG = 'Tray'

let tray: Tray | null = null
let nowPlaying: { title: string; artist: string; isPlaying: boolean } | null = null

function trayIconPath(): string {
  return path.join(__dirname, '../../resources/tray.png')
}

export function getTray(): Tray | null {
  return tray
}

export function showMainWindow(getWindow: () => BrowserWindow | null): void {
  const win = getWindow()
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

function sendCommand(command: string): void {
  broadcast(EVENTS.trayCommand, { command })
}

export function refreshTrayMenu(getWindow: () => BrowserWindow | null, onQuit: () => void): void {
  if (!tray) return
  const label = nowPlaying
    ? `${nowPlaying.isPlaying ? 'Pause' : 'Play'} · ${nowPlaying.title.length > 38 ? nowPlaying.title.slice(0, 38) + '…' : nowPlaying.title}`
    : 'Play / Pause'
  const menu = Menu.buildFromTemplate([
    { label: 'Show Obsidian Music', click: () => showMainWindow(getWindow) },
    { type: 'separator' },
    { label, click: () => sendCommand('playPause') },
    { label: 'Next track', click: () => sendCommand('next') },
    { label: 'Previous track', click: () => sendCommand('previous') },
    { type: 'separator' },
    { label: 'Quit Obsidian Music', click: () => onQuit() }
  ])
  tray.setContextMenu(menu)
}

export function updateTrayNowPlaying(info: { title?: string | null; artist?: string | null; isPlaying?: boolean } | null): void {
  if (!info || !info.title) {
    nowPlaying = null
    if (tray) tray.setToolTip('Obsidian Music')
    return
  }
  nowPlaying = { title: info.title, artist: info.artist ?? '', isPlaying: info.isPlaying === true }
  if (tray) {
    const state = nowPlaying.isPlaying ? 'Playing' : 'Paused'
    const artistPart = nowPlaying.artist ? ` — ${nowPlaying.artist}` : ''
    tray.setToolTip(`${nowPlaying.title}${artistPart}\n${state} · Obsidian Music`)
  }
}

export function getTrayNowPlaying(): { title: string; artist: string; isPlaying: boolean } | null {
  return nowPlaying
}

export function createTray(getWindow: () => BrowserWindow | null, onQuit: () => void): Tray | null {
  if (tray) return tray
  try {
    const image = nativeImage.createFromPath(trayIconPath())
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image)
    tray.setToolTip('Obsidian Music')
    refreshTrayMenu(getWindow, onQuit)
    tray.on('click', () => showMainWindow(getWindow))
    tray.on('double-click', () => showMainWindow(getWindow))
    log.info(TAG, 'System tray created')
    return tray
  } catch (error) {
    log.warn(TAG, `Could not create system tray: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

export function destroyTray(): void {
  if (tray) {
    try {
      tray.destroy()
    } catch {
      // ignore
    }
    tray = null
  }
}
