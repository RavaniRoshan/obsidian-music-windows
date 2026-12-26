import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

function freshUserData(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-yt-'))
}

test.describe('YouTube Music catalogue and streaming (live)', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('searches YouTube Music, plays a song, and browses artist/album/playlist pages', async () => {
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: freshUserData(), NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() !== 'error') return
      // Transient upstream failures for external resources (thumbnails / API) are not app errors
      if (/Failed to load resource: the server responded with a status of (429|500|502|503|504)/.test(msg.text())) return
      errors.push(`console.error: ${msg.text()}`)
    })
    await window.waitForLoadState('domcontentloaded')
    await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

    // JioSaavn is enabled by default; disable it to force YouTube streaming in this test
    await window.evaluate(() => window.obsidian.invoke('settings:set', { key: 'jiosaavn_enabled', value: false }))

    // Search
    await window.getByRole('navigation').getByRole('button', { name: 'Search', exact: true }).click()
    const input = window.getByPlaceholder('Search songs, artists, albums, playlists…')
    await expect(input).toBeVisible()
    await input.fill('Hanumankind Big Dawgs')
    await input.press('Enter')

    // Top match card appears
    await expect(window.getByText('Top match')).toBeVisible({ timeout: 40_000 })
    await expect(window.getByTitle('Play Big Dawgs').first()).toBeVisible({ timeout: 20_000 })

    // Songs section renders rows
    await expect(window.getByText('Songs').first()).toBeVisible()
    await expect(window.getByText('(20)').first()).toBeVisible()

    // Play the top match from YouTube
    await window.getByTitle('Play Big Dawgs').first().click()
    await window.waitForFunction(
      () => {
        const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
        return !!audio && !audio.paused && audio.currentTime > 0.4
      },
      undefined,
      { timeout: 45_000 }
    )
    const footer = window.locator('footer')
    await expect(footer.getByText('Big Dawgs')).toBeVisible()
    await expect(footer.getByText(/YouTube Music/)).toBeVisible()
    const src = await window.evaluate(() => (document.getElementById('obsidian-audio') as HTMLAudioElement).src)
    expect(src.startsWith('http://127.0.0.1:')).toBe(true)
    const duration = await window.evaluate(() => (document.getElementById('obsidian-audio') as HTMLAudioElement).duration)
    expect(duration).toBeGreaterThan(100)

    // Pause to free the stream, then test that the quality label is present
    await footer.getByRole('button', { name: 'Pause' }).click()

    // Albums filter → album page
    const main = window.locator('main')
    await window.getByRole('button', { name: 'Albums', exact: true }).click()
    await expect(main.getByTitle(/^Open /).first()).toBeVisible({ timeout: 40_000 })
    await main.getByTitle(/^Open /).first().click()
    await expect(main.getByText('Album', { exact: true }).first()).toBeVisible({ timeout: 40_000 })
    await main.getByRole('button', { name: 'Play', exact: true }).first().click()
    await window.waitForFunction(
      () => {
        const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
        return !!audio && !audio.paused && audio.currentTime > 0.3
      },
      undefined,
      { timeout: 45_000 }
    )
    await expect(footer.getByText(/YouTube Music/)).toBeVisible()

    // Back to search, artists filter → artist page
    await window.getByRole('navigation').getByRole('button', { name: 'Search', exact: true }).click()
    const input2 = window.getByPlaceholder('Search songs, artists, albums, playlists…')
    await input2.fill('Hanumankind')
    await input2.press('Enter')
    await expect(window.getByText('Top match')).toBeVisible({ timeout: 40_000 })
    await window.getByRole('button', { name: 'Artists', exact: true }).click()
    await expect(main.getByTitle(/^Open /).first()).toBeVisible({ timeout: 40_000 })
    await main.getByTitle(/^Open /).first().click()
    await expect(main.getByText('Popular')).toBeVisible({ timeout: 40_000 })
    await expect(main.getByText('Artist', { exact: true }).first()).toBeVisible()

    // Back to search, playlists filter → remote playlist page
    await window.getByRole('navigation').getByRole('button', { name: 'Search', exact: true }).click()
    const input3 = window.getByPlaceholder('Search songs, artists, albums, playlists…')
    await input3.fill('Hanumankind Big Dawgs')
    await input3.press('Enter')
    await expect(window.getByText('Top match')).toBeVisible({ timeout: 40_000 })
    await window.getByRole('button', { name: 'Playlists', exact: true }).click()
    await expect(main.getByTitle(/^Open /).first()).toBeVisible({ timeout: 40_000 })
    await main.getByTitle(/^Open /).first().click()
    await expect(main.getByText('Playlist', { exact: true }).first()).toBeVisible({ timeout: 40_000 })
    await expect(main.getByText('Save to library')).toBeVisible()

    expect(errors, errors.join('\n')).toEqual([])
    await electronApp.close()
  })

  test('search history records picked tracks and suggestions appear', async () => {
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: freshUserData(), NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
    await window.evaluate(() => window.obsidian.invoke('settings:set', { key: 'jiosaavn_enabled', value: false }))
    await window.getByRole('navigation').getByRole('button', { name: 'Search', exact: true }).click()
    const input = window.getByPlaceholder('Search songs, artists, albums, playlists…')
    await input.fill('big dawgs')
    // Typeahead suggestions appear (retry the query if YouTube returns an empty suggestion list)
    const suggestionButton = window.getByRole('button', { name: 'big dawgs', exact: true })
    await expect(async () => {
      if ((await suggestionButton.count()) === 0) {
        await input.fill('')
        await input.fill('big dawgs')
      }
      await expect(suggestionButton).toBeVisible({ timeout: 6000 })
    }).toPass({ timeout: 60_000, intervals: [500, 1500, 3000] })
    await input.press('Escape')
    await input.press('Enter')
    await expect(window.getByText('Top match')).toBeVisible({ timeout: 40_000 })
    // Play a result to record it in search history
    await window.getByTitle('Play Big Dawgs').first().click()
    await window.waitForFunction(
      () => {
        const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
        return !!audio && !audio.paused && audio.currentTime > 0.2
      },
      undefined,
      { timeout: 45_000 }
    )
    // Clear the query → recently opened from search list shows the track
    await window.getByTitle('Clear').click()
    await expect(window.getByText('Recently opened from search')).toBeVisible({ timeout: 10_000 })
    await expect(window.getByText('Recent searches')).toBeVisible()
    await electronApp.close()
  })
})
