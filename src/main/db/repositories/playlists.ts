import { getDb } from '../connection'
import type { Playlist, PlaylistTrack } from '../../../shared/types'

type Row = Record<string, unknown>

function mapPlaylist(r: Row): Playlist {
  return {
    id: Number(r.id),
    name: String(r.name ?? ''),
    isLikedSongs: Number(r.isLikedSongs ?? 0) === 1,
    isDownloadFolder: Number(r.isDownloadFolder ?? 0) === 1,
    coverArtUrl: (r.coverArtUrl as string | null) ?? null,
    trackCount: Number(r.trackCount ?? 0),
    spotifyPlaylistId: (r.spotifyPlaylistId as string | null) ?? null,
    syncState: String(r.syncState ?? 'IDLE'),
    syncProgress: Number(r.syncProgress ?? 0),
    syncTotal: Number(r.syncTotal ?? 0),
    lastPlayedTimestamp: Number(r.lastPlayedTimestamp ?? 0),
    customCoverUri: (r.customCoverUri as string | null) ?? null
  }
}

function mapTrack(r: Row): PlaylistTrack {
  return {
    id: Number(r.id),
    playlistId: Number(r.playlistId),
    videoId: String(r.videoId ?? ''),
    title: String(r.title ?? ''),
    artist: String(r.artist ?? ''),
    thumbnailUrl: String(r.thumbnailUrl ?? ''),
    timestamp: Number(r.timestamp ?? 0),
    occurrence: Number(r.occurrence ?? 0),
    sourcePosition: Number(r.sourcePosition ?? 2147483647),
    recordingLanguage: (r.recordingLanguage as string | null) ?? null,
    durationSec: r.durationSec == null ? null : Number(r.durationSec)
  }
}

const PLAY_LIST_SELECT = `
  SELECT p.id, p.name, p.isLikedSongs, p.isDownloadFolder, p.coverArtUrl,
         COALESCE((SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlistId = p.id), 0) AS trackCount,
         p.spotifyPlaylistId, p.syncState, p.syncProgress, p.syncTotal, p.lastPlayedTimestamp, p.customCoverUri
  FROM playlists p
`

const LOCAL_PREFIXES = "('content:%', 'file:%', '/%', 'local:%')"

export function listPlaylists(): Playlist[] {
  const rows = getDb()
    .prepare(
      `${PLAY_LIST_SELECT} WHERE p.isDownloadFolder = 0
       ORDER BY p.isLikedSongs DESC, p.lastPlayedTimestamp DESC, p.id DESC`
    )
    .all() as Row[]
  return rows.map(mapPlaylist)
}

export function listOnlinePlaylists(): Playlist[] {
  const rows = getDb()
    .prepare(
      `${PLAY_LIST_SELECT} WHERE p.isDownloadFolder = 0 AND (
         p.isLikedSongs = 1 OR p.spotifyPlaylistId IS NOT NULL
         OR NOT EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlistId = p.id AND (pt.videoId LIKE 'content:%' OR pt.videoId LIKE 'file:%' OR pt.videoId LIKE '/%' OR pt.videoId LIKE 'local:%'))
         OR EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlistId = p.id AND NOT (pt.videoId LIKE 'content:%' OR pt.videoId LIKE 'file:%' OR pt.videoId LIKE '/%' OR pt.videoId LIKE 'local:%'))
       )
       ORDER BY p.isLikedSongs DESC, p.lastPlayedTimestamp DESC, p.id DESC`
    )
    .all() as Row[]
  return rows.map(mapPlaylist)
}

export function listLocalPlaylists(): Playlist[] {
  const rows = getDb()
    .prepare(
      `${PLAY_LIST_SELECT} WHERE p.isDownloadFolder = 0 AND p.isLikedSongs = 0 AND p.spotifyPlaylistId IS NULL
       AND EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlistId = p.id AND (pt.videoId LIKE 'content:%' OR pt.videoId LIKE 'file:%' OR pt.videoId LIKE '/%' OR pt.videoId LIKE 'local:%'))
       AND NOT EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlistId = p.id AND NOT (pt.videoId LIKE 'content:%' OR pt.videoId LIKE 'file:%' OR pt.videoId LIKE '/%' OR pt.videoId LIKE 'local:%'))
       ORDER BY p.lastPlayedTimestamp DESC, p.id DESC`
    )
    .all() as Row[]
  return rows.map(mapPlaylist)
}

export function listDownloadFolders(): Playlist[] {
  const rows = getDb()
    .prepare(`${PLAY_LIST_SELECT} WHERE p.isDownloadFolder = 1 ORDER BY p.lastPlayedTimestamp DESC, p.id DESC`)
    .all() as Row[]
  return rows.map(mapPlaylist)
}

export function getPlaylist(id: number): Playlist | null {
  const row = getDb().prepare(`${PLAY_LIST_SELECT} WHERE p.id = ? LIMIT 1`).get(id) as Row | undefined
  return row ? mapPlaylist(row) : null
}

