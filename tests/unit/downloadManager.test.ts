import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const mockApp = vi.hoisted(() => ({ userData: '', music: '' }))
const mockMetered = vi.hoisted(() => ({ value: false }))
vi.mock('../../src/main/network/NetworkCost', () => ({
  isMeteredConnection: vi.fn(async () => mockMetered.value),
  getNetworkCost: vi.fn(async () => ({ metered: mockMetered.value, costType: mockMetered.value ? 'Fixed' : 'Unrestricted', roaming: false, approachingDataLimit: false, overDataLimit: false })),
  parseNetworkCostOutput: () => null,
  resetNetworkCostCacheForTests: () => undefined
}))
vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'music' ? mockApp.music : mockApp.userData),
    isPackaged: false
  }
}))

import { openDatabase, closeDatabase, getDb } from '../../src/main/db/connection'
import { setBroadcast } from '../../src/main/events'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import { DownloadManager, buildOutputFileName, requestForDownloadQuality, resolveDownloadExtension, sanitizeFileComponent } from '../../src/main/downloads/DownloadManager'
import { probeWithFfmpeg } from '../../src/main/downloads/TagWriter'
import { getDownload, listDownloads } from '../../src/main/db/repositories/misc'
import { getCompletedDownloadFile, resolveStream } from '../../src/main/playback/StreamResolver'
import { streamProxy } from '../../src/main/stream/StreamProxy'
import { listDownloadFolders, listTracks } from '../../src/main/db/repositories/playlists'
import { serializeAddonConfigs } from '../../src/main/sources/SourceRegistry'
import type { SourceConfig } from '../../src/shared/types'

const FIXTURES = path.resolve(__dirname, '../fixtures')

interface MockAddon {
  port: number
  base: string
  hits: Record<string, number>
  close: () => Promise<void>
}

function serveWithRange(res: http.ServerResponse, data: Buffer, contentType: string): void {
  res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': data.length, 'Accept-Ranges': 'bytes' })
  res.end(data)
}

async function startAddon(): Promise<MockAddon> {
  const flac = fs.readFileSync(path.join(FIXTURES, 'audio', 'Tone Two.flac'))
  const webm = fs.readFileSync(path.join(FIXTURES, 'downloads', 'source.webm'))
  const cover = fs.readFileSync(path.join(FIXTURES, 'downloads', 'cover.jpg'))
  const hits: Record<string, number> = {}
  let port = 0
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    hits[url.pathname] = (hits[url.pathname] ?? 0) + 1
    if (url.pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: 'mock-addon', name: 'Mock Addon', version: '1.0.0', resources: ['search', 'stream'], allowDownloads: true, lossless: true }))
      return
    }
    if (url.pathname === '/search') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          tracks: [
            { id: 'mock-flac', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200, format: 'flac', audioQuality: 'FLAC' },
            { id: 'mock-opus', title: 'Opus Song', artist: 'Artist O', album: 'Opus Album', duration: 180, format: 'webm', audioQuality: 'HIGH' },
            { id: 'mock-slow', title: 'Slow Song', artist: 'Slow Artist', album: 'Slow Album', duration: 200, format: 'flac', audioQuality: 'FLAC' }
          ]
        })
      )
      return
    }
    if (url.pathname === '/stream/mock-flac') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/audio/flac`, format: 'flac', quality: '16-bit/44.1kHz' }))
      return
    }
    if (url.pathname === '/stream/mock-opus') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/audio/webm`, format: 'webm', quality: '320kbps' }))
      return
    }
    if (url.pathname === '/stream/mock-slow') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ url: `http://127.0.0.1:${port}/audio/slow`, format: 'flac', quality: 'FLAC' }))
      return
    }
    if (url.pathname === '/audio/flac') {
      serveWithRange(res, flac, 'audio/flac')
      return
    }
    if (url.pathname === '/audio/webm') {
      serveWithRange(res, webm, 'audio/webm')
      return
    }
    if (url.pathname === '/audio/slow') {
      res.writeHead(200, { 'Content-Type': 'audio/flac', 'Content-Length': 100000 })
      let sent = 0
      const timer = setInterval(() => {
        if (sent >= 100000 || res.writableEnded) {
          clearInterval(timer)
          try {
            res.end()
          } catch {
            // ignore
          }
          return
        }
        try {
          res.write(Buffer.alloc(100, 1))
          sent += 100
        } catch {
          clearInterval(timer)
        }
      }, 60)
      req.on('close', () => clearInterval(timer))
      return
    }
    if (url.pathname === '/cover.jpg') {
      serveWithRange(res, cover, 'image/jpeg')
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address()
  port = typeof addr === 'object' && addr ? addr.port : 0
  return { port, base: `http://127.0.0.1:${port}`, hits, close: () => new Promise<void>((r) => server.close(() => r())) }
}

