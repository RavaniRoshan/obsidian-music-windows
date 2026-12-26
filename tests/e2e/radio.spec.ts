import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

test.describe('Radio continuation (live)', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('a continuous session (SEARCH) appends YouTube Music up-next tracks when the queue ends', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-radio-'))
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

      // Start an unbounded SEARCH-style queue with a single YouTube track
      const started = await window.evaluate(async () => {
        await window.__obsidianStores.player.getState().setQueue(
          [{ videoId: 'JCf7lKL1UQ4', title: 'Big Dawgs', artist: 'Hanumankind', durationSec: 191, type: 'song' }],
          0,
          { sourceType: 'SEARCH', sourceId: 'test' }
        )
        const s = window.__obsidianStores.player.getState()
        return { sourceType: s.sourceType, queueLength: s.queue.length, isPlaying: s.isPlaying, durationMs: s.durationMs }
      })
      console.log('RADIO START', JSON.stringify(started))
      expect((started as { sourceType: string }).sourceType).toBe('SEARCH')
      expect((started as { isPlaying: boolean }).isPlaying).toBe(true)
      expect((started as { durationMs: number }).durationMs).toBeGreaterThan(60_000)

      // Jump close to the end of the track so it ends quickly
      await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        s.seek(Math.max(0, s.durationMs - 800))
      })

      // The queue grows from YouTube Music's up-next list and playback continues with the new track
      await window.waitForFunction(
        () => {
          const s = window.__obsidianStores.player.getState()
          return s.queue.length > 1 && s.index === 1
        },
        undefined,
        { timeout: 45_000 }
      )
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          const s = window.__obsidianStores.player.getState()
          return !!audio && !audio.paused && s.index === 1 && audio.currentTime > 0.2
        },
        undefined,
        { timeout: 45_000 }
      )
      const after = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return {
          queueLength: s.queue.length,
          index: s.index,
          currentId: s.currentTrack?.videoId,
          firstId: s.queue[0].videoId,
          uniqueIds: new Set(s.queue.map((t) => t.videoId)).size,
          isPlaying: s.isPlaying
        }
      })) as { queueLength: number; index: number; currentId: string; firstId: string; uniqueIds: number; isPlaying: boolean }
      console.log('RADIO AFTER', JSON.stringify(after))
      expect(after.queueLength).toBeGreaterThan(1)
      expect(after.index).toBe(1)
      expect(after.currentId).not.toBe(after.firstId)
      expect(after.isPlaying).toBe(true)
      expect(after.uniqueIds).toBe(after.queueLength)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
