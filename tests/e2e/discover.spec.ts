import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

test.describe('Discover page (live)', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('loads recommendations and plays the whole list', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-discover-'))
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

      await window.getByRole('navigation').getByRole('button', { name: 'Discover', exact: true }).click()
      await expect(window.getByText('Discover', { exact: true }).first()).toBeVisible({ timeout: 10_000 })

      // Recommendation cards load from YouTube Music up-next / home fallback
      const playCards = window.locator('main button[title^="Play "]')
      await expect(playCards.first()).toBeVisible({ timeout: 45_000 })
      const count = await playCards.count()
      console.log('DISCOVER CARDS', count)
      expect(count).toBeGreaterThan(0)

      // Play all
      await window.getByRole('button', { name: 'Play all' }).click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.3
        },
        undefined,
        { timeout: 45_000 }
      )
      const state = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { sourceType: s.sourceType, queueLength: s.queue.length, isPlaying: s.isPlaying }
      })) as { sourceType: string; queueLength: number; isPlaying: boolean }
      expect(state.sourceType).toBe('DISCOVER')
      expect(state.queueLength).toBe(count)
      expect(state.isPlaying).toBe(true)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
