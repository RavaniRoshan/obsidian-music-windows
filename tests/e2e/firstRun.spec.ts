import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

test.describe('First run (self-reliant bootstrap)', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('seeds library, defaults and caches automatically without any manual setup', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-firstrun-'))
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // The app is usable without signing in (sign-in is optional)
      await expect(window.getByText('Not signed in')).toBeVisible()
      await expect(window.getByText('Sign in to YouTube Music')).toBeVisible()

      // Seeded data: Liked Songs playlist, Downloads folder, JioSaavn enabled, bootstrap version
      const seeded = (await window.evaluate(async () => {
        const playlists = await window.obsidian.invoke('playlists:list', undefined)
        const settings = await window.obsidian.invoke('settings:getAll', undefined)
        const storage = await window.obsidian.invoke('app:storageInfo', undefined)
        return {
          likedName: playlists.playlists.find((p: { isLikedSongs: boolean }) => p.isLikedSongs)?.name ?? null,
          downloadFolders: playlists.downloadFolders.map((f: { name: string }) => f.name),
          jiosaavnEnabled: settings.jiosaavn_enabled,
          bootstrapVersion: settings.bootstrap_version,
          audioQuality: settings.audio_quality_wifi,
          crossfadeEnabled: settings.crossfade_enabled,
          downloadWifiOnly: settings.download_wifi_only,
          userDataPath: storage.userDataPath,
          downloadsPath: storage.downloadsPath
        }
      })) as {
        likedName: string | null
        downloadFolders: string[]
        jiosaavnEnabled: boolean
        bootstrapVersion: number
        audioQuality: string
        crossfadeEnabled: boolean
        downloadWifiOnly: boolean
        userDataPath: string
        downloadsPath: string
      }
      console.log('SEEDED', JSON.stringify(seeded))
      expect(seeded.likedName).toBe('Liked Songs')
      expect(seeded.downloadFolders).toContain('Downloads')
      expect(seeded.jiosaavnEnabled).toBe(true)
      expect(seeded.bootstrapVersion).toBe(2)
      expect(seeded.audioQuality).toBe('LOSSLESS')
      expect(seeded.crossfadeEnabled).toBe(true)
      expect(seeded.downloadWifiOnly).toBe(true)
      expect(seeded.userDataPath).toBe(userData)

      // Directories were generated
      expect(fs.existsSync(path.join(userData, 'artwork'))).toBe(true)
      expect(fs.existsSync(path.join(userData, 'covers'))).toBe(true)
      expect(fs.existsSync(path.join(userData, 'tmp'))).toBe(true)
      expect(fs.existsSync(path.join(userData, 'obsidian.db'))).toBe(true)
      expect(fs.existsSync(path.join(userData, 'settings.json'))).toBe(true)

      // Home cache gets warmed automatically (YouTube Music shelves saved without opening Search)
      await expect
        .poll(
          async () =>
            (await window.evaluate(() => window.obsidian.invoke('db:stats', undefined))) as { homeShelves: number }
        )
        .toMatchObject({ homeShelves: expect.any(Number) })
      await expect
        .poll(
          async () => ((await window.evaluate(() => window.obsidian.invoke('db:stats', undefined))) as { homeShelves: number }).homeShelves,
          { timeout: 45_000 }
        )
        .toBeGreaterThan(0)

      // Sources page shows the four built-in sources and JioSaavn switched on
      await window.getByRole('navigation').getByRole('button', { name: 'Sources', exact: true }).click()
      await expect(window.getByText('YouTube Music', { exact: true }).first()).toBeVisible({ timeout: 10_000 })
      const jiosaavnCard = window.locator('div.card', { hasText: 'JioSaavn' }).first()
      await expect(jiosaavnCard.getByRole('switch').first()).toHaveAttribute('aria-checked', 'true')

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
