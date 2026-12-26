import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures', 'audio')

function freshUserData(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-local-'))
}

async function addFixtureFolder(window: import('@playwright/test').Page): Promise<void> {
  await window.evaluate(async (folder) => {
    await window.obsidian.invoke('library:addFolder', { folderPath: folder })
    await window.obsidian.invoke('library:scan', { force: true })
  }, fixtures)
}

test.describe('Local library and playback', () => {
  test('imports a local folder, plays tracks, likes a song and records history', async () => {
    const userData = freshUserData()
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
    await window.waitForLoadState('domcontentloaded')
    await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

    await addFixtureFolder(window)
    // Reload so the renderer re-reads the library store from the main process
    await window.reload()
    await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

    await window.getByRole('button', { name: 'Library', exact: true }).click()
    await expect(window.getByText('Test Tone One')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByText('Test Tone Two')).toBeVisible()

    // Track count in header
    await expect(window.getByText('5 local tracks · 0 playlists · 1 folders')).toBeVisible()

    // Play the first track
    await window.getByTitle('Play Test Tone One').click()
    await window.waitForFunction(
      () => {
        const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
        return !!audio && !audio.paused && audio.currentTime > 0.2
      },
      undefined,
      { timeout: 20_000 }
    )

    // Now playing bar reflects the track
    const footer = window.locator('footer')
    await expect(footer.getByText('Test Tone One')).toBeVisible()
    await expect(footer.getByText('Obsidian Test')).toBeVisible()
    await expect(footer.getByText(/Local file/)).toBeVisible()

    // Audio is loaded from the localhost stream proxy
    const src = await window.evaluate(() => (document.getElementById('obsidian-audio') as HTMLAudioElement).src)
    expect(src.startsWith('http://127.0.0.1:')).toBe(true)

    // Pause / resume
    await window.getByRole('button', { name: 'Pause' }).first().click()
    await window.waitForFunction(() => (document.getElementById('obsidian-audio') as HTMLAudioElement).paused === true)
    await window.getByRole('button', { name: 'Play', exact: true }).first().click()
    await window.waitForFunction(() => (document.getElementById('obsidian-audio') as HTMLAudioElement).paused === false)

    // Like from the now playing bar
    await footer.getByRole('button', { name: 'Like' }).click()
    await expect(footer.getByRole('button', { name: 'Unlike' })).toBeVisible()
    await expect(window.getByRole('button', { name: /Liked songs/ }).getByText('1')).toBeVisible()

    // Next track via the bar
    await window.getByRole('button', { name: 'Next' }).first().click()
    await window.waitForFunction(
      () => {
        const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
        return !!audio && !audio.paused && audio.currentTime > 0.1
      },
      undefined,
      { timeout: 20_000 }
    )
    await expect(footer.getByText('Test Tone Two')).toBeVisible()

    // Open full player
    await footer.getByRole('button', { name: 'Open full player' }).click()
    await expect(window.getByText('Now Playing')).toBeVisible()
    await expect(window.getByText('Test Tone Two').first()).toBeVisible()
    await window.getByRole('button', { name: 'Close player' }).click()
    await expect(window.getByText('Now Playing')).not.toBeVisible()

    // Import the folder as a playlist
    await window.getByRole('button', { name: '→ Playlist' }).click()
    await expect(window.getByText('Playlist', { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    await expect(window.getByText('5 songs')).toBeVisible()

    // History is recorded via IPC for tracks played (the 20s threshold applies in UI; call IPC to verify persistence)
    await window.evaluate(async () => {
      await window.obsidian.invoke('history:record', { videoId: 'test-video', title: 'History Song', uploader: 'History Artist', thumbnailUrl: '', source: 'test' })
    })
    await window.getByRole('button', { name: 'History', exact: true }).click()
    await expect(window.getByText('History Song')).toBeVisible()

    expect(errors, errors.join('\n')).toEqual([])
    await electronApp.close()

    // Restart and confirm the queue was restored
    electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    window = await electronApp.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await expect(window.locator('footer').getByText('Test Tone Two')).toBeVisible({ timeout: 20_000 })
    const restoredSrc = await window.evaluate(() => (document.getElementById('obsidian-audio') as HTMLAudioElement | null)?.src ?? '')
    expect(restoredSrc.startsWith('http://127.0.0.1:')).toBe(true)
    await electronApp.close()
  })
})
