import { test, expect, _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')
const ffmpeg = process.env.OBSIDIAN_FFMPEG_PATH ?? (fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg')
// Windows exercises MPEG-TS. The bundled Linux ffmpeg 7.0.2 crashes on audio-only TS.
const hlsSegments = process.platform === 'win32' ? [] : ['-hls_segment_type', 'fmp4']

async function startHlsAddon(): Promise<{ base: string; close: () => Promise<void> }> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-hls-e2e-'))
  const hlsDir = path.join(root, 'hls')
  fs.mkdirSync(hlsDir, { recursive: true })
  const gen = spawnSync(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-c:a', 'aac', '-b:a', '128k',
      '-f', 'hls', ...hlsSegments, '-hls_time', '2', '-hls_list_size', '0', path.join(hlsDir, 'index.m3u8')],
    { encoding: 'utf8' }
  )
  if (gen.status !== 0) throw new Error('HLS generation failed: ' + gen.stderr)

  let port = 0
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: 'hls-addon', name: 'HLS Addon', version: '1.0.0', resources: ['search', 'stream'], allowDownloads: true }))
      return
    }
    if (url.pathname === '/search') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ tracks: [{ id: 'hls-1', title: 'HLS Song', artist: 'HLS Artist', album: 'HLS Album', duration: 5, format: 'aac', audioQuality: '320kbps' }] }))
      return
    }
    if (url.pathname === '/stream/hls-1') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/hls/index.m3u8`, format: 'aac', audioQuality: '320kbps', mimeType: 'application/vnd.apple.mpegurl' }))
      return
    }
    if (url.pathname.startsWith('/hls/')) {
      const file = path.join(hlsDir, path.basename(url.pathname))
      if (!fs.existsSync(file)) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      const data = fs.readFileSync(file)
      const type = file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : file.endsWith('.ts') ? 'video/mp2t' : 'audio/mp4'
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length })
      res.end(data)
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

test.describe('HLS playback', () => {
  test('plays an HLS (.m3u8) stream from an addon through the ffmpeg transcode proxy', async () => {
    const addon = await startHlsAddon()
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-hls-ud-'))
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
        await window.obsidian.invoke('settings:set', { key: 'dolby_atmos', value: false })
        const id = await window.obsidian.invoke('playlists:create', { name: 'HLS Playlist' })
        await window.obsidian.invoke('playlists:addTrack', {
          playlistId: id,
          track: { videoId: 'fixture-hls-track', title: 'HLS Song', artist: 'HLS Artist', album: 'HLS Album', durationSec: 5, thumbnailUrl: '' }
        })
      }, addon.base)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Direct resolution: HLS manifest is routed to the transcode proxy
      const resolved = (await window.evaluate(() =>
        window.obsidian.invoke('stream:resolve', {
          track: { videoId: 'fixture-hls-track', title: 'HLS Song', artist: 'HLS Artist', album: 'HLS Album', durationSec: 5 }
        })
      )) as { sourceKind: string; sourceName: string; proxyUrl: string; urlHost: string | null }
      console.log('HLS RESOLVED', JSON.stringify(resolved))
      expect(resolved.sourceKind).toBe('addon')
      expect(resolved.sourceName).toBe('HLS Addon')
      expect(resolved.proxyUrl.startsWith('http://127.0.0.1:')).toBe(true)

      // Play through the UI
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('HLS Playlist')).toBeVisible({ timeout: 20_000 })
      await window.getByText('HLS Playlist').first().click()
      await expect(window.getByRole('heading', { name: 'Tracks' })).toBeVisible({ timeout: 20_000 })
      await window.getByTitle('Play HLS Song').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.3
        },
        undefined,
        { timeout: 30_000 }
      )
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
        return { isPlaying: s.isPlaying, positionMs: s.positionMs, sourceName: s.stream?.sourceName }
      })) as { isPlaying: boolean; positionMs: number; sourceName: string }
      expect(state.isPlaying).toBe(true)
      expect(state.sourceName).toBe('HLS Addon')
      expect(state.positionMs).toBeGreaterThan(200)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
      await addon.close()
    }
  })
})
