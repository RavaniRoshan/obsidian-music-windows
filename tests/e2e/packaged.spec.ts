import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { parseFile } from 'music-metadata'

const projectRoot = path.resolve(__dirname, '../..')
const packagedExe = path.join(projectRoot, 'dist', 'win-unpacked', 'Obsidian Music.exe')
const fixtures = path.join(projectRoot, 'tests', 'fixtures')
const { version } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))

test.describe('Packaged application', () => {
  test.skip(!fs.existsSync(packagedExe), 'dist/win-unpacked is not built (run npm run package first)')

  test('packaged exe: boots, plays local files and downloads from a mock source with embedded tags', async () => {
    // Mock addon for the download part
    const flac = fs.readFileSync(path.join(fixtures, 'audio', 'Tone Two.flac'))
    const cover = fs.readFileSync(path.join(fixtures, 'downloads', 'cover.jpg'))
    let addonPort = 0
    const addon = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/manifest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 'mock-addon', name: 'Mock Addon', version: '1.0.0', resources: ['search', 'stream'], allowDownloads: true, lossless: true }))
        return
      }
      if (url.pathname === '/search') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ tracks: [{ id: 'mock-flac', title: 'Packaged Fixture', artist: 'Fixture Artist', album: 'Fixture Album', duration: 200, format: 'flac', audioQuality: 'FLAC' }] }))
        return
      }
      if (url.pathname === '/stream/mock-flac') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ url: `http://127.0.0.1:${addonPort}/audio.flac`, format: 'flac', quality: '16-bit/44.1kHz' }))
        return
      }
      if (url.pathname === '/audio.flac') {
        res.writeHead(200, { 'Content-Type': 'audio/flac', 'Content-Length': flac.length, 'Accept-Ranges': 'bytes' })
        res.end(flac)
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
    await new Promise<void>((resolve) => addon.listen(0, '127.0.0.1', () => resolve()))
    const addr = addon.address()
    addonPort = typeof addr === 'object' && addr ? addr.port : 0
    const addonBase = `http://127.0.0.1:${addonPort}`

    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-packaged-'))
    const electronApp = await electron.launch({
      executablePath: packagedExe,
      args: [],
      env: { ...process.env, OBSIDIAN_USER_DATA: userData }
    })
    const window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 30_000 })
      const info = (await window.evaluate(() => window.obsidian.invoke('app:info', undefined))) as { version: string; userDataPath: string }
      expect(info.version).toBe(version)
      expect(info.userDataPath).toBe(userData)

      // Local scan + play inside the packaged app
      await window.evaluate(async (folder) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: folder })
        await window.obsidian.invoke('library:scan', { force: true })
      }, path.join(fixtures, 'audio'))
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 30_000 })
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('Test Tone One')).toBeVisible({ timeout: 20_000 })
      await window.getByTitle('Play Test Tone One').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.2
        },
        undefined,
        { timeout: 30_000 }
      )
      // Audio flows through the DSP graph
      await window.waitForFunction(
        () => {
          const h = (window as unknown as { __obsidianAudio?: { getDspRms: () => number | null } }).__obsidianAudio
          const rms = h?.getDspRms()
          return typeof rms === 'number' && rms > 0.0005
        },
        undefined,
        { timeout: 15_000 }
      )

      // Download with ffmpeg tagging inside the packaged app (bundled ffmpeg-static unpacked from asar).
      await window.evaluate((folder) =>
        window.obsidian.invoke('settings:set', { key: 'download_directory', value: folder }),
      path.join(userData, 'downloads'))
      await window.evaluate(async (base) => {
        await window.obsidian.invoke('settings:set', { key: 'download_wifi_only', value: false })
        await window.obsidian.invoke('settings:set', { key: 'jiosaavn_enabled', value: false })
        await window.obsidian.invoke('sources:add', { url: base })
        const res = await window.obsidian.invoke('downloads:enqueue', {
          request: {
            videoId: 'mock-packaged-download',
            title: 'Packaged Fixture',
            artist: 'Fixture Artist',
            album: 'Fixture Album',
            thumbnailUrl: `${base}/cover.jpg`,
            durationSec: 200,
            playlistName: 'Packaged Downloads'
          }
        })
        return res
      }, addonBase)
      const downloads = (await window.evaluate(() => window.obsidian.invoke('downloads:list', undefined))) as {
        videoId: string
        status: string
        localFilePath: string | null
      }[]
      const dl = downloads.find((d) => d.videoId === 'mock-packaged-download')
      expect(dl?.status).toBe('COMPLETED')
      expect(dl?.localFilePath && fs.existsSync(dl.localFilePath)).toBe(true)
      expect(fs.statSync(dl!.localFilePath!).size).toBeGreaterThan(10_000)
      expect(path.basename(dl!.localFilePath!)).toBe('Packaged Fixture - Fixture Artist.flac')

      const tags = await parseFile(dl!.localFilePath!)
      expect(tags.format.container).toBe('FLAC')
      expect(tags.common.title).toBe('Packaged Fixture')
      expect(tags.common.artist).toBe('Fixture Artist')
      expect(tags.common.album).toBe('Fixture Album')
      expect(tags.common.picture?.[0]?.format).toBe('image/jpeg')

      // Artwork protocol works in the packaged app (obsidian://artwork)
      const art = (await window.evaluate(async () => {
        const tracks = await window.obsidian.invoke('library:listTracks', undefined)
        const withArt = tracks.find((t) => t.artworkPath)
        if (!withArt) return { ok: false }
        const url = `obsidian://artwork?path=${encodeURIComponent(withArt.artworkPath)}`
        const img = new Image()
        img.src = url
        await new Promise((resolve) => { img.onload = resolve; img.onerror = resolve })
        return { ok: img.naturalWidth > 0, width: img.naturalWidth }
      })) as { ok: boolean; width?: number }
      expect(art.ok).toBe(true)

      const logText = fs.readFileSync(path.join(userData, 'logs', 'obsidian.log'), 'utf8')
      expect(logText).toContain('System tray created')

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
      await new Promise<void>((resolve) => addon.close(() => resolve()))
      fs.rmSync(userData, { recursive: true, force: true })
    }
  })
})
