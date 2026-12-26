import { getDb } from '../connection'
import type { DbStats, DownloadRecord, HistoryRecord, SearchHistoryRecord } from '../../../shared/types'

type Row = Record<string, unknown>

// ── Downloads ────────────────────────────────────────────────────────────────

function mapDownload(r: Row): DownloadRecord {
  return {
    videoId: String(r.videoId),
    title: String(r.title ?? ''),
    artist: String(r.artist ?? ''),
    thumbnailUrl: String(r.thumbnailUrl ?? ''),
    localArtworkPath: (r.localArtworkPath as string | null) ?? null,
    localFilePath: (r.localFilePath as string | null) ?? null,
    progress: Number(r.progress ?? 0),
    status: String(r.status ?? 'PENDING') as DownloadRecord['status'],
    addedAt: Number(r.addedAt ?? 0)
  }
}

export function listDownloads(): DownloadRecord[] {
  const rows = getDb().prepare('SELECT * FROM downloads ORDER BY addedAt DESC').all() as Row[]
  return rows.map(mapDownload)
}

export function getDownload(videoId: string): DownloadRecord | null {
  const row = getDb().prepare('SELECT * FROM downloads WHERE videoId = ? LIMIT 1').get(videoId) as Row | undefined
  return row ? mapDownload(row) : null
}

export function upsertDownload(d: DownloadRecord): void {
  getDb()
    .prepare(
      `INSERT INTO downloads (videoId, title, artist, thumbnailUrl, localArtworkPath, localFilePath, progress, status, addedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(videoId) DO UPDATE SET
         title = excluded.title, artist = excluded.artist, thumbnailUrl = excluded.thumbnailUrl,
         localArtworkPath = excluded.localArtworkPath, localFilePath = excluded.localFilePath,
         progress = excluded.progress, status = excluded.status`
    )
    .run(d.videoId, d.title, d.artist, d.thumbnailUrl, d.localArtworkPath, d.localFilePath, d.progress, d.status, d.addedAt || Date.now())
}

export function updateDownloadProgress(videoId: string, progress: number, status: string): void {
  getDb().prepare('UPDATE downloads SET progress = ?, status = ? WHERE videoId = ?').run(progress, status, videoId)
}

export function markDownloadCompleted(
  videoId: string,
  localFilePath: string,
  localArtworkPath: string | null,
  title?: string,
  artist?: string,
  thumbnailUrl?: string
): void {
  getDb()
    .prepare(
      `UPDATE downloads SET localFilePath = ?, localArtworkPath = ?, status = 'COMPLETED', progress = 1.0,
         title = COALESCE(?, title), artist = COALESCE(?, artist),
         thumbnailUrl = COALESCE(NULLIF(?, ''), thumbnailUrl)
       WHERE videoId = ?`
    )
    .run(localFilePath, localArtworkPath, title ?? null, artist ?? null, thumbnailUrl ?? '', videoId)
}

export function markDownloadFailed(videoId: string): void {
  getDb().prepare("UPDATE downloads SET status = 'FAILED', progress = 0 WHERE videoId = ?").run(videoId)
}

export function deleteDownload(videoId: string): void {
  getDb().prepare('DELETE FROM downloads WHERE videoId = ?').run(videoId)
}

// ── History ──────────────────────────────────────────────────────────────────

function mapHistory(r: Row): HistoryRecord {
  return {
    videoId: String(r.videoId),
    title: String(r.title ?? ''),
    uploader: String(r.uploader ?? ''),
    thumbnailUrl: String(r.thumbnailUrl ?? ''),
    timestampMs: Number(r.timestampMs ?? 0),
    timestampStr: String(r.timestampStr ?? ''),
    playCount: Number(r.playCount ?? 1),
    lastSource: String(r.lastSource ?? 'home')
  }
}

export function listHistory(limit: number = 200): HistoryRecord[] {
  const rows = getDb().prepare('SELECT * FROM history ORDER BY timestampMs DESC LIMIT ?').all(limit) as Row[]
  return rows.map(mapHistory)
}

export function recordPlay(entry: Omit<HistoryRecord, 'playCount'> & { playCount?: number }): void {
  const existing = getDb().prepare('SELECT playCount FROM history WHERE videoId = ?').get(entry.videoId) as Row | undefined
  const playCount = existing ? Number(existing.playCount ?? 0) + 1 : (entry.playCount ?? 1)
  getDb()
    .prepare(
      `INSERT INTO history (videoId, title, uploader, thumbnailUrl, timestampMs, timestampStr, playCount, lastSource)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(videoId) DO UPDATE SET title = excluded.title, uploader = excluded.uploader,
         thumbnailUrl = excluded.thumbnailUrl, timestampMs = excluded.timestampMs,
         timestampStr = excluded.timestampStr, playCount = excluded.playCount, lastSource = excluded.lastSource`
    )
    .run(entry.videoId, entry.title, entry.uploader, entry.thumbnailUrl, entry.timestampMs, entry.timestampStr, playCount, entry.lastSource ?? 'home')
}

export function clearHistory(): void {
  getDb().prepare('DELETE FROM history').run()
}

// ── Search history ─────────────────────────────────────────────────────────