describe('DownloadManager pure helpers', () => {
  it('sanitizes file name components', () => {
    expect(sanitizeFileComponent('a/b:c*d?e"f<g>h|i', 'fallback')).toBe('a_b_c_d_e_f_g_h_i')
    expect(sanitizeFileComponent('   ', 'fallback')).toBe('fallback')
    expect(sanitizeFileComponent('  hello   world  ', 'x')).toBe('hello world')
  })
  it('builds output file names like the Android app (title - artist, capped at 120 chars)', () => {
    expect(buildOutputFileName('Blinding Lights', 'The Weeknd', 'flac')).toBe('Blinding Lights - The Weeknd.flac')
    expect(buildOutputFileName('Blinding Lights', 'The Weeknd - Topic', 'mp3')).toBe('Blinding Lights - The Weeknd.mp3')
    expect(buildOutputFileName('The Weeknd - Blinding Lights', 'The Weeknd', 'm4a')).toBe('Blinding Lights - The Weeknd.m4a')
    expect(buildOutputFileName('A', '', 'mp3')).toBe('A.mp3')
    const long = buildOutputFileName('x'.repeat(200), 'artist', 'flac')
    expect(long.length).toBeLessThanOrEqual(120 + 5)
    expect(long.endsWith('.flac')).toBe(true)
  })
  it('resolves extensions from format + url', () => {
    expect(resolveDownloadExtension({ codec: 'flac', isLossless: true }, 'https://x/a')).toBe('flac')
    expect(resolveDownloadExtension({ codec: 'opus' }, 'https://x/a')).toBe('opus')
    expect(resolveDownloadExtension({ codec: 'aac', kbps: 320 }, 'https://x/a')).toBe('m4a')
    expect(resolveDownloadExtension({ codec: 'mp3' }, 'https://x/a')).toBe('mp3')
    expect(resolveDownloadExtension({ codec: 'vorbis' }, 'https://x/a')).toBe('ogg')
    expect(resolveDownloadExtension({ codec: 'wav', isLossless: true }, '')).toBe('wav')
    expect(resolveDownloadExtension({ codec: 'alac', isLossless: true }, '')).toBe('m4a')
    expect(resolveDownloadExtension({ isLossless: true }, '')).toBe('flac')
    expect(resolveDownloadExtension({}, 'https://x/song.flac')).toBe('flac')
    expect(resolveDownloadExtension({}, '')).toBe('m4a')
  })
  it('maps download quality to requests', () => {
    expect(requestForDownloadQuality('STANDARD', false)).toEqual({ kind: 'capped', maxKbps: 128, wantsDolbyAtmos: false })
    expect(requestForDownloadQuality('HIGH', true)).toEqual({ kind: 'best', wantsDolbyAtmos: true })
    expect(requestForDownloadQuality('LOSSLESS', true)).toEqual({ kind: 'lossless', wantsDolbyAtmos: true })
    expect(requestForDownloadQuality('MONOCHROME_LOSSLESS', false)).toEqual({ kind: 'lossless', wantsDolbyAtmos: false })
  })
})

