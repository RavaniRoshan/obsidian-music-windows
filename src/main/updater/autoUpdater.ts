/**
 * Auto-update via electron-updater + GitHub Releases (electron-builder `publish` config).
 * Disabled in development builds; checkForUpdates() then reports a development build.
 */
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { EVENTS } from '../../shared/ipc'
import type { UpdateStatus } from '../../shared/updater'
import { broadcast } from '../events'
import { log } from '../logging/logger'
import { markQuitting } from '../windows/mainWindow'

const TAG = 'Updater'
const STARTUP_CHECK_DELAY_MS = 6000

let status: UpdateStatus = { state: 'idle' }
let initialized = false

export function getUpdateStatus(): UpdateStatus {
  return status
}

function setStatus(next: UpdateStatus): void {
  status = next
  broadcast(EVENTS.updateStatus, next)
}

export function initAutoUpdater(): void {
  if (initialized) return
  initialized = true
  if (!app.isPackaged) {
    log.info(TAG, 'Auto-update is disabled in development builds')
    return
  }
  try {
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.allowPrerelease = false
    autoUpdater.logger = {
      info: (m?: unknown) => log.info(TAG, String(m)),
      warn: (m?: unknown) => log.warn(TAG, String(m)),
      error: (m?: unknown) => log.error(TAG, String(m)),
      debug: (m?: unknown) => log.debug(TAG, String(m))
    } as never

    autoUpdater.on('checking-for-update', () => setStatus({ state: 'checking' }))
    autoUpdater.on('update-available', (info) => setStatus({ state: 'available', version: info.version }))
    autoUpdater.on('update-not-available', (info) => setStatus({ state: 'not-available', version: info.version }))
    autoUpdater.on('download-progress', (progress) =>
      setStatus({ state: 'downloading', version: status.version, percent: Math.round(progress.percent) })
    )
    autoUpdater.on('update-downloaded', (info) => setStatus({ state: 'downloaded', version: info.version }))
    autoUpdater.on('error', (error) => setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) }))

    setTimeout(() => {
      void checkForUpdates()
    }, STARTUP_CHECK_DELAY_MS)
  } catch (error) {
    log.warn(TAG, `Could not initialize auto-updater: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    setStatus({ state: 'not-available', message: 'Development build' })
    return status
  }
  try {
    setStatus({ state: 'checking' })
    await autoUpdater.checkForUpdates()
  } catch (error) {
    setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) })
  }
  return status
}

export function installUpdate(): boolean {
  if (!app.isPackaged) return false
  if (status.state !== 'downloaded') return false
  markQuitting()
  autoUpdater.quitAndInstall(false, true)
  return true
}
