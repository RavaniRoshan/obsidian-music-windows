import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, closeDatabase, getDb } from '../../src/main/db/connection'
import {
  addTrack,
  addTracks,
  createPlaylist,
  deletePlaylist,
  ensureLikedSongs,
  getLikedSongsPlaylist,
  getPlaylist,
  isLiked,
  likedVideoIds,
  listDownloadFolders,
  listLocalPlaylists,
  listOnlinePlaylists,
  listPlaylists,
  listTracks,
  removeTrack,
  removeTrackById,
  renamePlaylist,
  setLiked,
  touchPlaylistPlayed,
  updateTrackCount
} from '../../src/main/db/repositories/playlists'
import {
  addLocalFolder,
  deleteLocalTracksNotUnder,
  getLocalTrack,
  listLocalFolders,
  listLocalTracks,
  removeLocalFolder,
  upsertLocalTrack
} from '../../src/main/db/repositories/localTracks'
import {
  addSearchHistory,
  cacheGet,
  cacheSet,
  clearHistory,
  clearSearchHistory,
  dbStats,
  getDownload,
  listDownloads,
  listHistory,
  listSearchHistory,
  markDownloadCompleted,
  recordPlay,
  removeSearchHistory,
  replaceHomeShelves,
  loadHomeShelves,
  upsertDownload
} from '../../src/main/db/repositories/misc'

let dbFile = ''

beforeAll(() => {
  dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-db-')), 'obsidian.db')
  openDatabase(dbFile)
})

afterAll(() => {
  closeDatabase()
})

beforeEach(() => {
  const db = getDb()
  for (const table of ['playlist_tracks', 'playlists', 'downloads', 'history', 'search_history', 'home_shelves', 'home_tracks', 'local_tracks', 'local_folders', 'lyrics_cache', 'stream_cache', 'tracks', 'playlist_track_cross_ref']) {
    db.exec(`DELETE FROM ${table}`)
  }
})

