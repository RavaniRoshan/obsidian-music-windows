/**
 * Port of Android core/data/AppDataBackupManager.kt (JSON schema version 1).
 * Export and import are interoperable with the Android app's "Export Data (JSON)" /
 * "Import Data (JSON)" files.
 */
import { getDb } from '../db/connection'
import { loadHomeShelves, replaceHomeShelves, listHistory, listSearchHistory } from '../db/repositories/misc'
import { addTracks, createPlaylist, ensureLikedSongs, getLikedSongsPlaylist, listPlaylists, listTracks, updateTrackCount } from '../db/repositories/playlists'
import { log } from '../logging/logger'
import type { BackupImportSummary } from '../../shared/downloads'

const TAG = 'BackupManager'

export function isLocalVideoId(videoId: string): boolean {
  return videoId.startsWith('content:') || videoId.startsWith('file:') || videoId.startsWith('/') || videoId.startsWith('local:')
}

export function exportBackupJson(): string {
  const history = listHistory(1_000_000).map((h) => ({
    videoId: h.videoId,
    title: h.title,
    uploader: h.uploader,
    thumbnailUrl: h.thumbnailUrl,
    timestampMs: h.timestampMs,
    timestampStr: h.timestampStr,
    playCount: h.playCount,
    lastSource: h.lastSource
  }))
  const searchHistory = listSearchHistory(1_000_000).map((s) => ({
    videoId: s.videoId,
    title: s.title,
    uploader: s.uploader,
    thumbnailUrl: s.thumbnailUrl,
    timestampMs: s.timestampMs
  }))
  const shelves = loadHomeShelves()
  const homeShelves = shelves.map((s, i) => ({ id: s.id, title: s.title, displayOrder: i }))
  const homeTracks = shelves.flatMap((s) =>
    s.tracks.map((t, i) => ({
      videoId: t.videoId,
      shelfId: s.id,
      title: t.title,
      artist: t.artist,
      thumbnailUrl: t.thumbnailUrl,
      durationSeconds: t.durationSeconds,
      isOfficial: t.isOfficial,
      type: t.type,
      displayOrder: i
    }))
  )
  const playlists = listPlaylists()
    .filter((p) => !p.isDownloadFolder)
    .map((p) => ({
      name: p.name,
      isLikedSongs: p.isLikedSongs,
      spotifyPlaylistId: p.spotifyPlaylistId,
      coverArtUrl: p.coverArtUrl,
      customCoverUri: p.customCoverUri,
      tracks: listTracks(p.id)
        .filter((t) => !isLocalVideoId(t.videoId))
        .map((t) => ({
          videoId: t.videoId,
          title: t.title,
          artist: t.artist,
          thumbnailUrl: t.thumbnailUrl,
          timestamp: t.timestamp,
          occurrence: t.occurrence,
          recordingLanguage: t.recordingLanguage,
          sourcePosition: t.sourcePosition
        }))
    }))
  return JSON.stringify(
    {
      version: 1,
      exportedAt: Date.now(),
      appName: 'Obsidian',
      history,
      searchHistory,
      homeShelves,
      homeTracks,
      playlists
    },
    null,
    2
  )
}

export type { BackupImportSummary } from '../../shared/downloads'

