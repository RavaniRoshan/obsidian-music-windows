import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

test.describe('Home feed (live YouTube Music)', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('loads YouTube Music home shelves, caches them and plays a shelf track', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-home-'))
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

      // A YouTube Music shelf appears with track cards
      await expect(window.getByText('YouTube Music', { exact: true }).first()).toBeVisible({ timeout: 20_000 })
      const cards = window.locator('main button[title^="Open "][data-track-type]')
      await expect(cards.first()).toBeVisible({ timeout: 40_000 })

      const shelfStats = (await window.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('main button[title^="Open "][data-track-type]'))
        return {
          total: cards.length,
          songs: cards.filter((c) => c.getAttribute('data-track-type') === 'song' || c.getAttribute('data-track-type') === 'video').length,
          titles: cards.slice(0, 5).map((c) => c.getAttribute('title'))
        }
      })) as { total: number; songs: number; titles: string[] }
      console.log('SHELF CARDS', JSON.stringify(shelfStats))
      expect(shelfStats.total).toBeGreaterThan(3)

      // DB cache has shelves
      const stats = (await window.evaluate(() => window.obsidian.invoke('db:stats', undefined))) as { homeShelves: number }
      expect(stats.homeShelves).toBeGreaterThan(0)

      // Play a song from the shelves (if the shelves hold albums/playlists, open one and play from there)
      if (shelfStats.songs > 0) {
        await window.locator('main button[title^="Open "][data-track-type="song"]').first().click()
      } else {
        await cards.first().click()
        await expect(window.locator('main').getByRole('heading', { name: 'Tracks' })).toBeVisible({ timeout: 40_000 })
        await window.locator('main').getByRole('button', { name: 'Play', exact: true }).first().click()
      }
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.3
        },
        undefined,
        { timeout: 45_000 }
      )
      const footer = window.locator('footer')
      await expect(footer.getByText(/YouTube Music|Monochrome|Addon|JioSaavn|Mock/)).toBeVisible()
      const state = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { sourceType: s.sourceType, queueLength: s.queue.length, isPlaying: s.isPlaying }
      })) as { sourceType: string; queueLength: number; isPlaying: boolean }
      expect(['HOME_FEED', 'ALBUM', 'REMOTE_PLAYLIST']).toContain(state.sourceType)
      expect(state.queueLength).toBeGreaterThan(0)
      expect(state.isPlaying).toBe(true)

      // A chip triggers a search
      const chip = window.locator('main button.rounded-full').filter({ hasText: /^(Feel good|Relax|Romance|Workout|Podcasts|Chill|Party|Focus|Sleep)/ }).first()
      if ((await chip.count()) > 0) {
        const chipText = (await chip.textContent())?.trim() ?? ''
        await chip.click()
        await expect(window.getByPlaceholder('Search songs, artists, albums, playlists…')).toHaveValue(chipText, { timeout: 10_000 })
        await expect(window.getByText('Top match')).toBeVisible({ timeout: 40_000 })
      }

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
