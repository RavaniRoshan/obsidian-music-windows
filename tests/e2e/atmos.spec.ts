import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const atmosFixture = path.join(projectRoot, 'tests', 'fixtures', 'downloads', 'atmos.m4a')

async function startAtmosAddon(): Promise<{ base: string; close: () => Promise<void> }> {
  const data = fs.readFileSync(atmosFixture)
  let port = 0
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: 'atmos-addon', name: 'Atmos Addon', version: '2.0.0', resources: ['search', 'stream'], allowDownloads: true, lossless: true, dolbyAtmos: true }))
      return
    }
    if (url.pathname === '/search') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          tracks: [
            {
              id: 'mock-atmos',
              title: 'Atmos Song',
              artist: 'Atmos Artist',
              album: 'Atmos Album',
              duration: 180,
              format: 'eac3',
              audioQuality: 'Dolby Atmos'
            }
          ]
        })
      )
      return
    }
    if (url.pathname === '/stream/mock-atmos') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          url: `http://127.0.0.1:${port}/audio/atmos.m4a`,
          format: 'eac3',
          audioQuality: 'Dolby Atmos',
          codec: 'eac3-joc',
          bitrate: 448000,
          channels: 6,
          sampleRate: 48000
        })
      )
      return
    }
    if (url.pathname === '/audio/atmos.m4a') {
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        const start = Number(m?.[1] ?? 0)
        const end = m?.[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
        res.writeHead(206, {
          'Content-Type': 'audio/mp4',
          'Content-Range': `bytes ${start}-${end}/${data.length}`,
          'Content-Length': end - start + 1,
          'Accept-Ranges': 'bytes'
        })
        res.end(data.subarray(start, end + 1))
      } else {
        res.writeHead(200, { 'Content-Type': 'audio/mp4', 'Content-Length': data.length, 'Accept-Ranges': 'bytes' })
        res.end(data)
      }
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

test.describe('Dolby Atmos (E-AC-3) playback', () => {
  test('resolves a Dolby Atmos stream from an addon and plays it through the ffmpeg transcode proxy', async () => {
    const addon = await startAtmosAddon()
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-atmos-'))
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
      await window.evaluate(async (addonBase) => {
        await window.obsidian.invoke('sources:add', { url: addonBase })
        await window.obsidian.invoke('settings:set', { key: 'audio_quality_wifi', value: 'LOSSLESS' })
        await window.obsidian.invoke('settings:set', { key: 'dolby_atmos', value: true })
        const id = await window.obsidian.invoke('playlists:create', { name: 'Atmos Playlist' })
        await window.obsidian.invoke('playlists:addTrack', {
          playlistId: id,
          track: { videoId: 'dQw4w9WgXcQ', title: 'Atmos Song', artist: 'Atmos Artist', album: 'Atmos Album', durationSec: 180, thumbnailUrl: '' }
        })
      }, addon.base)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Direct resolution check: the addon's Dolby Atmos stream is chosen
      const resolved = (await window.evaluate(() =>
        window.obsidian.invoke('stream:resolve', {
          track: { videoId: 'dQw4w9WgXcQ', title: 'Atmos Song', artist: 'Atmos Artist', album: 'Atmos Album', durationSec: 180 }
        })
      )) as { sourceKind: string; sourceName: string; format: { isDolbyAtmos?: boolean; codec?: string | null }; proxyUrl: string }
      console.log('ATMOS RESOLVED', JSON.stringify(resolved))
      expect(resolved.sourceKind).toBe('addon')
      expect(resolved.sourceName).toBe('Atmos Addon')
      expect(resolved.format.isDolbyAtmos).toBe(true)
      expect((resolved.format.codec ?? '').toLowerCase()).toBe('eac3-joc')
      expect(resolved.proxyUrl.startsWith('http://127.0.0.1:')).toBe(true)

      // Play through the UI
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('Atmos Playlist')).toBeVisible({ timeout: 20_000 })
      await window.getByText('Atmos Playlist').first().click()
      await expect(window.getByRole('heading', { name: 'Tracks' })).toBeVisible({ timeout: 20_000 })
      await window.getByTitle('Play Atmos Song').first().click()

      // Chromium decodes the ffmpeg-transcoded WAV and plays it
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.3
        },
        undefined,
        { timeout: 30_000 }
      )
      // And the Web Audio DSP graph receives audio (RMS > 0)
      await window.waitForFunction(
        () => {
          const h = (window as unknown as { __obsidianAudio?: { getDspRms: () => number | null } }).__obsidianAudio
          const rms = h?.getDspRms()
          return typeof rms === 'number' && rms > 0.0005
        },
        undefined,
        { timeout: 15_000 }
      )
      const state = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { isPlaying: s.isPlaying, positionMs: s.positionMs, sourceName: s.stream?.sourceName, isDolbyAtmos: s.stream?.format.isDolbyAtmos ?? false }
      })) as { isPlaying: boolean; positionMs: number; sourceName: string; isDolbyAtmos: boolean }
      expect(state.isPlaying).toBe(true)
      expect(state.isDolbyAtmos).toBe(true)
      expect(state.sourceName).toBe('Atmos Addon')
      expect(state.positionMs).toBeGreaterThan(200)
      const footer = window.locator('footer')
      await expect(footer.getByText(/Dolby Atmos/)).toBeVisible()

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
      await addon.close()
    }
  })
})
