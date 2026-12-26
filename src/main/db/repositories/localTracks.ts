import { getDb } from '../connection'
import type { LocalFolder, LocalTrack } from '../../../shared/types'

type Row = Record<string, unknown>

function mapLocalTrack(r: Row): LocalTrack {
  return {
    id: String(r.id),
    path: String(r.path),
    title: String(r.title),
    artist: String(r.artist),
    album: (r.album as string | null) ?? null,
    albumArtist: (r.albumArtist as string | null) ?? null,
    durationSec: r.durationSec == null ? null : Number(r.durationSec),
    trackNo: r.trackNo == null ? null : Number(r.trackNo),
    discNo: r.discNo == null ? null : Number(r.discNo),
    year: (r.year as string | null) ?? null,
    genre: (r.genre as string | null) ?? null,
    artworkPath: (r.artworkPath as string | null) ?? null,
    fileSize: Number(r.fileSize ?? 0),
    mtimeMs: Number(r.mtimeMs ?? 0),
    addedAt: Number(r.addedAt ?? 0)
  }
}

export function listLocalTracks(): LocalTrack[] {
  const rows = getDb().prepare('SELECT * FROM local_tracks ORDER BY artist, album, trackNo, title').all() as Row[]
  return rows.map(mapLocalTrack)
}

export function getLocalTrack(id: string): LocalTrack | null {
  const row = getDb().prepare('SELECT * FROM local_tracks WHERE id = ? LIMIT 1').get(id) as Row | undefined
  return row ? mapLocalTrack(row) : null
}

export function getLocalTrackByPath(path: string): LocalTrack | null {
  const row = getDb().prepare('SELECT * FROM local_tracks WHERE path = ? LIMIT 1').get(path) as Row | undefined
  return row ? mapLocalTrack(row) : null
}

export function upsertLocalTrack(t: Omit<LocalTrack, 'addedAt'> & { addedAt?: number }): void {
  getDb()
    .prepare(
      `INSERT INTO local_tracks (id, path, title, artist, album, albumArtist, durationSec, trackNo, discNo, year, genre, artworkPath, fileSize, mtimeMs, addedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         path = excluded.path, title = excluded.title, artist = excluded.artist, album = excluded.album,
         albumArtist = excluded.albumArtist, durationSec = excluded.durationSec, trackNo = excluded.trackNo,
         discNo = excluded.discNo, year = excluded.year, genre = excluded.genre, artworkPath = excluded.artworkPath,
         fileSize = excluded.fileSize, mtimeMs = excluded.mtimeMs`
    )
    .run(
      t.id,
      t.path,
      t.title,
      t.artist,
      t.album,
      t.albumArtist,
      t.durationSec,
      t.trackNo,
      t.discNo,
      t.year,
      t.genre,
      t.artworkPath,
      t.fileSize,
      t.mtimeMs,
      t.addedAt ?? Date.now()
    )
}

export function deleteLocalTracksNotUnder(folders: string[]): number {
  if (folders.length === 0) {
    const res = getDb().prepare('DELETE FROM local_tracks').run()
    return Number(res.changes)
  }
  const all = getDb().prepare('SELECT path FROM local_tracks').all() as Row[]
  const norm = (p: string) => p.toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')
  const roots = folders.map(norm)
  let removed = 0
  for (const row of all) {
    const p = norm(String(row.path))
    const keep = roots.some((root) => p === root || p.startsWith(root + '/'))
    if (!keep) {
      getDb().prepare('DELETE FROM local_tracks WHERE path = ?').run(String(row.path))
      removed++
    }
  }
  return removed
}

export function listLocalFolders(): LocalFolder[] {
  const rows = getDb().prepare('SELECT * FROM local_folders ORDER BY addedAt').all() as Row[]
  const counts = getDb().prepare('SELECT path, COUNT(*) AS c FROM local_tracks GROUP BY path').all() as Row[]
  const norm = (p: string) => p.toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')
  return rows.map((r) => {
    const root = norm(String(r.path))
    const trackCount = counts.filter((c) => norm(String(c.path)).startsWith(root + '/') || norm(String(c.path)) === root).reduce((a, c) => a + Number(c.c ?? 0), 0)
    return {
      path: String(r.path),
      addedAt: Number(r.addedAt ?? 0),
      lastScanAt: r.lastScanAt == null ? null : Number(r.lastScanAt),
      trackCount
    }
  })
}

export function addLocalFolder(path: string): void {
  getDb()
    .prepare('INSERT OR IGNORE INTO local_folders (path, addedAt, lastScanAt) VALUES (?, ?, NULL)')
    .run(path, Date.now())
}

export function removeLocalFolder(path: string): void {
  getDb().prepare('DELETE FROM local_folders WHERE path = ?').run(path)
}

export function markFolderScanned(path: string): void {
  getDb().prepare('UPDATE local_folders SET lastScanAt = ? WHERE path = ?').run(Date.now(), path)
}
