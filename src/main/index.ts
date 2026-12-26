import { app } from 'electron'
import { openDatabase, closeDatabase } from './db/connection'
import { registerIpc } from './ipc/register'
import { log } from './logging/logger'
import { getDbPath, getUserDataDir } from './paths'
import { registerArtworkProtocolHandler, registerArtworkScheme } from './protocols/artworkProtocol'
import { SettingsStore } from './settings/SettingsStore'
import { initYouTubeAccount } from './account/YouTubeAccountManager'
import { initMonochromeSessionManager } from './sources/monochrome/MonochromeSessionManager'
import { streamProxy } from './stream/StreamProxy'
import { createMainWindow, getMainWindow, markQuitting } from './windows/mainWindow'
import { registerMediaKeys, unregisterMediaKeys } from './windows/mediaKeys'
import { createTray, destroyTray } from './windows/tray'

app.setName('Obsidian Music')
if (process.platform === 'win32') app.setAppUserModelId('com.varun.obsidian.windows')
registerArtworkScheme()

if (process.env.OBSIDIAN_USER_DATA) {
  app.setPath('userData', process.env.OBSIDIAN_USER_DATA)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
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
        initYouTubeAccount(userData)
        await streamProxy.start()
        registerArtworkProtocolHandler()
        initMonochromeSessionManager(settings)
        registerIpc({ settings, getMainWindow })
        createMainWindow(settings)
        createTray(() => {
          const existing = getMainWindow()
          if (existing && !existing.isDestroyed()) return existing
          return createMainWindow(settings)
        }, () => app.quit())
        registerMediaKeys()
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

  app.on('before-quit', () => {
    markQuitting()
    unregisterMediaKeys()
    destroyTray()
    closeDatabase()
    void streamProxy.stop()
  })
}
