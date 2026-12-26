import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import { getSaavnStreamUrl, searchSaavnSongs } from '../../src/main/sources/jiosaavn/JioSaavnService'
import { JioSaavnSource } from '../../src/main/sources/jiosaavn/JioSaavnSource'
import { MonochromeSource, parseCatalogSearchResponse } from '../../src/main/sources/monochrome/MonochromeSource'
import { resolveBestStream } from '../../src/main/sources/SourceResolver'
import { resolveYouTubeStream } from '../../src/main/sources/youtube/YouTubeStreamResolver'
import { getHomeFeed, getSuggestions, searchYouTubeMusic, getArtist, getAlbum, getPlaylist, getLyricsFromYouTubeMusic, getUpNextTracks } from '../../src/main/sources/youtube/YouTubeMusicClient'

function tempSettings(overrides: Record<string, unknown> = {}): SettingsStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-live-'))
  const store = new SettingsStore(dir)
  if (Object.keys(overrides).length) store.setMany(overrides)
  return store
}

describe('YouTube Music live', () => {
  it('searches songs, videos, albums, artists and playlists', async () => {
    const res = await searchYouTubeMusic('Hanumankind Big Dawgs', 'all')
    expect(res.songs.length).toBeGreaterThan(3)
    expect(res.videos.length).toBeGreaterThan(3)
    expect(res.albums.length).toBeGreaterThan(0)
    expect(res.artists.length).toBeGreaterThan(0)
    expect(res.playlists.length).toBeGreaterThan(0)
    expect(res.topResult?.title.toLowerCase()).toContain('big dawgs')
    expect(res.songs[0].thumbnailUrl).toMatch(/^https:\/\//)
    expect(res.songs[0].durationSec).toBeGreaterThan(30)
  })

  it('suggests queries', async () => {
    const sug = await getSuggestions('big dawgs')
    expect(sug.queries.length).toBeGreaterThan(0)
    expect(sug.queries[0].toLowerCase()).toContain('big dawgs')
  })

  it('loads the home feed', async () => {
    const home = await getHomeFeed()
    expect(home.sections.length).toBeGreaterThan(0)
    expect(home.sections[0].tracks.length).toBeGreaterThan(0)
  })

  it('loads an artist, album, playlist and lyrics', async () => {
    const artist = await getArtist('UCVNrGn22OvcY7BQBsN6RvWg')
    expect(artist.name.toLowerCase()).toBe('hanumankind')
    expect(artist.sections.length).toBeGreaterThan(0)
    const album = await getAlbum('MPREb_H5uHOLVRnYc')
    expect(album.title).toBe('Big Dawgs')
    expect(album.tracks.length).toBeGreaterThan(0)
    const pl = await getPlaylist('VLPLmKTMGv2xC_6628zns5lM_u0J9wA1JqwJ')
    expect(pl.title.length).toBeGreaterThan(0)
    expect(pl.tracks.length).toBeGreaterThan(0)
    const lyrics = await getLyricsFromYouTubeMusic('JCf7lKL1UQ4')
    expect(lyrics).toBeTruthy()
  })

  it('fetches up-next radio tracks', async () => {
    const tracks = await getUpNextTracks('JCf7lKL1UQ4', 10)
    expect(tracks.length).toBeGreaterThan(3)
    expect(tracks.every((t) => t.videoId.length === 11 && t.title.length > 0)).toBe(true)
    expect(tracks.some((t) => t.videoId === 'JCf7lKL1UQ4')).toBe(false)
  })

  it('resolves a YouTube stream via yt-dlp that serves multiple ranges', async () => {
    const stream = await resolveYouTubeStream('JCf7lKL1UQ4', { forceFresh: true })
    expect(stream.url).toMatch(/^https:\/\//)
    expect(stream.client).toBe('yt-dlp')
    expect(stream.format.kbps).toBeGreaterThan(32)
    const head = await fetch(stream.url, { headers: { ...stream.headers, Range: 'bytes=0-63' } })
    expect([200, 206]).toContain(head.status)
    const mid = await fetch(stream.url, { headers: { ...stream.headers, Range: 'bytes=1048576-1048639' } })
    expect([200, 206, 416]).toContain(mid.status)
  })
})

describe('JioSaavn live', () => {
  it('searches and resolves a 320kbps stream', async () => {
    const results = await searchSaavnSongs('Kesariya Arijit Singh')
    expect(results.length).toBeGreaterThan(0)
    const song = results[0]
    expect(song.id.length).toBeGreaterThan(0)
    expect(song.supports320).toBe(true)
    const stream = await getSaavnStreamUrl(song.id)
    expect(stream?.url).toMatch(/^https:\/\//)
    expect(stream?.kbps).toBe(320)
    const probe = await fetch(stream!.url, { headers: { Range: 'bytes=0-63' } })
    expect([200, 206]).toContain(probe.status)
  })

  it('the source pipeline substitutes JioSaavn for a YouTube track when enabled', async () => {
    const settings = tempSettings({ jiosaavn_enabled: true, audio_quality_wifi: 'LOSSLESS', dolby_atmos: true })
    const source = new JioSaavnSource()
    const candidates = await source.search('Kesariya Arijit Singh', 5, { kind: 'lossless', wantsDolbyAtmos: true })
    expect(candidates.length).toBeGreaterThan(0)
    const resolved = await resolveBestStream(settings, {
      videoId: 'dQw4w9WgXcQ',
      title: 'Kesariya',
      artist: 'Arijit Singh',
      durationSec: 268
    })
    expect(resolved.sourceKind).toBe('jiosaavn')
    expect(resolved.sourceName).toBe('JioSaavn')
    expect(resolved.format.kbps).toBe(320)
  })
})

describe('Monochrome (Native Lossless) live', () => {
  it('searches the public catalogue', async () => {
    const settings = tempSettings()
    const source = new MonochromeSource(settings)
    const results = await source.search('Hanumankind Big Dawgs', 5)
    expect(results.length).toBeGreaterThan(0)
    expect(results[0].title.length).toBeGreaterThan(0)
    expect(results[0].isLossless).toBe(true)
    expect(results[0].thumbnailUrl).toMatch(/^https:\/\//)
  })

  it('without a session the listen endpoint answers 401', async () => {
    const body = JSON.stringify({ tracks: [{ id: 'x:ihXRjVRcg3TJv7hCTjtKhs593mi-cQjHenUjs5Utx9Y', title: 'Big Dawgs' }] })
    const parsed = parseCatalogSearchResponse(body, 5)
    const res = await fetch('https://apiv2.monochrome.st/listen/' + encodeURIComponent(parsed[0].trackId) + '?q=lossless', {
      headers: { 'User-Agent': 'ObsidianMusic/3.5.4 (Android)', Range: 'bytes=0-63' }
    })
    expect(res.status).toBe(401)
  })

  it('streams lossless when a session token is supplied via OBSIDIAN_MONOCHROME_TOKEN', async () => {
    const token = process.env.OBSIDIAN_MONOCHROME_TOKEN
    if (!token) {
      console.log('Skipping Monochrome lossless stream live test (set OBSIDIAN_MONOCHROME_TOKEN to enable)')
      return
    }
    const settings = tempSettings({ monochrome_session_token: token, monochrome_session_expires_sec: Math.floor(Date.now() / 1000) + 3600, audio_quality_wifi: 'MONOCHROME_LOSSLESS' })
    const source = new MonochromeSource(settings)
    const results = await source.search('Hanumankind Big Dawgs', 5)
    expect(results.length).toBeGreaterThan(0)
    const stream = await source.stream(results[0].trackId, { kind: 'lossless', wantsDolbyAtmos: false })
    expect(stream).not.toBeNull()
    expect(stream?.format.isLossless).toBe(true)
  })
})
