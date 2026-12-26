import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtureMp3 = path.join(projectRoot, 'tests', 'fixtures', 'audio', 'Tone One.mp3')

interface MockAddon {
  base: string
  requests: string[]
  close: () => Promise<void>
}

async function startMockAddon(): Promise<MockAddon> {
  const requests: string[] = []
  const audio = fs.readFileSync(fixtureMp3)
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    requests.push(req.url ?? '')
    if (url.pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          id: 'mock-addon',
          name: 'Mock Addon',
          version: '1.0.0',
          resources: ['search', 'stream'],
          settings: [{ key: 'quality', default: 'FLAC', options: ['128', '320', 'FLAC', 'Hi-Res'] }],
          allowDownloads: true,
          lossless: true,
          hiRes: true
        })
      )
      return
    }
    if (url.pathname === '/search') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          tracks: [
            {
              id: 'mock-1',
              title: 'Blinding Lights',
              artist: 'The Weeknd',
              album: 'After Hours',
              duration: 200,
              audioQuality: 'FLAC',
              format: 'flac'
            }
          ]
        })
      )
      return
    }
    if (url.pathname.startsWith('/stream/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/audio/stream.mp3`, format: 'flac', quality: '24-bit/96kHz' }))
      return
    }
    if (url.pathname === '/audio/stream.mp3') {
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        const start = Number(m?.[1] ?? 0)
        const end = m?.[2] ? Math.min(Number(m[2]), audio.length - 1) : audio.length - 1
        res.writeHead(206, {
          'Content-Type': 'audio/mpeg',
          'Content-Range': `bytes ${start}-${end}/${audio.length}`,
          'Content-Length': end - start + 1,
          'Accept-Ranges': 'bytes'
        })
        res.end(audio.subarray(start, end + 1))
      } else {
        res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': audio.length, 'Accept-Ranges': 'bytes' })
        res.end(audio)
      }
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  let port = 0
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address()
  port = typeof addr === 'object' && addr ? addr.port : 0
  return { base: `http://127.0.0.1:${port}`, requests, close: () => new Promise<void>((r) => server.close(() => r())) }
}

