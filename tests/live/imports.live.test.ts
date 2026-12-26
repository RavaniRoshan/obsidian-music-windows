import { beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, closeDatabase } from '../../src/main/db/connection'
import { parseSpotifyTarget, scrapeSpotify } from '../../src/main/imports/SpotifyScraper'
import { matchSpotifyTrackToYouTube } from '../../src/main/imports/SpotifyImporter'
import { importYouTubeLink } from '../../src/main/imports/YouTubeImporter'
import { listPlaylists, listTracks } from '../../src/main/db/repositories/playlists'

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-live-imports-'))
  openDatabase(path.join(dir, 'obsidian.db'))
})

describe('Spotify scraper (live)', () => {
  it('scrapes a public playlist embed', async () => {
    const target = parseSpotifyTarget('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')
    expect(target).not.toBeNull()
    const scraped = await scrapeSpotify(target!)
    expect(scraped.title.length).toBeGreaterThan(0)
    expect(scraped.tracks.length).toBeGreaterThan(10)
    const first = scraped.tracks[0]
    expect(first.title.length).toBeGreaterThan(0)
    expect(first.artist.length).toBeGreaterThan(0)
  })

  it('matches a scraped Spotify track to YouTube Music', async () => {
    const target = parseSpotifyTarget('spotify:track:3h5T5JypYU7huFiVYhv1dr')
    expect(target).not.toBeNull()
    const scraped = await scrapeSpotify(target!)
    expect(scraped.tracks.length).toBe(1)
    const match = await matchSpotifyTrackToYouTube(scraped.tracks[0])
    expect(match).not.toBeNull()
    expect(match?.videoId.length).toBe(11)
  })
})

describe('YouTube importer (live)', () => {
  it('imports a YouTube playlist into the library', async () => {
    const res = await importYouTubeLink('https://www.youtube.com/playlist?list=PLmKTMGv2xC_6628zns5lM_u0J9wA1JqwJ')
    expect(res.kind).toBe('playlist')
    if (res.kind === 'playlist') {
      expect(res.playlistId).toBeGreaterThan(0)
      expect(res.name.length).toBeGreaterThan(0)
      expect(res.total).toBeGreaterThan(0)
      const pl = listPlaylists().find((p) => p.id === res.playlistId)
      expect(pl?.spotifyPlaylistId).toBe('yt:PLmKTMGv2xC_6628zns5lM_u0J9wA1JqwJ')
      expect(listTracks(res.playlistId).length).toBe(res.total)
    }
  })
})

describe('cleanup', () => {
  it('closes the database', () => {
    closeDatabase()
    expect(true).toBe(true)
  })
})
