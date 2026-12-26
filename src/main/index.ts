import { app, crashReporter, session } from 'electron'
import { installObsidianFetch } from './network/ObsidianDns'
import { openDatabase, closeDatabase } from './db/connection'
import { registerIpc } from './ipc/register'
import { log } from './logging/logger'
import { getDbPath, getUserDataDir } from './paths'
import { registerArtworkProtocolHandler, registerArtworkScheme } from './protocols/artworkProtocol'
import { SettingsStore } from './settings/SettingsStore'
import { initYouTubeAccount } from './account/YouTubeAccountManager'
import { initSpotifyCanvasService } from './spotify/SpotifyCanvasService'
import { scheduleStartupWarmup, seedFirstRunData } from './bootstrap/firstRunBootstrap'
import { initMonochromeSessionManager } from './sources/monochrome/MonochromeSessionManager'
import { streamProxy } from './stream/StreamProxy'
import { createMainWindow, getMainWindow, markQuitting } from './windows/mainWindow'
import { registerMediaKeys, unregisterMediaKeys } from './windows/mediaKeys'
import { initAutoUpdater } from './updater/autoUpdater'
import { handleOpenRequestArgv, registerProtocolClient, setupJumpList } from './windows/deepLinks'
import { createTray, destroyTray } from './windows/tray'

app.setName('Obsidian Music')
if (process.platform === 'win32') app.setAppUserModelId('com.varun.obsidian.windows')
registerArtworkScheme()

if (process.env.OBSIDIAN_USER_DATA) {
  app.setPath('userData', process.env.OBSIDIAN_USER_DATA)
}

installObsidianFetch()

process.on('uncaughtException', (error) => log.error('Main', 'uncaughtException', error))
process.on('unhandledRejection', (reason) => log.warn('Main', 'unhandledRejection', reason))
try {
  crashReporter.start({ productName: 'Obsidian Music', uploadToServer: false, compress: false })
} catch {
  // crash reporter is best-effort
}

registerProtocolClient()

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    handleOpenRequestArgv(argv)
    const win = getMainWindow()
    if (win) {
      if (win.isMinimized()) win.restore()
      if (!win.isVisible()) win.show()
      win.focus()
    }
  })

  app
    .whenReady()
    .then(async () => {
      try {
        const userData = getUserDataDir()
        openDatabase(getDbPath())
        const settings = new SettingsStore(userData)
        try {
          app.setLoginItemSettings({ openAtLogin: settings.get('launch_at_login') === true })
        } catch {
          // login item settings are best-effort
        }
        initYouTubeAccount(userData)
        seedFirstRunData(settings)
        await streamProxy.start()
        registerArtworkProtocolHandler()
        initMonochromeSessionManager(settings)
        initSpotifyCanvasService(settings)
        registerIpc({ settings, getMainWindow })
        createMainWindow(settings)
        scheduleStartupWarmup(settings)
        createTray(() => {
          const existing = getMainWindow()
          if (existing && !existing.isDestroyed()) return existing
          return createMainWindow(settings)
        }, () => app.quit())
        registerMediaKeys()
        initAutoUpdater()
        setupJumpList()
        installPermissionHandlers()
        handleOpenRequestArgv(process.argv)
        log.info('App', `Obsidian Music ready (userData=${userData}, proxyPort=${streamProxy.getPort()})`)
      } catch (error) {
        log.error('App', 'Fatal startup error', error)
        app.quit()
      }
    })
    .catch((error) => {
      log.error('App', 'app.whenReady failed', error)
      app.quit()
    })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('render-process-gone', (_event, _webContents, details) => {
    log.error('App', `Renderer process gone: ${details.reason} (exitCode=${details.exitCode})`)
  })
  app.on('child-process-gone', (_event, details) => {
    log.error('App', `Child process gone: ${details.type} ${details.reason} (exitCode=${details.exitCode})`)
  })

  app.on('before-quit', () => {
    markQuitting()
    unregisterMediaKeys()
    destroyTray()
    closeDatabase()
    void streamProxy.stop()
  })
}

function installPermissionHandlers(): void {
  const allowed = new Set(['media', 'fullscreen', 'clipboard-sanitized-write'])
  try {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(allowed.has(permission))
    })
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => allowed.has(permission))
  } catch (error) {
    log.warn('App', `Could not install permission handlers: ${error instanceof Error ? error.message : String(error)}`)
  }
}
