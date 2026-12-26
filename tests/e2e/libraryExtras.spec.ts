import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures', 'audio')

test.describe('Playlist extras and favorite artists', () => {
  test('sorts playlist tracks, plays in the sorted order, and toggles favorite artists', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-plextra-'))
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

      // Seed: scan the local fixtures, build a playlist in non-alphabetical order and add a favorite artist
      const seeded = (await window.evaluate(async (folder) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: folder })
        await window.obsidian.invoke('library:scan', { force: true })
        const locals = await window.obsidian.invoke('library:listTracks', undefined)
        const byTitle = (title: string) => locals.find((t: { title: string }) => t.title === title)
        const order = ['Test Tone Three', 'Test Tone One', 'Test Tone Two']
        const id = await window.obsidian.invoke('playlists:create', { name: 'Sort Test' })
        for (const title of order) {
          const t = byTitle(title)
          await window.obsidian.invoke('playlists:addTrack', {
            playlistId: id,
            track: { videoId: t.id, title: t.title, artist: t.artist, durationSec: t.durationSec }
          })
        }
        const fav = await window.obsidian.invoke('artists:toggleFavorite', { artistName: 'Arijit Singh', thumbnailUrl: null })
        return {
          playlistId: id,
          fav,
          localCount: locals.length,
          ids: order.map((t) => byTitle(t).id)
        }
      }, fixtures)) as { playlistId: number; fav: { isFavorite: boolean; playlistId: number }; localCount: number; ids: string[] }
      expect(seeded.localCount).toBe(5)
      expect(seeded.fav.isFavorite).toBe(true)
      expect(seeded.fav.playlistId).toBeGreaterThan(0)

      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Library shows the Favorite artists section separate from playlists
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('Favorite artists')).toBeVisible({ timeout: 20_000 })
      await expect(window.getByTitle('Open Arijit Singh')).toBeVisible()
      await expect(window.getByText('5 local tracks · 1 playlists · 1 folders')).toBeVisible()

      // Open the seeded playlist: default order = insertion order
      await expect(window.getByText('Sort Test')).toBeVisible()
      await window.getByText('Sort Test').first().click()
      await expect(window.getByRole('heading', { name: 'Tracks' })).toBeVisible({ timeout: 20_000 })

      const rowTitles = async (): Promise<string[]> => {
        return await window.evaluate(() =>
          Array.from(document.querySelectorAll('main li button[title^="Play "]')).map((el) => el.getAttribute('title') ?? '')
        )
      }
      expect(await rowTitles()).toEqual(['Play Test Tone Three', 'Play Test Tone One', 'Play Test Tone Two'])

      // Sort by title A–Z
      await window.locator('#playlist-sort').selectOption('TITLE_ASC')
      await expect.poll(rowTitles, { timeout: 10_000 }).toEqual(['Play Test Tone One', 'Play Test Tone Three', 'Play Test Tone Two'])
      // The preference is persisted per playlist
      const sortMap = (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.last_playlist_sort)) as Record<string, string>
      expect(sortMap[String(seeded.playlistId)]).toBe('TITLE_ASC')

      // Sort by title Z–A
      await window.locator('#playlist-sort').selectOption('TITLE_DESC')
      await expect.poll(rowTitles, { timeout: 10_000 }).toEqual(['Play Test Tone Two', 'Play Test Tone Three', 'Play Test Tone One'])

      // Playing from the sorted list puts the queue in the sorted order
      await window.getByTitle('Play Test Tone Two').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.1
        },
        undefined,
        { timeout: 20_000 }
      )
      const queueOrder = (await window.evaluate(() => window.__obsidianStores.player.getState().queue.map((t) => t.title))) as string[]
      expect(queueOrder).toEqual(['Test Tone Two', 'Test Tone Three', 'Test Tone One'])

      // Toggle the favorite artist off
      const off = (await window.evaluate(() => window.obsidian.invoke('artists:toggleFavorite', { artistName: 'Arijit Singh' }))) as {
        isFavorite: boolean
      }
      expect(off.isFavorite).toBe(false)
      const favList = (await window.evaluate(() => window.obsidian.invoke('artists:favoriteList', undefined))) as unknown[]
      expect(favList.length).toBe(0)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