describe('DownloadManager integration (mock addon)', () => {
  let addon: MockAddon
  let manager: DownloadManager
  let settings: SettingsStore
  const events: { videoId: string; status: string; progress: number; error?: string }[] = []

  beforeAll(async () => {
    mockApp.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-dl-userdata-'))
    mockApp.music = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-dl-music-'))
    openDatabase(path.join(mockApp.userData, 'obsidian.db'))
    addon = await startAddon()
    setBroadcast((channel, payload) => {
      if (channel === 'event:downloadProgress') events.push(payload as { videoId: string; status: string; progress: number; error?: string })
    })
  })

  afterAll(async () => {
    await addon.close()
    closeDatabase()
  })

  beforeEach(() => {
    const db = getDb()
    for (const table of ['playlist_tracks', 'playlists', 'downloads']) db.exec(`DELETE FROM ${table}`)
    events.length = 0
    const addonConfig: SourceConfig = {
      id: 'mock-id',
      kind: 'addon',
      label: 'Mock Addon',
      baseUrl: addon.base,
      enabled: true,
      allowDownloads: true,
      checkValidLossless: false,
      supportsLossless: true,
      supportsHiRes: false,
      supportsDolbyAtmos: false,
      customHeaders: {}
    }
    settings = new SettingsStore(mockApp.userData)
    settings.reset()
    settings.setMany({
      jiosaavn_enabled: false,
      download_quality: 'LOSSLESS',
      audio_quality_wifi: 'LOSSLESS',
      dolby_atmos: false,
      addon_sources_json: serializeAddonConfigs([addonConfig]),
      download_directory: ''
    })
    manager = new DownloadManager(settings)
  })

  it('downloads a FLAC from the addon, embeds tags + cover, and publishes it in a download folder', async () => {
    const result = await manager.downloadTrack({
      videoId: 'vid-flac-1',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      thumbnailUrl: `${addon.base}/cover.jpg`,
      durationSec: 200,
      playlistName: 'Test Downloads'
    })
    expect(result.ok, result.error).toBe(true)
    expect(result.filePath).toBeTruthy()
    const filePath = result.filePath as string
    expect(path.basename(filePath)).toBe('Blinding Lights - The Weeknd.flac')
    expect(path.dirname(filePath).endsWith('Test Downloads')).toBe(true)
    expect(fs.existsSync(filePath)).toBe(true)
    expect(fs.statSync(filePath).size).toBeGreaterThan(10_000)

    // Tags + artwork embedded
    const probe = JSON.parse(await probeWithFfmpeg(filePath)) as { format?: { tags?: Record<string, string> }; streams?: { codec_type?: string; codec_name?: string }[] }
    expect(probe.format?.tags?.title).toBe('Blinding Lights')
    expect(probe.format?.tags?.artist).toBe('The Weeknd')
    expect(probe.format?.tags?.album).toBe('After Hours')
    expect(probe.streams?.some((s) => s.codec_name === 'flac')).toBe(true)
    expect(probe.streams?.some((s) => s.codec_type === 'video' && s.codec_name === 'mjpeg')).toBe(true)

    // DB rows
    const row = getDownload('vid-flac-1')
    expect(row?.status).toBe('COMPLETED')
    expect(row?.localFilePath).toBe(filePath)
    expect(row?.localArtworkPath && fs.existsSync(row.localArtworkPath)).toBe(true)
    expect(listDownloads().length).toBe(1)

    // Download folder + track entry
    const folders = listDownloadFolders()
    expect(folders.length).toBe(1)
    expect(folders[0].name).toBe('Test Downloads')
    expect(folders[0].isDownloadFolder).toBe(true)
    const tracks = listTracks(folders[0].id)
    expect(tracks.length).toBe(1)
    expect(tracks[0].videoId).toBe('vid-flac-1')
    expect(tracks[0].title).toBe('Blinding Lights')

    // Progress events were emitted
    expect(events.some((e) => e.status === 'PENDING')).toBe(true)
    expect(events.some((e) => e.status === 'DOWNLOADING')).toBe(true)
    const completed = events.find((e) => e.status === 'COMPLETED')
    expect(completed?.progress).toBe(1)
  })

  it('is idempotent: a completed download is returned without hitting the source again', async () => {
    const first = await manager.downloadTrack({ videoId: 'vid-flac-2', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', thumbnailUrl: `${addon.base}/cover.jpg`, durationSec: 200, playlistName: 'Test Downloads' })
    expect(first.ok).toBe(true)
    const searchHitsBefore = addon.hits['/search'] ?? 0
    const second = await manager.downloadTrack({ videoId: 'vid-flac-2', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', thumbnailUrl: `${addon.base}/cover.jpg`, durationSec: 200, playlistName: 'Test Downloads' })
    expect(second.ok).toBe(true)
    expect(second.filePath).toBe(first.filePath)
    expect(addon.hits['/search'] ?? 0).toBe(searchHitsBefore)
  })

  it('remuxes a WebM/Opus stream to .opus and tags it', async () => {
    const result = await manager.downloadTrack({
      videoId: 'vid-opus-1',
      title: 'Opus Song',
      artist: 'Artist O',
      album: 'Opus Album',
      thumbnailUrl: `${addon.base}/cover.jpg`,
      durationSec: 180,
      playlistName: 'Opus Downloads'
    })
    expect(result.ok, result.error).toBe(true)
    const filePath = result.filePath as string
    expect(filePath.endsWith('.opus')).toBe(true)
    const probe = JSON.parse(await probeWithFfmpeg(filePath)) as { streams?: { codec_name?: string }[]; format?: { format_name?: string; tags?: Record<string, string> } }
    expect(probe.streams?.some((s) => s.codec_name === 'opus')).toBe(true)
    expect(probe.format?.format_name ?? '').toContain('ogg')
  })

  it('can cancel an in-flight download', async () => {
    const downloadPromise = manager.downloadTrack({
      videoId: 'vid-slow-1',
      title: 'Slow Song',
      artist: 'Slow Artist',
      album: 'Slow Album',
      thumbnailUrl: null,
      durationSec: 200,
      playlistName: 'Slow Downloads'
    })
    await new Promise((r) => setTimeout(r, 600))
    expect(manager.isActive('vid-slow-1')).toBe(true)
    expect(manager.cancelDownload('vid-slow-1')).toBe(true)
    const result = await downloadPromise
    expect(result.ok).toBe(false)
    expect(result.error).toBe('Cancelled')
    expect(getDownload('vid-slow-1')).toBeNull()
    expect(events.some((e) => e.status === 'FAILED' && e.error === 'Cancelled')).toBe(true)
  })

  it('serves a completed download from disk (offline-first) without hitting any source', async () => {
    const dl = await manager.downloadTrack({
      videoId: 'vid-offline-1',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      thumbnailUrl: null,
      durationSec: 200,
      playlistName: 'Offline'
    })
    expect(dl.ok, dl.error).toBe(true)
    expect(getCompletedDownloadFile('vid-offline-1')).toBe(dl.filePath)

    await streamProxy.start()
    try {
      const hitsBefore = addon.hits['/search'] ?? 0
      const resolved = await resolveStream(settings, {
        videoId: 'vid-offline-1',
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        durationSec: 200
      })
      expect(resolved.sourceKind).toBe('local')
      expect(resolved.sourceName).toBe('Downloaded file')
      expect(resolved.format.codec).toBe('flac')
      expect(resolved.format.isLossless).toBe(true)
      // The proxy serves the local FLAC bytes
      const res = await fetch(resolved.proxyUrl, { headers: { Range: 'bytes=0-63' } })
      expect(res.status).toBe(206)
      const buf = Buffer.from(await res.arrayBuffer())
      expect(buf.length).toBe(64)
      expect(buf.subarray(0, 4).toString('ascii')).toBe('fLaC')
      // No source was contacted for this local playback
      expect(addon.hits['/search'] ?? 0).toBe(hitsBefore)
    } finally {
      await streamProxy.stop()
    }
  })

  it('falls back to the source when the downloaded file is missing from disk', async () => {
    const dl = await manager.downloadTrack({
      videoId: 'vid-offline-2',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      thumbnailUrl: null,
      durationSec: 200,
      playlistName: 'Offline'
    })
    expect(dl.ok).toBe(true)
    fs.rmSync(dl.filePath as string)
    expect(getCompletedDownloadFile('vid-offline-2')).toBeNull()
    await streamProxy.start()
    try {
      const resolved = await resolveStream(settings, { videoId: 'vid-offline-2', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 })
      expect(resolved.sourceKind).toBe('addon')
    } finally {
      await streamProxy.stop()
    }
  })

  it('downloads a whole playlist into a download folder', async () => {
    // Playlist with 2 tracks matching mock addon tracks
    const db = getDb()
    const res = db.prepare("INSERT INTO playlists (name, isLikedSongs, isDownloadFolder) VALUES ('Road Trip', 0, 0)").run()
    const playlistId = Number(res.lastInsertRowid)
    const ins = db.prepare('INSERT INTO playlist_tracks (playlistId, videoId, title, artist, thumbnailUrl, timestamp, occurrence, sourcePosition, durationSec) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)')
    ins.run(playlistId, 'vid-pl-1', 'Blinding Lights', 'The Weeknd', '', Date.now(), 0, 200)
    ins.run(playlistId, 'vid-pl-2', 'Opus Song', 'Artist O', '', Date.now(), 1, 180)
    const result = await manager.downloadPlaylist(playlistId, 'Road Trip')
    expect(result.total).toBe(2)
    expect(result.completed).toBe(2)
    expect(result.failed).toBe(0)
    const folder = listDownloadFolders().find((f) => f.name === 'Road Trip')
    expect(folder).toBeTruthy()
    expect(listTracks(folder!.id).length).toBe(2)
    const completedRows = listDownloads().filter((d) => d.videoId === 'vid-pl-1' || d.videoId === 'vid-pl-2')
    expect(completedRows.every((d) => d.status === 'COMPLETED')).toBe(true)
  })

  it('blocks downloads on metered connections when "Download over Wi-Fi only" is on', async () => {
    mockMetered.value = true
    try {
      const res = await manager.downloadTrack({
        videoId: 'vid-metered-1',
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        album: 'After Hours',
        thumbnailUrl: null,
        durationSec: 200,
        playlistName: 'Metered'
      })
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Download over Wi-Fi only is enabled')
      // Nothing was registered in the database
      expect(getDownload('vid-metered-1')).toBeNull()
      expect(events.some((e) => e.status === 'FAILED' && (e.error ?? '').includes('Download over Wi-Fi only'))).toBe(true)
    } finally {
      mockMetered.value = false
    }
  })

  it('allows downloads on metered connections when the setting is off', async () => {
    mockMetered.value = true
    settings.set('download_wifi_only', false)
    try {
      const res = await manager.downloadTrack({
        videoId: 'vid-metered-2',
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        album: 'After Hours',
        thumbnailUrl: null,
        durationSec: 200,
        playlistName: 'Metered Allowed'
      })
      expect(res.ok, res.error).toBe(true)
    } finally {
      mockMetered.value = false
      settings.set('download_wifi_only', true)
    }
  })
})
