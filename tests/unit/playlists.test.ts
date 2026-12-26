import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  ARTIST_FAVORITE_PREFIX,
  PLAYLIST_SORT_OPTIONS,
  artistFavoriteTag,
  favoriteArtistTitle,
  isFavoriteArtistEntry,
  normalizePlaylistSort,
  sortFavoriteArtistEntries,
  sortPlaylistTracks
} from '../../src/shared/playlists'
import { openDatabase, closeDatabase } from '../../src/main/db/connection'
import { createPlaylist, getPlaylist, updatePlaylistCustomCover } from '../../src/main/db/repositories/playlists'

describe('playlist sort helpers (port of PlaylistScreen.SongSort)', () => {
  const tracks = [
    { id: 1, title: 'mango', timestamp: 300 },
    { id: 2, title: 'Apple', timestamp: 100 },
    { id: 3, title: 'zebra', timestamp: 200 },
    { id: 4, title: 'banana', timestamp: 200 }
  ]

  it('lists the Android sort options', () => {
    expect(PLAYLIST_SORT_OPTIONS.map((o) => o.key)).toEqual(['DEFAULT', 'TITLE_ASC', 'TITLE_DESC', 'DATE_ADDED_DESC', 'DATE_ADDED_ASC'])
    expect(PLAYLIST_SORT_OPTIONS.map((o) => o.label)).toEqual(['Default', 'Title (A–Z)', 'Title (Z–A)', 'Date added (newest)', 'Date added (oldest)'])
    expect(normalizePlaylistSort('title_asc')).toBe('TITLE_ASC')
    expect(normalizePlaylistSort('bogus')).toBe('DEFAULT')
    expect(normalizePlaylistSort(null)).toBe('DEFAULT')
  })

  it('sorts by title case-insensitively in both directions', () => {
    expect(sortPlaylistTracks(tracks, 'TITLE_ASC').map((t) => t.id)).toEqual([2, 4, 1, 3])
    expect(sortPlaylistTracks(tracks, 'TITLE_DESC').map((t) => t.id)).toEqual([3, 1, 4, 2])
  })

  it('sorts by date added with stable index tie-breaking', () => {
    expect(sortPlaylistTracks(tracks, 'DATE_ADDED_ASC').map((t) => t.id)).toEqual([2, 3, 4, 1])
    expect(sortPlaylistTracks(tracks, 'DATE_ADDED_DESC').map((t) => t.id)).toEqual([1, 4, 3, 2])
  })

  it('keeps the default order untouched', () => {
    expect(sortPlaylistTracks(tracks, 'DEFAULT').map((t) => t.id)).toEqual([1, 2, 3, 4])
    expect(sortPlaylistTracks(tracks, null).map((t) => t.id)).toEqual([1, 2, 3, 4])
  })
})

describe('favorite artist entries (port of FavoriteArtistEntries.kt)', () => {
  it('builds and detects the artist: tag', () => {
    expect(ARTIST_FAVORITE_PREFIX).toBe('artist:')
    expect(artistFavoriteTag('  Arijit Singh ')).toBe('artist:arijit singh')
    expect(isFavoriteArtistEntry({ spotifyPlaylistId: 'artist:arijit singh' })).toBe(true)
    expect(isFavoriteArtistEntry({ spotifyPlaylistId: 'yt:PL123' })).toBe(false)
    expect(isFavoriteArtistEntry({ spotifyPlaylistId: null })).toBe(false)
  })

  it('derives the title without the (Artist) suffix', () => {
    expect(favoriteArtistTitle({ name: 'Arijit Singh (Artist)' })).toBe('Arijit Singh')
    expect(favoriteArtistTitle({ name: 'Arijit Singh' })).toBe('Arijit Singh')
    expect(favoriteArtistTitle({ name: '(Artist)' })).toBe('(Artist)')
  })

  it('sorts favorite artists alphabetically', () => {
    const sorted = sortFavoriteArtistEntries([{ name: 'Zach Bryan (Artist)' }, { name: 'Arijit Singh (Artist)' }, { name: 'Billie Eilish (Artist)' }])
    expect(sorted.map(favoriteArtistTitle)).toEqual(['Arijit Singh', 'Billie Eilish', 'Zach Bryan'])
  })
})

describe('custom playlist cover persistence', () => {
  beforeAll(() => {
    openDatabase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-cover-')), 'obsidian.db'))
  })
  afterAll(() => closeDatabase())
  it('stores and clears customCoverUri', () => {
    const id = createPlaylist('Cover Test')
    expect(getPlaylist(id)?.customCoverUri).toBeNull()
    updatePlaylistCustomCover(id, 'C:/covers/cover-1.png')
    expect(getPlaylist(id)?.customCoverUri).toBe('C:/covers/cover-1.png')
    updatePlaylistCustomCover(id, null)
    expect(getPlaylist(id)?.customCoverUri).toBeNull()
  })
})