function mapSearchHistory(r: Row): SearchHistoryRecord {
  return {
    videoId: String(r.videoId),
    title: String(r.title ?? ''),
    uploader: String(r.uploader ?? ''),
    thumbnailUrl: String(r.thumbnailUrl ?? ''),
    timestampMs: Number(r.timestampMs ?? 0)
  }
}

export function listSearchHistory(limit: number = 20): SearchHistoryRecord[] {
  const rows = getDb().prepare('SELECT * FROM search_history ORDER BY timestampMs DESC LIMIT ?').all(limit) as Row[]
  return rows.map(mapSearchHistory)
}

export function addSearchHistory(entry: Omit<SearchHistoryRecord, 'timestampMs'> & { timestampMs?: number }): void {
  getDb()
    .prepare(
      `INSERT INTO search_history (videoId, title, uploader, thumbnailUrl, timestampMs) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(videoId) DO UPDATE SET title = excluded.title, uploader = excluded.uploader,
         thumbnailUrl = excluded.thumbnailUrl, timestampMs = excluded.timestampMs`
    )
    .run(entry.videoId, entry.title, entry.uploader, entry.thumbnailUrl, entry.timestampMs ?? Date.now())
}

export function removeSearchHistory(videoId: string): void {
  getDb().prepare('DELETE FROM search_history WHERE videoId = ?').run(videoId)
}

export function clearSearchHistory(): void {
  getDb().prepare('DELETE FROM search_history').run()
}

// ── Cache tables ────────────────────────────────────────────────────────────

export function cacheGet(table: 'lyrics_cache' | 'stream_cache', key: string): string | null {
  const row = getDb().prepare(`SELECT payload FROM ${table} WHERE key = ?`).get(key) as Row | undefined
  return row ? String(row.payload) : null
}

export function cacheSet(table: 'lyrics_cache' | 'stream_cache', key: string, payload: string, source: string = ''): void {
  getDb()
    .prepare(
      `INSERT INTO ${table} (key, ${table === 'lyrics_cache' ? 'source, ' : ''}payload, updatedAt) VALUES (?, ${table === 'lyrics_cache' ? '?, ' : ''}?, ?)
       ON CONFLICT(key) DO UPDATE SET ${table === 'lyrics_cache' ? 'source = excluded.source, ' : ''}payload = excluded.payload, updatedAt = excluded.updatedAt`
    )
    .run(...(table === 'lyrics_cache' ? [key, source, payload, Date.now()] : [key, payload, Date.now()]))
}

// ── Home shelves ───────────────────────────────────────────────────────────

export function replaceHomeShelves(shelves: { id: string; title: string; subtitle: string; tracks: { videoId: string; title: string; artist: string; thumbnailUrl: string; durationSeconds: number; isOfficial: boolean; type: string; browseId: string | null }[] }[]): void {
  const db = getDb()
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM home_shelves')
    db.exec('DELETE FROM home_tracks')
    shelves.forEach((shelf, sIdx) => {
      db.prepare('INSERT INTO home_shelves (id, title, subtitle, displayOrder) VALUES (?, ?, ?, ?)').run(shelf.id, shelf.title, shelf.subtitle, sIdx)
      shelf.tracks.forEach((t, tIdx) => {
        db.prepare(
          `INSERT OR REPLACE INTO home_tracks (videoId, shelfId, title, artist, thumbnailUrl, durationSeconds, isOfficial, type, browseId, displayOrder)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(t.videoId, shelf.id, t.title, t.artist, t.thumbnailUrl, t.durationSeconds, t.isOfficial ? 1 : 0, t.type, t.browseId, tIdx)
      })
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function loadHomeShelves(): { id: string; title: string; subtitle: string; tracks: { videoId: string; title: string; artist: string; thumbnailUrl: string; durationSeconds: number; isOfficial: boolean; type: string; browseId: string | null }[] }[] {
  const shelves = getDb().prepare('SELECT * FROM home_shelves ORDER BY displayOrder').all() as Row[]
  const tracks = getDb().prepare('SELECT * FROM home_tracks ORDER BY displayOrder').all() as Row[]
  return shelves.map((s) => ({
    id: String(s.id),
    title: String(s.title),
    subtitle: String(s.subtitle ?? ''),
    tracks: tracks
      .filter((t) => t.shelfId === s.id)
      .map((t) => ({
        videoId: String(t.videoId),
        title: String(t.title),
        artist: String(t.artist),
        thumbnailUrl: String(t.thumbnailUrl ?? ''),
        durationSeconds: Number(t.durationSeconds ?? 0),
        isOfficial: Number(t.isOfficial ?? 0) === 1,
        type: String(t.type ?? 'song'),
        browseId: (t.browseId as string | null) ?? null
      }))
  }))
}

// ── Stats ──────────────────────────────────────────────────────────────────

export function dbStats(): DbStats {
  const count = (t: string) => Number((getDb().prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as Row).c ?? 0)
  return {
    playlists: count('playlists'),
    playlistTracks: count('playlist_tracks'),
    downloads: count('downloads'),
    history: count('history'),
    searchHistory: count('search_history'),
    localTracks: count('local_tracks'),
    homeShelves: count('home_shelves'),
    lyricsCache: count('lyrics_cache')
  }
}