export function importBackupJson(jsonStr: string): BackupImportSummary {
  let root: Record<string, any>
  try {
    root = JSON.parse(jsonStr) as Record<string, any>
  } catch {
    throw new Error('That file is not valid JSON')
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    throw new Error('That JSON is not an Obsidian backup file')
  }
  if (!('history' in root) && !('playlists' in root) && !('searchHistory' in root) && !('homeShelves' in root)) {
    throw new Error('That JSON does not look like an Obsidian backup (no history, playlists, searchHistory or homeShelves)')
  }
  const db = getDb()
  const summary: BackupImportSummary = { history: 0, searchHistory: 0, playlists: 0, tracks: 0, homeShelves: 0 }

  if (Array.isArray(root.history)) {
    const stmt = db.prepare(
      `INSERT INTO history (videoId, title, uploader, thumbnailUrl, timestampMs, timestampStr, playCount, lastSource)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(videoId) DO UPDATE SET title = excluded.title, uploader = excluded.uploader,
         thumbnailUrl = excluded.thumbnailUrl, timestampMs = excluded.timestampMs,
         timestampStr = excluded.timestampStr, playCount = excluded.playCount, lastSource = excluded.lastSource`
    )
    for (const obj of root.history as Record<string, any>[]) {
      if (!obj?.videoId) continue
      stmt.run(
        String(obj.videoId),
        String(obj.title ?? ''),
        String(obj.uploader ?? ''),
        String(obj.thumbnailUrl ?? ''),
        Number(obj.timestampMs ?? Date.now()),
        String(obj.timestampStr ?? ''),
        Number(obj.playCount ?? 1),
        String(obj.lastSource ?? 'home')
      )
      summary.history++
    }
  }

  if (Array.isArray(root.searchHistory)) {
    const stmt = db.prepare(
      `INSERT INTO search_history (videoId, title, uploader, thumbnailUrl, timestampMs)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(videoId) DO UPDATE SET title = excluded.title, uploader = excluded.uploader,
         thumbnailUrl = excluded.thumbnailUrl, timestampMs = excluded.timestampMs`
    )
    for (const obj of root.searchHistory as Record<string, any>[]) {
      if (!obj?.videoId) continue
      stmt.run(String(obj.videoId), String(obj.title ?? ''), String(obj.uploader ?? ''), String(obj.thumbnailUrl ?? ''), Number(obj.timestampMs ?? Date.now()))
      summary.searchHistory++
    }
  }

  if (Array.isArray(root.homeShelves) && Array.isArray(root.homeTracks)) {
    const shelfList = root.homeShelves as Record<string, any>[]
    const trackList = root.homeTracks as Record<string, any>[]
    if (shelfList.length > 0) {
      const shelves = shelfList.map((s) => ({
        id: String(s.id),
        title: String(s.title ?? ''),
        subtitle: String(s.subtitle ?? ''),
        tracks: trackList
          .filter((t) => String(t.shelfId) === String(s.id))
          .map((t) => ({
            videoId: String(t.videoId ?? t.id ?? ''),
            title: String(t.title ?? ''),
            artist: String(t.artist ?? t.uploader ?? ''),
            thumbnailUrl: String(t.thumbnailUrl ?? ''),
            durationSeconds: Number(t.durationSeconds ?? 0),
            isOfficial: t.isOfficial === true,
            type: String(t.type ?? 'SONG'),
            browseId: null
          }))
      }))
      replaceHomeShelves(shelves)
      summary.homeShelves = shelves.length
    }
  }

  if (Array.isArray(root.playlists)) {
    for (const pObj of root.playlists as Record<string, any>[]) {
      const pName = String(pObj?.name ?? '').trim()
      if (!pName) continue
      const isLikedSongs = pObj.isLikedSongs === true
      const spotifyId = String(pObj.spotifyPlaylistId ?? '').trim() || null
      const coverArtUrl = String(pObj.coverArtUrl ?? '').trim() || null
      const customCoverUri = String(pObj.customCoverUri ?? '').trim() || null

      let targetId: number
      if (isLikedSongs) {
        targetId = ensureLikedSongs()
      } else {
        const existing = listPlaylists().find((p) => (spotifyId ? p.spotifyPlaylistId === spotifyId : p.name.trim().toLowerCase() === pName.toLowerCase()))
        if (existing) targetId = existing.id
        else targetId = createPlaylist(pName, { spotifyPlaylistId: spotifyId, coverArtUrl })
      }
      if (customCoverUri) {
        db.prepare('UPDATE playlists SET customCoverUri = ? WHERE id = ?').run(customCoverUri, targetId)
      }
      if (Array.isArray(pObj.tracks)) {
        const incoming = (pObj.tracks as Record<string, any>[])
          .filter((t) => {
            const vid = String(t?.videoId ?? '')
            return vid.trim() !== '' && !isLocalVideoId(vid)
          })
          .map((t) => ({
            videoId: String(t.videoId),
            title: String(t.title ?? ''),
            artist: String(t.artist ?? ''),
            thumbnailUrl: String(t.thumbnailUrl ?? ''),
            durationSec: typeof t.durationSec === 'number' ? t.durationSec : null
          }))
        if (incoming.length > 0) {
          const added = addTracks(targetId, incoming)
          summary.tracks += incoming.length
          if (added === 0) updateTrackCount(targetId)
        }
      }
      summary.playlists++
    }
  }

  log.info(TAG, `Backup restored: ${JSON.stringify(summary)}`)
  return summary
}

export function likedSongsIdOrNull(): number | null {
  return getLikedSongsPlaylist()?.id ?? null
}
