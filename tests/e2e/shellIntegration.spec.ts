import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures', 'audio')

test.describe('Windows shell integration', () => {
  test('updates window title, handles tray/media-key commands, creates the tray and checks updates', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-shell-'))
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.evaluate(async (folder) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: folder })
        await window.obsidian.invoke('library:scan', { force: true })
      }, fixtures)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // First-run welcome card is visible and can be dismissed
      await expect(window.getByText('Welcome to Obsidian Music for Windows')).toBeVisible()
      await window.getByRole('button', { name: 'Dismiss' }).click()
      await expect(window.getByText('Welcome to Obsidian Music for Windows')).not.toBeVisible()
      expect(await window.evaluate(() => window.__obsidianStores.app.getState().settings?.onboarding_complete)).toBe(true)

      // Play a local track
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByTitle('Play Test Tone One').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.1
        },
        undefined,
        { timeout: 20_000 }
      )

      // Main process window title reflects the current track
      await expect
        .poll(
          async () =>
            await electronApp.evaluate(({ BrowserWindow }) => {
              const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Obsidian Music'))
              return win?.getTitle() ?? ''
            }),
          { timeout: 5000 }
        )
        .toBe('Test Tone One — Obsidian Test · Obsidian Music')

      // Tray command 'playPause' pauses the player (same channel used by media keys / taskbar buttons)
      await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Obsidian Music'))
        win?.webContents.send('event:trayCommand', { command: 'playPause' })
      })
      await window.waitForFunction(() => window.__obsidianStores.player.getState().isPlaying === false, undefined, { timeout: 5000 })

      // Another 'playPause' resumes
      await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Obsidian Music'))
        win?.webContents.send('event:trayCommand', { command: 'playPause' })
      })
      await window.waitForFunction(() => window.__obsidianStores.player.getState().isPlaying === true, undefined, { timeout: 5000 })

      // 'next' moves to the next track in the queue
      await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Obsidian Music'))
        win?.webContents.send('event:trayCommand', { command: 'next' })
      })
      await window.waitForFunction(() => window.__obsidianStores.player.getState().currentTrack?.title === 'Test Tone Two', undefined, { timeout: 10_000 })

      // Tray + media keys were created (assert via main-process log)
      const logText = fs.readFileSync(path.join(userData, 'logs', 'obsidian.log'), 'utf8')
      expect(logText).toContain('System tray created')

      // Check for Windows release notes without calling GitHub from the test.
      await electronApp.evaluate(() => {
        const fetchOnline = globalThis.fetch
        globalThis.fetch = (input, init) => {
          if (String(input) === 'https://api.github.com/repos/RavaniRoshan/obsidian-music-windows/releases/latest') {
            return Promise.resolve(Response.json({
              tag_name: 'v99.0.0',
              name: 'Obsidian Music for Windows v99.0.0',
              html_url: 'https://github.com/RavaniRoshan/obsidian-music-windows/releases/tag/v99.0.0'
            }))
          }
          return fetchOnline(input, init)
        }
      })
      const update = (await window.evaluate(() => window.obsidian.invoke('app:checkUpdate', undefined))) as { tagName: string; htmlUrl: string }
      expect(update.tagName).toBe('v99.0.0')
      expect(update.htmlUrl).toContain('github.com/RavaniRoshan/obsidian-music-windows')

      // Close-to-tray: closing the window hides it instead of quitting
      const hiddenAfterClose = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Obsidian Music'))
        if (!win) return 'no-window'
        win.close()
        return win.isDestroyed() ? 'destroyed' : win.isVisible() ? 'visible' : 'hidden'
      })
      expect(hiddenAfterClose).toBe('hidden')
    } finally {
      await electronApp.close()
    }
  })
})
