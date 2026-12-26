import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

test.describe('Discovery reel (live)', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('shows reel cards with best-part info, plays a best part and exports a story card', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-reel-'))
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
      // List view loads recommendations
      await expect(window.locator('main button[title^="Play "]').first()).toBeVisible({ timeout: 45_000 })
      // Switch to Reel
      await window.getByRole('button', { name: 'Reel', exact: true }).click()
      await expect(window.getByTestId('discovery-reel')).toBeVisible({ timeout: 10_000 })
      await expect(window.getByText(/For you · 1\//)).toBeVisible({ timeout: 10_000 })

      // Best part info loads (heatmap from YouTube or lyrics chorus)
      await expect(window.getByText(/Best part at \d+:\d\d/).first()).toBeVisible({ timeout: 45_000 })
      // Lyric preview area resolves (lines or a "no lyrics" note)
      await expect
        .poll(
          async () =>
            await window.evaluate(() => {
              const reel = document.querySelector('[data-testid="discovery-reel"]')
              if (!reel) return ''
              const text = reel.textContent ?? ''
              return /Loading lyrics/.test(text) ? '' : text.slice(0, 2000)
            }),
          { timeout: 45_000 }
        )
        .not.toBe('')

      const firstCardTitle = (await window.evaluate(() => {
        const card = document.querySelector('[data-testid="discovery-reel"] > div')
        return card?.querySelector('[title^="Play from best part:"]')?.getAttribute('title')?.replace(/^Play from best part: /, '') ?? ''
      })) as string
      expect(firstCardTitle.length).toBeGreaterThan(0)

      // Play the best part of the first card
      await window.getByTitle(`Play from best part: ${firstCardTitle}`).first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          const s = window.__obsidianStores.player.getState()
          return !!audio && !audio.paused && s.isPlaying
        },
        undefined,
        { timeout: 45_000 }
      )
      const playing = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { title: s.currentTrack?.title, sourceType: s.sourceType, positionMs: s.positionMs }
      })) as { title: string; sourceType: string; positionMs: number }
      console.log('REEL PLAYING', JSON.stringify(playing))
      expect(playing.title).toBe(firstCardTitle)
      expect(playing.sourceType).toBe('DISCOVER')

      // Story card: canvas rendering + saving to the configured download folder
      const dlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-reel-dl-'))
      await window.evaluate(async (dir) => {
        await window.obsidian.invoke('settings:set', { key: 'download_directory', value: dir })
      }, dlDir)
      const saved = (await window.evaluate(async () => {
        const track = { videoId: 'JCf7lKL1UQ4', title: 'Story Card Test', artist: 'Obsidian Test', type: 'song' }
        const dataUrl = await window.__obsidianDebug.buildStoryCardDataUrl(track, ['First lyric line', 'Second lyric line', 'Third lyric line'])
        const info = { prefix: dataUrl.slice(0, 22), length: dataUrl.length }
        const savedPath = await window.obsidian.invoke('app:saveImage', { dataUrl, defaultName: 'story-card-test.png', saveToDownloads: true })
        return { ...info, savedPath }
      })) as { prefix: string; length: number; savedPath: string }
      console.log('STORY CARD', JSON.stringify({ prefix: saved.prefix, length: saved.length, savedPath: saved.savedPath }))
      expect(saved.prefix).toBe('data:image/png;base64,')
      expect(saved.length).toBeGreaterThan(5000)
      expect(fs.existsSync(saved.savedPath)).toBe(true)
      const file = fs.readFileSync(saved.savedPath)
      expect(file.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
      expect(path.basename(saved.savedPath)).toBe('story-card-test.png')
      expect(path.basename(path.dirname(saved.savedPath))).toBe('Stories')
      expect(saved.savedPath.startsWith(dlDir)).toBe(true)

      // "Not interested" removes the card from the reel
      const before = await window.locator('[data-testid="discovery-reel"] > div').count()
      await window.getByRole('button', { name: 'Not interested' }).first().click()
      await expect.poll(async () => await window.locator('[data-testid="discovery-reel"] > div').count(), { timeout: 5000 }).toBe(before - 1)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
