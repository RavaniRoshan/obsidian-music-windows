import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures')

interface MockAddon {
  base: string
  close: () => Promise<void>
}

async function startMockAddon(): Promise<MockAddon> {
  const flac = fs.readFileSync(path.join(fixtures, 'audio', 'Tone Two.flac'))
  const cover = fs.readFileSync(path.join(fixtures, 'downloads', 'cover.jpg'))
  let port = 0
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: 'mock-addon', name: 'Mock Addon', version: '1.0.0', resources: ['search', 'stream'], allowDownloads: true, lossless: true }))
      return
    }
    if (url.pathname === '/search') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ tracks: [{ id: 'mock-flac', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200, format: 'flac', audioQuality: 'FLAC' }] }))
      return
    }
    if (url.pathname === '/stream/mock-flac') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/audio.flac`, format: 'flac', quality: '16-bit/44.1kHz' }))
      return
    }
    if (url.pathname === '/audio.flac') {
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        const start = Number(m?.[1] ?? 0)
        const end = m?.[2] ? Math.min(Number(m[2]), flac.length - 1) : flac.length - 1
        res.writeHead(206, { 'Content-Type': 'audio/flac', 'Content-Range': `bytes ${start}-${end}/${flac.length}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' })
        res.end(flac.subarray(start, end + 1))
      } else {
        res.writeHead(200, { 'Content-Type': 'audio/flac', 'Content-Length': flac.length, 'Accept-Ranges': 'bytes' })
        res.end(flac)
      }
      return
    }
    if (url.pathname === '/cover.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': cover.length })
      res.end(cover)
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address()
  port = typeof addr === 'object' && addr ? addr.port : 0
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) }
}

test.describe('Library downloads and import dialogs', () => {
  test('downloads a track from the playlist page into a download folder with embedded tags', async () => {
    const addon = await startMockAddon()
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-lib-'))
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

      // Seed: add the mock addon, create a playlist with one track
      await window.evaluate(async (addonBase) => {
        await window.obsidian.invoke('sources:add', { url: addonBase })
        const id = await window.obsidian.invoke('playlists:create', { name: 'Download Test' })
        await window.obsidian.invoke('playlists:addTrack', {
          playlistId: id,
          track: { videoId: 'dQw4w9WgXcQ', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', durationSec: 200, thumbnailUrl: addonBase + '/cover.jpg' }
        })
      }, addon.base)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Open the playlist from the Library page
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('Download Test')).toBeVisible({ timeout: 20_000 })
      await window.getByText('Download Test').first().click()
      await expect(window.getByRole('heading', { name: 'Tracks' })).toBeVisible({ timeout: 20_000 })

      // Click the download icon of the track row
      await window.getByRole('button', { name: 'Download', exact: true }).last().click()

      // Wait for the download to complete in the database
      await expect
        .poll(
          async () =>
            await window.evaluate(async () => {
              const rows = await window.obsidian.invoke('downloads:list', undefined)
              return rows.filter((r) => r.status === 'COMPLETED').length
            }),
          { timeout: 30_000 }
        )
        .toBe(1)

      const downloads = (await window.evaluate(() => window.obsidian.invoke('downloads:list', undefined))) as {
        status: string
        localFilePath: string | null
        localArtworkPath: string | null
        videoId: string
      }[]
      const row = downloads[0]
      expect(row.status).toBe('COMPLETED')
      expect(row.localFilePath).toBeTruthy()
      expect(fs.existsSync(row.localFilePath as string)).toBe(true)
      expect(path.basename(row.localFilePath as string)).toBe('Blinding Lights - The Weeknd.flac')
      expect(row.localArtworkPath && fs.existsSync(row.localArtworkPath)).toBe(true)
      expect(fs.statSync(row.localFilePath as string).size).toBeGreaterThan(10_000)

      // The track is added to a download folder named after the playlist
      const snapshot = (await window.evaluate(() => window.obsidian.invoke('playlists:list', undefined))) as {
        downloadFolders: { name: string; trackCount: number }[]
      }
      expect(snapshot.downloadFolders.some((f) => f.name === 'Download Test' && f.trackCount === 1)).toBe(true)

      // Play the freshly downloaded file through the app (offline-first local file)
      await window.getByTitle('Play Blinding Lights').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.3
        },
        undefined,
        { timeout: 30_000 }
      )
      const footer = window.locator('footer')
      await expect(footer.getByText('Blinding Lights')).toBeVisible()

      // Import YouTube dialog: invalid link shows an error and no crash
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByRole('button', { name: 'Import YouTube' }).click()
      await window.getByPlaceholder('https://music.youtube.com/playlist?list=…').fill('not a link')
      await window.getByRole('button', { name: 'Import', exact: true }).click()
      await expect(window.getByText('Could not extract a valid YouTube or YouTube Music link')).toBeVisible({ timeout: 15_000 })
      await window.getByRole('button', { name: 'Cancel' }).click()

      // Import backup via IPC (file dialog path is silent in headless tests)
      const backup = JSON.stringify({
        version: 1,
        appName: 'Obsidian',
        history: [{ videoId: 'backup-vid', title: 'Backup Song', uploader: 'Backup Artist', thumbnailUrl: '', timestampMs: 1000, timestampStr: 'then', playCount: 2, lastSource: 'home' }],
        searchHistory: [],
        homeShelves: [],
        homeTracks: [],
        playlists: [{ name: 'Backup Playlist', isLikedSongs: false, tracks: [{ videoId: 'backup-vid', title: 'Backup Song', artist: 'Backup Artist', thumbnailUrl: '' }] }]
      })
      const summary = (await window.evaluate((json) => window.obsidian.invoke('imports:importBackup', { content: json }), backup)) as { history: number; playlists: number }
      expect(summary.history).toBe(1)
      expect(summary.playlists).toBe(1)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
      await addon.close()
    }
  })
})