export function getLikedSongsPlaylist(): Playlist | null {
  const row = getDb().prepare(`${PLAY_LIST_SELECT} WHERE p.isLikedSongs = 1 LIMIT 1`).get() as Row | undefined
  return row ? mapPlaylist(row) : null
}

export function ensureLikedSongs(): number {
  const existing = getLikedSongsPlaylist()
  if (existing) return existing.id
  const res = getDb().prepare(`INSERT INTO playlists (name, isLikedSongs) VALUES ('Liked Songs', 1)`).run()
  return Number(res.lastInsertRowid)
}

export function getPlaylistByName(name: string): Playlist | null {
  const row = getDb()
    .prepare(`${PLAY_LIST_SELECT} WHERE p.isDownloadFolder = 0 AND LOWER(TRIM(p.name)) = LOWER(TRIM(?)) LIMIT 1`)
    .get(name) as Row | undefined
  return row ? mapPlaylist(row) : null
}

export function getDownloadFolderByName(name: string): Playlist | null {
  const row = getDb()
    .prepare(`${PLAY_LIST_SELECT} WHERE p.isDownloadFolder = 1 AND LOWER(TRIM(p.name)) = LOWER(TRIM(?)) LIMIT 1`)
    .get(name) as Row | undefined
  return row ? mapPlaylist(row) : null
}

export function createPlaylist(name: string, opts: { isLikedSongs?: boolean; isDownloadFolder?: boolean; spotifyPlaylistId?: string | null; coverArtUrl?: string | null } = {}): number {
  const res = getDb()
    .prepare(
      `INSERT INTO playlists (name, isLikedSongs, isDownloadFolder, spotifyPlaylistId, coverArtUrl, lastPlayedTimestamp)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      name,
      opts.isLikedSongs ? 1 : 0,
      opts.isDownloadFolder ? 1 : 0,
      opts.spotifyPlaylistId ?? null,
      opts.coverArtUrl ?? null,
      Date.now()
    )
  return Number(res.lastInsertRowid)
}

export function ensureDownloadFolder(name: string): number {
  const existing = getDownloadFolderByName(name)
  if (existing) return existing.id
  return createPlaylist(name, { isDownloadFolder: true })
}

export function renamePlaylist(id: number, name: string): void {
  getDb().prepare('UPDATE playlists SET name = ? WHERE id = ?').run(name, id)
}

export function updatePlaylistDetails(id: number, name: string, customCoverUri: string | null): void {
  getDb().prepare('UPDATE playlists SET name = ?, customCoverUri = ? WHERE id = ?').run(name, customCoverUri, id)
}

export function updatePlaylistCustomCover(id: number, customCoverUri: string | null): void {
  getDb().prepare('UPDATE playlists SET customCoverUri = ? WHERE id = ?').run(customCoverUri, id)
}

export function updatePlaylistCover(id: number, coverArtUrl: string | null): void {
  getDb().prepare('UPDATE playlists SET coverArtUrl = ? WHERE id = ?').run(coverArtUrl, id)
}

export function updatePlaylistSync(id: number, state: string, progress: number, total: number): void {
  getDb().prepare('UPDATE playlists SET syncState = ?, syncProgress = ?, syncTotal = ? WHERE id = ?').run(state, progress, total, id)
}

export function deletePlaylist(id: number): void {
  getDb().prepare('DELETE FROM playlists WHERE id = ?').run(id)
}

export function touchPlaylistPlayed(id: number, ts: number = Date.now()): void {
  getDb().prepare('UPDATE playlists SET lastPlayedTimestamp = ? WHERE id = ?').run(ts, id)
}

export function updateTrackCount(playlistId: number): void {
  getDb()
    .prepare('UPDATE playlists SET trackCount = (SELECT COUNT(*) FROM playlist_tracks WHERE playlistId = ?) WHERE id = ?')
    .run(playlistId, playlistId)
}

export function listTracks(playlistId: number): PlaylistTrack[] {
  const rows = getDb()
    .prepare('SELECT * FROM playlist_tracks WHERE playlistId = ? ORDER BY sourcePosition, timestamp, id')
    .all(playlistId) as Row[]
  return rows.map(mapTrack)
}

export function listTracksByIds(ids: number[]): PlaylistTrack[] {
  if (ids.length === 0) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = getDb()
    .prepare(`SELECT * FROM playlist_tracks WHERE id IN (${placeholders})`)
    .all(...ids) as Row[]
  return rows.map(mapTrack)
}

export function countTracks(playlistId: number): number {
  const row = getDb().prepare('SELECT COUNT(*) AS c FROM playlist_tracks WHERE playlistId = ?').get(playlistId) as Row
  return Number(row.c ?? 0)
}

export function isTrackInPlaylist(playlistId: number, videoId: string): boolean {
  const row = getDb()
    .prepare('SELECT 1 AS x FROM playlist_tracks WHERE playlistId = ? AND videoId = ? LIMIT 1')
    .get(playlistId, videoId) as Row | undefined
  return !!row
}

export function addTrack(
  playlistId: number,
  track: { videoId: string; title: string; artist: string; thumbnailUrl?: string | null; durationSec?: number | null; occurrence?: number; sourcePosition?: number | null; recordingLanguage?: string | null },
  silent: boolean = false
): number {
  if (!silent && isTrackInPlaylist(playlistId, track.videoId)) return -1
  let position = track.sourcePosition
  if (position == null) {
    const row = getDb()
      .prepare('SELECT COALESCE(MAX(sourcePosition), 0) AS m FROM playlist_tracks WHERE playlistId = ? AND sourcePosition < 2147483647')
      .get(playlistId) as Row
    position = Number(row.m ?? 0) + 1
  }
  const res = getDb()
    .prepare(
      `INSERT OR IGNORE INTO playlist_tracks
        (playlistId, videoId, title, artist, thumbnailUrl, timestamp, occurrence, sourcePosition, recordingLanguage, durationSec)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      playlistId,
      track.videoId,
      track.title,
      track.artist,
      track.thumbnailUrl ?? '',
      Date.now(),
      track.occurrence ?? 0,
      position,
      track.recordingLanguage ?? null,
      track.durationSec ?? null
    )
  updateTrackCount(playlistId)
  return Number(res.lastInsertRowid)
}

