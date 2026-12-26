import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures', 'audio')

interface StorageInfo {
  userDataPath: string
  downloadsPath: string
  databaseBytes: number
  artworkBytes: number
  coversBytes: number
  logsBytes: number
  cacheBytes: number
  downloadsBytes: number
  totalUserDataBytes: number
  counts: { playlists: number; playlistTracks: number; downloads: number; history: number; searchHistory: number; localTracks: number; homeShelves: number; lyricsCache: number }
}

test.describe('Data & storage management', () => {
  test('shows storage info, clears cache, shows the remove-all modal, and removes all data', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-storage-'))
    const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-storage-dl-'))
    let electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    let window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.evaluate(async (folder) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: folder })
        await window.obsidian.invoke('library:scan', { force: true })
        await window.obsidian.invoke('settings:set', { key: 'download_directory', value: '' }).catch(() => undefined)
      }, fixtures)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Set a temp download directory so the removal test doesn't touch the real Music folder
      await window.evaluate(async (dir) => {
        await window.obsidian.invoke('settings:set', { key: 'download_directory', value: dir })
      }, downloadDir)
      fs.writeFileSync(path.join(downloadDir, 'Downloaded Song.flac'), Buffer.from('fLaC-test-bytes'))
      fs.writeFileSync(
        path.join(userData, 'youtube-session.json'),
        JSON.stringify({ cookie: 'SAPISID=abc', name: 'Test', needsRelogin: false }),
        'utf8'
      )

      // 1) Storage info via IPC
      const info = (await window.evaluate(() => window.obsidian.invoke('app:storageInfo', undefined))) as StorageInfo
      console.log('STORAGE INFO', JSON.stringify({ ...info, counts: info.counts }))
      expect(info.userDataPath).toBe(userData)
      expect(info.downloadsPath).toBe(downloadDir)
      expect(info.counts.localTracks).toBe(5)
      expect(info.counts.playlists).toBeGreaterThanOrEqual(2)
      expect(info.totalUserDataBytes).toBeGreaterThan(0)
      expect(info.databaseBytes).toBeGreaterThan(0)

      // 2) Profile shows the Storage manager UI
      await window.getByRole('navigation').getByRole('button', { name: 'Profile & Settings', exact: true }).click()
      const manager = window.getByTestId('storage-manager')
      await expect(manager).toBeVisible({ timeout: 10_000 })
      await expect(manager.getByText('App data folder')).toBeVisible()
      await expect(manager.getByText('Library database')).toBeVisible()
      await expect(manager.getByText('Artwork cache')).toBeVisible()
      await expect(manager.getByText('Playlist covers')).toBeVisible()
      await expect(manager.getByText('Cache (temp + Chromium)')).toBeVisible()
      await expect(manager.getByText('Logs', { exact: true })).toBeVisible()
      await expect(manager.getByText('Downloads', { exact: true })).toBeVisible()

      // 3) Clear cache: toast appears, library is kept, artwork is re-extracted by the scheduled rescan
      await manager.getByRole('button', { name: /Clear cache/ }).click()
      await expect(window.getByText(/Cache cleared/)).toBeVisible({ timeout: 15_000 })
      const afterClear = (await window.evaluate(() => window.obsidian.invoke('app:storageInfo', undefined))) as StorageInfo
      expect(afterClear.counts.localTracks).toBe(5)
      expect(afterClear.counts.playlists).toBe(info.counts.playlists)
      // re-scan restores artwork paths
      await expect
        .poll(
          async () =>
            await window.evaluate(async () => {
              const tracks = (await window.obsidian.invoke('library:listTracks', undefined)) as { artworkPath: string | null }[]
              return tracks.filter((t) => !!t.artworkPath).length
            }),
          { timeout: 30_000 }
        )
        .toBeGreaterThan(0)

      // 4) Remove-all modal: confirm disabled until the checkbox is ticked; cancel closes it
      await manager.getByRole('button', { name: /Remove all app data/ }).click()
      const modal = window.getByRole('dialog')
      await expect(modal).toBeVisible({ timeout: 5000 })
      await expect(modal.getByText('Remove all app data?')).toBeVisible()
      const confirmBtn = modal.getByRole('button', { name: 'Remove everything' })
      await expect(confirmBtn).toBeDisabled()
      await modal.getByRole('checkbox', { name: 'I understand this cannot be undone' }).click()
      await expect(confirmBtn).toBeEnabled()
      await expect(modal.getByRole('checkbox', { name: 'Also delete downloaded music' })).toBeVisible()
      await modal.getByRole('button', { name: 'Cancel' }).click()
      await expect(modal).not.toBeVisible({ timeout: 5000 })
      // Nothing was removed yet
      expect(fs.existsSync(path.join(userData, 'settings.json'))).toBe(true)

      // 5) Remove all data for real (relaunch disabled so the test can inspect the result)
      const removal = (await window.evaluate((dir) => window.obsidian.invoke('app:removeAllData', { includeDownloads: true, relaunch: false }), downloadDir)) as {
        ok: boolean
        removed: string[]
        includeDownloads: boolean
      }
      console.log('REMOVED', JSON.stringify(removal))
      expect(removal.ok).toBe(true)
      expect(removal.includeDownloads).toBe(true)
      expect(fs.existsSync(path.join(userData, 'settings.json'))).toBe(false)
      expect(fs.existsSync(path.join(userData, 'youtube-session.json'))).toBe(false)
      expect(fs.existsSync(downloadDir)).toBe(false)
      for (const dirName of ['artwork', 'covers', 'tmp']) {
        const dirPath = path.join(userData, dirName)
        expect(fs.existsSync(dirPath)).toBe(true)
        expect(fs.readdirSync(dirPath)).toEqual([])
      }
      expect((await window.evaluate(() => window.obsidian.invoke('db:stats', undefined))) as Record<string, number>).toMatchObject({
        playlists: 0,
        playlistTracks: 0,
        downloads: 0,
        history: 0,
        localTracks: 0,
        homeShelves: 0,
        lyricsCache: 0
      })
      expect(errors, errors.join('\n')).toEqual([])
      await electronApp.close()

      // 6) Relaunch with the same userData: the app bootstraps a fresh first-run state again
      electronApp = await electron.launch({
        args: ['.'],
        cwd: projectRoot,
        env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
      })
      window = await electronApp.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await expect(window.getByText('Welcome to Obsidian Music for Windows')).toBeVisible({ timeout: 10_000 })
      await expect(window.getByText('Not signed in')).toBeVisible()
      const fresh = (await window.evaluate(async () => {
        const playlists = await window.obsidian.invoke('playlists:list', undefined)
        const settings = await window.obsidian.invoke('settings:getAll', undefined)
        const tracks = await window.obsidian.invoke('library:listTracks', undefined)
        return {
          liked: playlists.playlists.find((p: { isLikedSongs: boolean }) => p.isLikedSongs)?.name ?? null,
          downloads: playlists.downloadFolders.map((f: { name: string }) => f.name),
          jiosaavn: settings.jiosaavn_enabled,
          bootstrapVersion: settings.bootstrap_version,
          localTracks: tracks.length
        }
      })) as { liked: string | null; downloads: string[]; jiosaavn: boolean; bootstrapVersion: number; localTracks: number }
      expect(fresh).toEqual({ liked: 'Liked Songs', downloads: ['Downloads'], jiosaavn: true, bootstrapVersion: 2, localTracks: 0 })
      await electronApp.close()
    } finally {
      await electronApp.close().catch(() => undefined)
    }
  })
})
