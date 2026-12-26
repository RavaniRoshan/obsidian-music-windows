import type { YouTubeImportResult } from '../../shared/downloads'
import { log } from '../logging/logger'
import { getPlaylist as getYouTubePlaylist, getYouTubeVideoTrack } from '../sources/youtube/YouTubeMusicClient'
import { addTracks, createPlaylist, listPlaylists, listTracks, updatePlaylistCover } from '../db/repositories/playlists'
import { getDb } from '../db/connection'

const TAG = 'YouTubeImporter'

export interface YouTubeInputTarget {
  kind: 'playlist' | 'video'
  id: string
  url: string
}

const PLAYLIST_ID_REGEX = /^(?:PL|LL|WL|FL|OLAK5uy_|RD|UU|VLPL)[A-Za-z0-9_-]{10,}$/
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/

/** Parses a YouTube / YouTube Music playlist, album or song link (or raw id). */
export function parseYouTubeInput(raw: string): YouTubeInputTarget | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return null
  if (PLAYLIST_ID_REGEX.test(trimmed)) {
    const id = trimmed.startsWith('VL') ? trimmed.slice(2) : trimmed
    return { kind: 'playlist', id, url: `https://www.youtube.com/playlist?list=${id}` }
  }
  if (VIDEO_ID_REGEX.test(trimmed)) {
    return { kind: 'video', id: trimmed, url: `https://www.youtube.com/watch?v=${trimmed}` }
  }
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (!(host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com'))) return null

  const listParam = url.searchParams.get('list')
  const playlistPath = /^\/playlist\/([A-Za-z0-9_-]+)/.exec(url.pathname)?.[1]
  const playlistId = (listParam ?? playlistPath ?? '').trim()
  if (playlistId && /^[A-Za-z0-9_-]{10,}$/.test(playlistId)) {
    const id = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
    return { kind: 'playlist', id, url: `https://www.youtube.com/playlist?list=${id}` }
  }
  const v = url.searchParams.get('v')
  const shorts = /^\/shorts\/([A-Za-z0-9_-]{11})/.exec(url.pathname)?.[1]
  const beId = host === 'youtu.be' ? url.pathname.split('/').filter(Boolean)[0] : null
  const videoId = [v, shorts, beId].find((x) => x && VIDEO_ID_REGEX.test(x)) ?? null
  if (videoId) {
    return { kind: 'video', id: videoId, url: `https://www.youtube.com/watch?v=${videoId}` }
  }
  return null
}

export type { YouTubeImportResult, YouTubePlaylistImportResult, YouTubeVideoImportResult } from '../../shared/downloads'

function findPlaylistBySourceTag(tag: string): number | null {
  const row = getDb().prepare('SELECT id FROM playlists WHERE isDownloadFolder = 0 AND spotifyPlaylistId = ? LIMIT 1').get(tag) as { id?: number } | undefined
  return row?.id != null ? Number(row.id) : null
}

/** Imports a YouTube playlist / album (or returns track details for a single video link). */
export async function importYouTubeLink(rawInput: string): Promise<YouTubeImportResult> {
  const target = parseYouTubeInput(rawInput)
  if (!target) throw new Error('Could not extract a valid YouTube or YouTube Music link')

  if (target.kind === 'video') {
    const track = await getYouTubeVideoTrack(target.id)
    if (!track) throw new Error('Could not load details for that YouTube video')
    return { kind: 'video', track }
  }

  log.info(TAG, `Importing YouTube playlist ${target.id}`)
  const pl = await getYouTubePlaylist(target.id)
  const tracks = pl.tracks.filter((t) => t.type === 'song' || t.type === 'video' || !t.type)
  if (tracks.length === 0) throw new Error('That YouTube playlist has no playable tracks')

  const tag = `yt:${target.id}`
  let playlistId = findPlaylistBySourceTag(tag)
  const name = (pl.title || 'YouTube Playlist').trim()
  if (playlistId == null) {
    playlistId = createPlaylist(name, { spotifyPlaylistId: tag, coverArtUrl: pl.thumbnailUrl ?? null })
  }
  const before = listTracks(playlistId).length
  const added = addTracks(
    playlistId,
    tracks.map((t) => ({ videoId: t.videoId, title: t.title, artist: t.artist, thumbnailUrl: t.thumbnailUrl ?? '', durationSec: t.durationSec ?? null }))
  )
  if (pl.thumbnailUrl) updatePlaylistCover(playlistId, pl.thumbnailUrl)
  const total = listTracks(playlistId).length
  log.info(TAG, `Imported "${name}": ${tracks.length} tracks (${added} new, ${before} existing)`)
  return { kind: 'playlist', playlistId, name, total, added }
}

export { listPlaylists }