describe('database schema', () => {
  it('creates the Room-equivalent tables and sets user_version', () => {
    const tables = (getDb().prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name)
    for (const expected of [
      'playlists',
      'playlist_tracks',
      'tracks',
      'playlist_track_cross_ref',
      'downloads',
      'history',
      'search_history',
      'home_shelves',
      'home_tracks',
      'local_tracks',
      'local_folders',
      'lyrics_cache',
      'stream_cache'
    ]) {
      expect(tables).toContain(expected)
    }
    const version = (getDb().prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    expect(version).toBe(1)
  })
})

describe('playlist repository', () => {
  it('creates, renames, deletes and lists playlists', () => {
    const id = createPlaylist('Road Trip')
    expect(getPlaylist(id)?.name).toBe('Road Trip')
    renamePlaylist(id, 'Night Drive')
    expect(getPlaylist(id)?.name).toBe('Night Drive')
    expect(listPlaylists().map((p) => p.name)).toContain('Night Drive')
    deletePlaylist(id)
    expect(getPlaylist(id)).toBeNull()
  })

  it('adds tracks with dedupe, preserves order and updates counts', () => {
    const id = createPlaylist('Mix')
    expect(addTrack(id, { videoId: 'aaaaaaaaaaa', title: 'A', artist: 'X' })).toBeGreaterThan(0)
    expect(addTrack(id, { videoId: 'aaaaaaaaaaa', title: 'A', artist: 'X' })).toBe(-1)
    expect(addTrack(id, { videoId: 'bbbbbbbbbbb', title: 'B', artist: 'Y', durationSec: 123 })).toBeGreaterThan(0)
    const tracks = listTracks(id)
    expect(tracks.map((t) => t.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb'])
    expect(tracks[1].durationSec).toBe(123)
    expect(getPlaylist(id)?.trackCount).toBe(2)
    removeTrack(id, 'aaaaaaaaaaa')
    expect(listTracks(id).map((t) => t.videoId)).toEqual(['bbbbbbbbbbb'])
    expect(getPlaylist(id)?.trackCount).toBe(1)
    removeTrackById(tracks[1].id)
    expect(listTracks(id)).toEqual([])
    expect(getPlaylist(id)?.trackCount).toBe(0)
  })

  it('bulk addTracks returns the number added and ignores duplicates', () => {
    const id = createPlaylist('Bulk')
    const added = addTracks(id, [
      { videoId: '11111111111', title: 'One', artist: 'A' },
      { videoId: '22222222222', title: 'Two', artist: 'B' },
      { videoId: '11111111111', title: 'One', artist: 'A' }
    ])
    expect(added).toBe(2)
    expect(listTracks(id).length).toBe(2)
    const again = addTracks(id, [{ videoId: '11111111111', title: 'One', artist: 'A' }])
    expect(again).toBe(0)
  })

  it('liked songs playlist is auto-created and toggleable', () => {
    const likedId = ensureLikedSongs()
    expect(getLikedSongsPlaylist()?.id).toBe(likedId)
    expect(ensureLikedSongs()).toBe(likedId)
    expect(setLiked('vid00000001', 'Song', 'Artist', 'thumb', true)).toBe(true)
    expect(isLiked('vid00000001')).toBe(true)
    expect(likedVideoIds()).toEqual(['vid00000001'])
    expect(setLiked('vid00000001', 'Song', 'Artist', 'thumb', false)).toBe(false)
    expect(isLiked('vid00000001')).toBe(false)
    expect(likedVideoIds()).toEqual([])
  })

  it('separates online, local and download-folder playlists', () => {
    const onlineId = createPlaylist('Online', { spotifyPlaylistId: 'spotify:playlist:abc' })
    const localId = createPlaylist('Local')
    addTrack(localId, { videoId: 'local:abc123', title: 'Local song', artist: 'Artist' })
    const dlId = createPlaylist('Downloads', { isDownloadFolder: true })
    addTrack(dlId, { videoId: 'vid00000002', title: 'Downloaded', artist: 'Artist' })
    expect(listOnlinePlaylists().map((p) => p.id)).toContain(onlineId)
    expect(listLocalPlaylists().map((p) => p.id)).toEqual([localId])
    expect(listDownloadFolders().map((p) => p.id)).toEqual([dlId])
    expect(listPlaylists().map((p) => p.id)).not.toContain(dlId)
  })

  it('touchPlaylistPlayed updates the timestamp', () => {
    const id = createPlaylist('Played')
    touchPlaylistPlayed(id, 123456)
    expect(getPlaylist(id)?.lastPlayedTimestamp).toBe(123456)
    updateTrackCount(id)
    expect(getPlaylist(id)?.trackCount).toBe(0)
  })
})

describe('local tracks repository', () => {
  it('upserts local tracks and folders, cleans up removed folders', () => {
    addLocalFolder('C:/Music/A')
    addLocalFolder('C:/Music/B')
    expect(listLocalFolders().map((f) => f.path)).toEqual(['C:/Music/A', 'C:/Music/B'])
    upsertLocalTrack({ id: 'local:1', path: 'C:/Music/A/one.mp3', title: 'One', artist: 'X', album: null, albumArtist: null, durationSec: 3, trackNo: 1, discNo: null, year: null, genre: null, artworkPath: null, fileSize: 10, mtimeMs: 1 })
    upsertLocalTrack({ id: 'local:2', path: 'C:/Music/B/two.flac', title: 'Two', artist: 'Y', album: 'Alb', albumArtist: null, durationSec: 4, trackNo: 2, discNo: 1, year: '2026', genre: 'Rock', artworkPath: null, fileSize: 20, mtimeMs: 2 })
    expect(getLocalTrack('local:1')?.title).toBe('One')
    expect(listLocalTracks().length).toBe(2)
    const folders = listLocalFolders()
    expect(folders.find((f) => f.path === 'C:/Music/A')?.trackCount).toBe(1)
    expect(folders.find((f) => f.path === 'C:/Music/B')?.trackCount).toBe(1)
    removeLocalFolder('C:/Music/B')
    expect(deleteLocalTracksNotUnder(['C:/Music/A'])).toBe(1)
    expect(listLocalTracks().map((t) => t.id)).toEqual(['local:1'])
  })
})

describe('downloads, history, search history, caches', () => {
  it('stores downloads and completes them with metadata', () => {
    upsertDownload({ videoId: 'v1', title: 'T', artist: 'A', thumbnailUrl: 'http://x/y.jpg', localArtworkPath: null, localFilePath: null, progress: 0, status: 'PENDING', addedAt: 1000 })
    expect(getDownload('v1')?.status).toBe('PENDING')
    markDownloadCompleted('v1', 'C:/Music/Obsidian/T.mp3', 'C:/art.jpg', 'Title', 'Artist', 'http://x/y.jpg')
    const d = getDownload('v1')
    expect(d?.status).toBe('COMPLETED')
    expect(d?.localFilePath).toBe('C:/Music/Obsidian/T.mp3')
    expect(d?.title).toBe('Title')
    expect(listDownloads().length).toBe(1)
  })

  it('records plays and increments play count per videoId', () => {
    recordPlay({ videoId: 'h1', title: 'T', uploader: 'U', thumbnailUrl: '', timestampMs: 100, timestampStr: 'now', lastSource: 'player' })
    recordPlay({ videoId: 'h1', title: 'T', uploader: 'U', thumbnailUrl: '', timestampMs: 200, timestampStr: 'later', lastSource: 'player' })
    const rows = listHistory()
    expect(rows.length).toBe(1)
    expect(rows[0].playCount).toBe(2)
    expect(rows[0].timestampMs).toBe(200)
    clearHistory()
    expect(listHistory()).toEqual([])
  })

  it('manages search history', () => {
    addSearchHistory({ videoId: 's1', title: 'T', uploader: 'U', thumbnailUrl: '' })
    addSearchHistory({ videoId: 's2', title: 'T2', uploader: 'U', thumbnailUrl: '' })
    expect(listSearchHistory().length).toBe(2)
    removeSearchHistory('s1')
    expect(listSearchHistory().map((s) => s.videoId)).toEqual(['s2'])
    clearSearchHistory()
    expect(listSearchHistory()).toEqual([])
  })

  it('caches lyrics', () => {
    expect(cacheGet('lyrics_cache', 'k')).toBeNull()
    cacheSet('lyrics_cache', 'k', '{"lines":[]}', 'LRCLIB')
    expect(cacheGet('lyrics_cache', 'k')).toBe('{"lines":[]}')
  })

  it('replaces home shelves and reads them back in order', () => {
    replaceHomeShelves([
      { id: 'hero', title: 'Hero', subtitle: 's', tracks: [{ videoId: 'v1', title: 'T1', artist: 'A', thumbnailUrl: '', durationSeconds: 10, isOfficial: true, type: 'song', browseId: null }] },
      { id: 'shelf2', title: 'Second', subtitle: '', tracks: [] }
    ])
    const shelves = loadHomeShelves()
    expect(shelves.map((s) => s.id)).toEqual(['hero', 'shelf2'])
    expect(shelves[0].tracks[0].title).toBe('T1')
    replaceHomeShelves([])
    expect(loadHomeShelves()).toEqual([])
  })

  it('reports stats', () => {
    const stats = dbStats()
    expect(typeof stats.localTracks).toBe('number')
    expect(typeof stats.playlists).toBe('number')
  })
})