test.describe('Sources management and multi-source playback', () => {
  test('adds an addon source via the Sources UI and streams from it', async () => {
    const addon = await startMockAddon()
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-src-'))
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

      // Open Sources
      await window.getByRole('button', { name: 'Sources' }).click()
      await expect(window.getByText('Sources', { exact: true }).first()).toBeVisible()
      await expect(window.getByText('YouTube Music', { exact: true }).first()).toBeVisible()
      await expect(window.getByText('Native Lossless', { exact: true }).first()).toBeVisible()
      await expect(window.getByText('JioSaavn', { exact: true }).first()).toBeVisible()
      // YouTube health check
      await expect(window.getByText('YouTube Music', { exact: true }).first()).toBeVisible()

      // Identify + add the mock addon through the UI
      await window.getByPlaceholder('https://your-addon.example.com').fill(addon.base)
      await window.getByRole('button', { name: 'Identify' }).click()
      await expect(window.getByText('Mock Addon', { exact: true }).first()).toBeVisible({ timeout: 20_000 })
      await expect(window.getByText('Resources: search, stream')).toBeVisible()
      await window.getByRole('button', { name: 'Add source' }).click()
      await expect(window.getByText('Mock Addon', { exact: true }).first()).toBeVisible({ timeout: 20_000 })
      // Health check of the addon shows online
      await expect(window.getByText(/Mock Addon 1\.0\.0 · REST · Lossless/)).toBeVisible({ timeout: 20_000 })

      // Verify the addon was persisted in settings
      const settingsAfterAdd = await window.evaluate(() => window.obsidian.invoke('settings:getAll', undefined)) as { addon_sources_json: string }
      const addons = JSON.parse(settingsAfterAdd.addon_sources_json)
      expect(addons.length).toBe(1)
      expect(addons[0].baseUrl).toBe(addon.base)
      expect(addons[0].enabled).toBe(true)

      // JioSaavn is enabled out of the box; toggle it off, on, then off again, verifying settings update
      const jiosaavnCard = window.locator('div.card', { hasText: 'JioSaavn' }).first()
      const jiosaavnSwitch = jiosaavnCard.getByRole('switch').first()
      const jiosaavnEnabled = async (): Promise<boolean> =>
        (await window.evaluate(() => window.obsidian.invoke('settings:getAll', undefined)) as { jiosaavn_enabled: boolean }).jiosaavn_enabled
      await expect.poll(jiosaavnEnabled).toBe(true)
      await jiosaavnSwitch.click()
      await expect.poll(jiosaavnEnabled).toBe(false)
      await jiosaavnSwitch.click()
      await expect.poll(jiosaavnEnabled).toBe(true)
      // Leave JioSaavn off so the mock addon is the only non-YouTube source during the playback check
      await jiosaavnSwitch.click()
      await expect.poll(jiosaavnEnabled).toBe(false)

      // Select Native Lossless quality → monochrome source becomes active
      await window.getByRole('button', { name: 'Native Lossless', exact: true }).click()
      await expect.poll(async () => (await window.evaluate(() => window.obsidian.invoke('settings:getAll', undefined)) as { audio_quality_wifi: string }).audio_quality_wifi).toBe('MONOCHROME_LOSSLESS')
      // Back to Lossless so the addon (not Monochrome) is the non-YouTube source
      await window.getByRole('button', { name: 'Lossless', exact: true }).click()
      await expect.poll(async () => (await window.evaluate(() => window.obsidian.invoke('settings:getAll', undefined)) as { audio_quality_wifi: string }).audio_quality_wifi).toBe('LOSSLESS')

      // Resolve a stream through the source pipeline: should come from the mock addon
      const resolved = await window.evaluate(async () => {
        return await window.obsidian.invoke('stream:resolve', {
          track: { videoId: 'dQw4w9WgXcQ', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 }
        })
      }) as { sourceKind: string; sourceName: string; format: { isLossless?: boolean; sampleRateHz?: number; bitDepth?: number }; proxyUrl: string }
      expect(resolved.sourceKind).toBe('addon')
      expect(resolved.sourceName).toBe('Mock Addon')
      expect(resolved.format.isLossless).toBe(true)
      expect(resolved.format.sampleRateHz).toBe(96000)
      expect(resolved.format.bitDepth).toBe(24)
      expect(resolved.proxyUrl.startsWith('http://127.0.0.1:')).toBe(true)

      // The proxy actually serves audio bytes from the addon
      const probe = await window.evaluate(async (proxyUrl) => {
        const res = await fetch(proxyUrl, { headers: { Range: 'bytes=0-255' } })
        const buf = await res.arrayBuffer()
        return { status: res.status, len: buf.byteLength, contentType: res.headers.get('content-type') }
      }, resolved.proxyUrl)
      expect(probe.status).toBe(206)
      expect(probe.len).toBe(256)
      expect(probe.contentType).toContain('audio')

      // Now play it through the UI: create a playlist with this track via IPC, reload, open it and press play
      await window.evaluate(async () => {
        const id = await window.obsidian.invoke('playlists:create', { name: 'Addon Test' })
        await window.obsidian.invoke('playlists:addTrack', {
          playlistId: id,
          track: { videoId: 'dQw4w9WgXcQ', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200, thumbnailUrl: '' }
        })
      })
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('Addon Test')).toBeVisible({ timeout: 20_000 })
      await window.getByText('Addon Test').first().click()
      await expect(window.getByRole('heading', { name: 'Tracks' })).toBeVisible({ timeout: 20_000 })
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
      await expect(footer.getByText(/Mock Addon/)).toBeVisible()
      await expect(footer.getByText(/Hi-Res Lossless · Mock Addon/)).toBeVisible()

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
      await addon.close()
    }
  })
})
