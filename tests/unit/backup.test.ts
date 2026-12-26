import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), isPackaged: false }
}))

import { openDatabase, closeDatabase, getDb } from '../../src/main/db/connection'
import { exportBackupJson, importBackupJson } from '../../src/main/imports/BackupManager'
import { addTrack, createPlaylist, ensureLikedSongs, listPlaylists, listTracks } from '../../src/main/db/repositories/playlists'
import { addSearchHistory, listHistory, listSearchHistory, loadHomeShelves, recordPlay, replaceHomeShelves } from '../../src/main/db/repositories/misc'

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-backup-'))
  openDatabase(path.join(dir, 'obsidian.db'))
})

afterAll(() => closeDatabase())

function clearAll(): void {
  const db = getDb()
  for (const t of ['playlist_tracks', 'playlists', 'history', 'search_history', 'home_shelves', 'home_tracks']) db.exec(`DELETE FROM ${t}`)
}

beforeEach(() => clearAll())

describe('Backup export/import', () => {
  it('exports the Android backup schema and imports it back', () => {
    const likedId = ensureLikedSongs()
    addTrack(likedId, { videoId: 'vid1', title: 'Song One', artist: 'Artist One', thumbnailUrl: 'https://img/1.jpg', durationSec: 200 })
    const pid = createPlaylist('My Playlist', { spotifyPlaylistId: 'spotify:playlist:abc', coverArtUrl: 'https://img/cover.jpg' })
    addTrack(pid, { videoId: 'vid2', title: 'Song Two', artist: 'Artist Two' })
    addTrack(pid, { videoId: 'local:abcdef', title: 'Local Song', artist: 'Local' })
    recordPlay({ videoId: 'vid1', title: 'Song One', uploader: 'Artist One', thumbnailUrl: 'https://img/1.jpg', timestampMs: 1000, timestampStr: 'then', lastSource: 'player' })
    addSearchHistory({ videoId: 'vid2', title: 'Song Two', uploader: 'Artist Two', thumbnailUrl: '' })
    replaceHomeShelves([{ id: 'hero', title: 'Hero Shelf', subtitle: '', tracks: [{ videoId: 'vid1', title: 'Song One', artist: 'Artist One', thumbnailUrl: '', durationSeconds: 200, isOfficial: true, type: 'song', browseId: null }] }])

    const json = exportBackupJson()
    const parsed = JSON.parse(json) as Record<string, any>
    expect(parsed.version).toBe(1)
    expect(parsed.appName).toBe('Obsidian')
    expect(typeof parsed.exportedAt).toBe('number')
    expect(parsed.history).toHaveLength(1)
    expect(parsed.history[0].videoId).toBe('vid1')
    expect(parsed.searchHistory).toHaveLength(1)
    expect(parsed.homeShelves).toHaveLength(1)
    expect(parsed.homeTracks).toHaveLength(1)
    expect(parsed.playlists).toHaveLength(2)
    const myPl = parsed.playlists.find((p: any) => p.name === 'My Playlist')
    expect(myPl.tracks).toHaveLength(1) // local track excluded, 1 video track kept
    expect(myPl.tracks[0].videoId).toBe('vid2')
    expect(myPl.spotifyPlaylistId).toBe('spotify:playlist:abc')
    const liked = parsed.playlists.find((p: any) => p.isLikedSongs)
    expect(liked.tracks[0].videoId).toBe('vid1')

    // Wipe and re-import
    clearAll()
    const summary = importBackupJson(json)
    expect(summary.history).toBe(1)
    expect(summary.searchHistory).toBe(1)
    expect(summary.homeShelves).toBe(1)
    expect(summary.playlists).toBe(2)
    expect(listHistory()[0]).toMatchObject({ videoId: 'vid1', title: 'Song One', playCount: 1 })
    expect(listSearchHistory()[0].videoId).toBe('vid2')
    expect(loadHomeShelves()[0].title).toBe('Hero Shelf')
    expect(loadHomeShelves()[0].tracks[0].title).toBe('Song One')
    const restored = listPlaylists()
    expect(restored.map((p) => p.name)).toEqual(expect.arrayContaining(['Liked Songs', 'My Playlist']))
    const restoredPl = restored.find((p) => p.name === 'My Playlist')!
    expect(restoredPl.spotifyPlaylistId).toBe('spotify:playlist:abc')
    expect(restoredPl.coverArtUrl).toBe('https://img/cover.jpg')
    expect(listTracks(restoredPl.id).map((t) => t.videoId)).toEqual(['vid2'])
    const restoredLiked = restored.find((p) => p.isLikedSongs)!
    expect(listTracks(restoredLiked.id).map((t) => t.videoId)).toEqual(['vid1'])
  })

  it('imports an Android-app-written backup with duplicate playlist names and local ids', () => {
    const androidJson = JSON.stringify({
      version: 1,
      exportedAt: 1730000000000,
      appName: 'Obsidian',
      history: [{ videoId: 'a1', title: 'A1', uploader: 'U1', thumbnailUrl: '', timestampMs: 5, timestampStr: 's', playCount: 3, lastSource: 'search' }],
      searchHistory: [],
      homeShelves: [],
      homeTracks: [],
      playlists: [
        { name: 'Liked Songs', isLikedSongs: true, tracks: [{ videoId: 'a1', title: 'A1', artist: 'U1', thumbnailUrl: '' }] },
        {
          name: 'Mix',
          spotifyPlaylistId: 'yt:PL123',
          tracks: [
            { videoId: 'a2', title: 'A2', artist: 'U2', thumbnailUrl: '' },
            { videoId: 'content://media/external/audio/media/1', title: 'Local', artist: 'U3', thumbnailUrl: '' },
            { videoId: '/storage/emulated/0/Music/x.mp3', title: 'Local2', artist: 'U3', thumbnailUrl: '' }
          ]
        }
      ]
    })
    const summary = importBackupJson(androidJson)
    expect(summary.history).toBe(1)
    expect(summary.playlists).toBe(2)
    const pl = listPlaylists().find((p) => p.spotifyPlaylistId === 'yt:PL123')!
    expect(listTracks(pl.id).map((t) => t.videoId)).toEqual(['a2'])
    expect(listHistory()[0].playCount).toBe(3)
  })

  it('rejects invalid inputs', () => {
    expect(() => importBackupJson('not json')).toThrow(/not valid JSON/)
    expect(() => importBackupJson('[]')).toThrow(/not an Obsidian backup/)
    expect(() => importBackupJson(JSON.stringify({ hello: 'world' }))).toThrow(/does not look like an Obsidian backup/)
  })
})