export function addTracks(
  playlistId: number,
  tracks: { videoId: string; title: string; artist: string; thumbnailUrl?: string | null; durationSec?: number | null }[]
): number {
  const db = getDb()
  db.exec('BEGIN')
  let added = 0
  try {
    tracks.forEach((track, index) => {
      const res = db
        .prepare(
          `INSERT OR IGNORE INTO playlist_tracks
            (playlistId, videoId, title, artist, thumbnailUrl, timestamp, occurrence, sourcePosition, durationSec)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(playlistId, track.videoId, track.title, track.artist, track.thumbnailUrl ?? '', Date.now(), index, track.durationSec ?? null)
      if (Number(res.changes) > 0) added++
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  updateTrackCount(playlistId)
  return added
}

export function removeTrack(playlistId: number, videoId: string, occurrenceId?: number | null): void {
  if (occurrenceId != null) {
    getDb().prepare('DELETE FROM playlist_tracks WHERE id = ?').run(occurrenceId)
  } else {
    getDb()
      .prepare(
        `DELETE FROM playlist_tracks WHERE id = (SELECT id FROM playlist_tracks WHERE playlistId = ? AND videoId = ?
         ORDER BY sourcePosition, timestamp, id LIMIT 1)`
      )
      .run(playlistId, videoId)
  }
  updateTrackCount(playlistId)
}

export function removeTrackById(trackId: number): void {
  const row = getDb().prepare('SELECT playlistId FROM playlist_tracks WHERE id = ?').get(trackId) as Row | undefined
  getDb().prepare('DELETE FROM playlist_tracks WHERE id = ?').run(trackId)
  if (row) updateTrackCount(Number(row.playlistId))
}

export function clearTracks(playlistId: number): void {
  getDb().prepare('DELETE FROM playlist_tracks WHERE playlistId = ?').run(playlistId)
  updateTrackCount(playlistId)
}

export function likedVideoIds(): string[] {
  const rows = getDb()
    .prepare(
      `SELECT videoId FROM playlist_tracks WHERE playlistId = (SELECT id FROM playlists WHERE isLikedSongs = 1 LIMIT 1)`
    )
    .all() as Row[]
  return rows.map((r) => String(r.videoId))
}

export function isLiked(videoId: string): boolean {
  const row = getDb()
    .prepare(
      `SELECT 1 AS x FROM playlist_tracks WHERE videoId = ? AND playlistId = (SELECT id FROM playlists WHERE isLikedSongs = 1 LIMIT 1) LIMIT 1`
    )
    .get(videoId) as Row | undefined
  return !!row
}

export function setLiked(videoId: string, title: string, artist: string, thumbnailUrl: string | null | undefined, liked: boolean): boolean {
  const likedId = ensureLikedSongs()
  if (liked) {
    if (isTrackInPlaylist(likedId, videoId)) return true
    addTrack(likedId, { videoId, title, artist, thumbnailUrl: thumbnailUrl ?? '' })
    return true
  }
  getDb().prepare('DELETE FROM playlist_tracks WHERE playlistId = ? AND videoId = ?').run(likedId, videoId)
  updateTrackCount(likedId)
  return false
}

export function isLocalId(videoId: string): boolean {
  return videoId.startsWith('local:') || videoId.startsWith('content:') || videoId.startsWith('file:') || videoId.startsWith('/')
}

export { LOCAL_PREFIXES }
