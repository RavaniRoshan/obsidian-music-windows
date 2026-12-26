import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')

function generateTone(dir: string, fileName: string, seconds: number, freq: number): void {
  const out = path.join(dir, fileName)
  const res = spawnSync(
    fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, '-c:a', 'libmp3lame', '-b:a', '128k',
      '-metadata', `title=${path.basename(fileName, '.mp3')}`, '-metadata', 'artist=Obsidian Test', out],
    { encoding: 'utf8' }
  )
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + res.stderr)
}

async function sendOpenRequest(electronApp: ElectronApplication, payload: unknown): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, request) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file://'))
    win?.webContents.send('event:openRequest', request)
  }, payload)
}

test.describe('Keyboard shortcuts and deep links', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('keyboard controls playback and obsidian:// links / opened files are handled', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-keys-'))
    generateTone(folder, 'Key One.mp3', 60, 440)
    generateTone(folder, 'Key Two.mp3', 60, 550)
    const extraDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-keys-extra-'))
    generateTone(extraDir, 'Extra Tone.mp3', 3, 660)

    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-keys-ud-'))
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window: Page = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.evaluate(async (folderPath) => {
        await window.obsidian.invoke('library:addFolder', { folderPath })
        await window.obsidian.invoke('library:scan', { force: true })
      }, folder)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Play the first track
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByTitle('Play Key One').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.2
        },
        undefined,
        { timeout: 20_000 }
      )
      // Move focus out of any input
      await window.getByRole('heading', { name: /Local tracks/ }).click()

      const state = () =>
        window.evaluate(() => {
          const s = window.__obsidianStores.player.getState()
          return { isPlaying: s.isPlaying, positionMs: s.positionMs, volume: s.volume, title: s.currentTrack?.title ?? null, fullOpen: s.fullPlayerOpen }
        })

      // Space toggles play/pause
      await window.keyboard.press('Space')
      await expect.poll(async () => (await state()).isPlaying).toBe(false)
      await window.keyboard.press('Space')
      await expect.poll(async () => (await state()).isPlaying).toBe(true)

      // ArrowRight / Shift+ArrowRight / ArrowLeft seek
      const beforeSeek = (await state()).positionMs
      await window.keyboard.press('ArrowRight')
      const afterRight = (await state()).positionMs
      expect(afterRight).toBeGreaterThan(beforeSeek + 3500)
      expect(afterRight).toBeLessThan(beforeSeek + 7000)
      await window.keyboard.press('Shift+ArrowRight')
      const afterShift = (await state()).positionMs
      expect(afterShift).toBeGreaterThan(afterRight + 28_000)
      expect(afterShift).toBeLessThan(afterRight + 32_000)
      await window.keyboard.press('ArrowLeft')
      const afterLeft = (await state()).positionMs
      expect(afterLeft).toBeLessThan(afterShift - 3500)

      // Volume Up/Down
      await window.evaluate(() => window.__obsidianStores.player.getState().setVolume(0.5))
      await window.keyboard.press('ArrowUp')
      await expect.poll(async () => Math.round((await state()).volume * 100) / 100).toBe(0.55)
      await window.keyboard.press('ArrowDown')
      await expect.poll(async () => Math.round((await state()).volume * 100) / 100).toBe(0.5)

      // N next, P previous (position < 3s → goes back to the previous track)
      await window.keyboard.press('n')
      await expect.poll(async () => (await state()).title, { timeout: 10_000 }).toBe('Key Two')
      await window.keyboard.press('p')
      await expect.poll(async () => (await state()).title, { timeout: 10_000 }).toBe('Key One')

      // L like
      await expect.poll(async () => await window.evaluate(() => window.__obsidianStores.library.getState().likedIds.has(window.__obsidianStores.player.getState().currentTrack?.videoId ?? ''))).toBe(false)
      await window.keyboard.press('l')
      await expect.poll(async () => await window.evaluate(() => window.__obsidianStores.library.getState().likedIds.size)).toBeGreaterThan(0)

      // F toggles the full player
      await window.keyboard.press('f')
      await expect.poll(async () => (await state()).fullOpen).toBe(true)
      await expect(window.getByText('Now Playing')).toBeVisible()
      await window.keyboard.press('f')
      await expect.poll(async () => (await state()).fullOpen).toBe(false)
      await expect(window.getByText('Now Playing')).not.toBeVisible()

      // Deep link: action library
      await window.getByRole('navigation').getByRole('button', { name: 'Home', exact: true }).click()
      await sendOpenRequest(electronApp, { type: 'action', action: 'library' })
      await expect(window.getByRole('heading', { name: /Local tracks/ })).toBeVisible({ timeout: 10_000 })

      // Deep link: action discover
      await sendOpenRequest(electronApp, { type: 'action', action: 'discover' })
      await expect(window.getByRole('heading', { name: 'Discover', exact: true })).toBeVisible({ timeout: 10_000 })

      // Deep link: obsidian://search?q=...
      await sendOpenRequest(electronApp, { type: 'url', url: 'obsidian://search?q=Hanumankind' })
      const searchInput = window.getByPlaceholder('Search songs, artists, albums, playlists…')
      await expect(searchInput).toHaveValue('Hanumankind', { timeout: 10_000 })
      await expect(window.getByText('Top match')).toBeVisible({ timeout: 45_000 })

      // Deep link: obsidian://play?v=... (single track queue)
      await sendOpenRequest(electronApp, { type: 'url', url: 'obsidian://play?v=JCf7lKL1UQ4&title=Big%20Dawgs&artist=Hanumankind' })
      await expect
        .poll(async () => await window.evaluate(() => ({ id: window.__obsidianStores.player.getState().currentTrack?.videoId, type: window.__obsidianStores.player.getState().sourceType })), { timeout: 10_000 })
        .toEqual({ id: 'JCf7lKL1UQ4', type: 'SINGLE_TRACK' })
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.2
        },
        undefined,
        { timeout: 45_000 }
      )

      // Deep link: open an audio file → imported into the library
      const extraFile = path.join(extraDir, 'Extra Tone.mp3')
      await sendOpenRequest(electronApp, { type: 'file', path: extraFile })
      await expect
        .poll(async () => ((await window.evaluate(() => window.obsidian.invoke('library:listTracks', undefined))) as { title: string }[]).map((t) => t.title), { timeout: 20_000 })
        .toContain('Extra Tone')

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
