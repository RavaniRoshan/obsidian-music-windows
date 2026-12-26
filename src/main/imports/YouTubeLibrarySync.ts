/**
 * Port of the YouTube Music library sync from Android:
 * - MusicService.getUserLikedSongs (browse `FEmusic_liked_videos`, fallback `VLLM`)
 * - MusicService.getUserPlaylists (browse `FEmusic_library_landing`, fallback `FEmusic_liked_playlists`)
 * - YouTubePlaylistRepository.syncLikedSongs / syncUserYouTubePlaylists / syncAllAfterLogin
 */
import type { Track } from '../../shared/types'
import type { YouTubeSyncResult } from '../../shared/account'

export type { YouTubeSyncResult }
import { getActiveCookie, hasValidSessionCookie } from '../account/YouTubeAccountManager'
import { log } from '../logging/logger'
import { isDataRemovalInProgress } from '../data/dataLifecycle'
import { getInnertube, getPlaylist as getYouTubePlaylist, normalizeItem } from '../sources/youtube/YouTubeMusicClient'
import { addTracks, clearTracks, createPlaylist, ensureLikedSongs, listPlaylists, updatePlaylistCover } from '../db/repositories/playlists'

const TAG = 'YouTubeLibrarySync'

export const LIKED_SYNC_COOLDOWN_MS = 2 * 60_000
export const PLAYLIST_SYNC_COOLDOWN_MS = 3 * 60_000

export interface BrowseWalkResult {
  items: Record<string, any>[]
  continuations: string[]
}

const SKIP_KEYS = new Set([
  'actions', 'endpoint', 'on_tap', 'menu', 'thumbnail', 'thumbnail_overlay', 'badges', 'buttons',
  'author', 'album', 'artists', 'flex_columns', 'fixed_columns', 'overlay', 'header', 'background', 'page'
])

/**
 * Walks a parsed youtubei.js response and collects MusicResponsiveListItem / MusicTwoRowItem
 * nodes plus any continuation tokens. Skips back-reference-heavy keys (endpoints, menus, ...).
 */
export function collectMusicNodes(root: unknown, maxDepth: number = 12): BrowseWalkResult {
  const items: Record<string, any>[] = []
  const continuations: string[] = []
  const seen = new Set<unknown>()
  const walk = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > maxDepth) return
    if (seen.has(node)) return
    seen.add(node)
    if (Array.isArray(node)) {
      for (const entry of node) walk(entry, depth + 1)
      return
    }
    const obj = node as Record<string, any>
    const type = obj.type
    if (type === 'MusicResponsiveListItem' || type === 'MusicTwoRowItem') {
      items.push(obj)
      return
    }
    if (typeof obj.continuation === 'string' && obj.continuation.length > 0) {
      continuations.push(obj.continuation)
    }
    for (const key of Object.keys(obj)) {
      if (SKIP_KEYS.has(key)) continue
      const value = obj[key]
      if (value && typeof value === 'object') walk(value, depth + 1)
    }
  }
  try {
    walk(root, 0)
  } catch {
    // cycle guard: stop walking on unexpected proxies
  }
  return { items, continuations }
}

/** Fetches every page of a YouTube Music browse id (e.g. FEmusic_liked_videos). */
export async function browseAllMusicPages(browseId: string, maxPages: number = 30): Promise<Record<string, any>[]> {
  const yt = await getInnertube()
  const all: Record<string, any>[] = []
  const seenKeys = new Set<string>()
  const seenTokens = new Set<string>()
  let continuation: string | null = null
  for (let page = 0; page < maxPages; page++) {
    const res: unknown = continuation
      ? await yt.actions.execute('/browse', { continuation, client: 'YTMUSIC', parse: true })
      : await yt.actions.execute('/browse', { browseId, client: 'YTMUSIC', parse: true })
    const { items, continuations } = collectMusicNodes(res)
    for (const item of items) {
      const key = `${String(item.item_type ?? '')}:${String(item.id ?? '')}`
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      all.push(item)
    }
    const nextToken = continuations.find((c) => c !== continuation && !seenTokens.has(c))
    if (!nextToken || items.length === 0) break
    seenTokens.add(nextToken)
    continuation = nextToken
  }
  return all
}

function playableTracks(nodes: Record<string, any>[]): Track[] {
  const out: Track[] = []
  const seen = new Set<string>()
  for (const node of nodes) {
    const track = normalizeItem(node)
    if (!track) continue
    if (track.type !== 'song' && track.type !== 'video') continue
    if (!/^[A-Za-z0-9_-]{11}$/.test(track.videoId)) continue
    if (seen.has(track.videoId)) continue
    seen.add(track.videoId)
    out.push(track)
  }
  return out
}

/** Liked Songs from `FEmusic_liked_videos` (fallback: the `VLLM` liked-music playlist). */
export async function getUserLikedSongs(): Promise<Track[]> {
  const nodes = await browseAllMusicPages('FEmusic_liked_videos')
  let tracks = playableTracks(nodes)
  if (tracks.length === 0) {
    try {
      const pl = await getYouTubePlaylist('VLLM')
      tracks = playableTracks(pl.tracks as unknown as Record<string, any>[])
      if (tracks.length === 0) {
        tracks = pl.tracks.filter((t) => /^[A-Za-z0-9_-]{11}$/.test(t.videoId))
      }
    } catch (error) {
      log.debug(TAG, `VLLM fallback failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return tracks
}

const SYSTEM_PLAYLIST_IDS = new Set(['LM', 'VLLM', 'LL', 'VLLL'])

/** User playlists from `FEmusic_library_landing` (fallback `FEmusic_liked_playlists`). */
export async function getUserPlaylists(): Promise<Track[]> {
  const out: Track[] = []
  const seen = new Set<string>()
  for (const browseId of ['FEmusic_library_landing', 'FEmusic_liked_playlists']) {
    let nodes: Record<string, any>[] = []
    try {
      nodes = await browseAllMusicPages(browseId)
    } catch (error) {
      log.debug(TAG, `Browse ${browseId} failed: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    for (const node of nodes) {
      const item = normalizeItem(node)
      if (!item) continue
      const id = item.videoId
      const cleanId = id.replace(/^VL/, '')
      const looksLikePlaylist =
        item.type === 'playlist' || id.startsWith('VLPL') || id.startsWith('PL') || id.startsWith('VLOLAK') || id.startsWith('OLAK')
      if (!looksLikePlaylist) continue
      if (SYSTEM_PLAYLIST_IDS.has(cleanId.toUpperCase()) || SYSTEM_PLAYLIST_IDS.has(id.toUpperCase())) continue
      if (seen.has(cleanId)) continue
      seen.add(cleanId)
      out.push({ ...item, type: 'playlist' })
    }
    if (out.length > 0) break
  }
  return out
}

let lastSyncAt = 0

/**
 * Signs the user into their YouTube Music library: imports liked songs into Liked Songs and all
 * user playlists (created or refreshed, tagged `yt:<playlistId>`).
 */
export async function syncYouTubeLibrary(options: { force?: boolean } = {}): Promise<YouTubeSyncResult> {
  if (isDataRemovalInProgress()) throw new Error('App data is being removed')
  if (!hasValidSessionCookie() || !getActiveCookie()) {
    throw new Error('Sign in to YouTube Music first (Profile & Settings → Sign in with YouTube)')
  }
  const now = Date.now()
  if (!options.force && lastSyncAt > 0 && now - lastSyncAt < 30_000) {
    log.info(TAG, 'Skipping duplicate YouTube library sync inside cooldown')
  }
  const result: YouTubeSyncResult = {
    likedAdded: 0,
    likedTotal: 0,
    playlistsImported: 0,
    playlistsRefreshed: 0,
    playlistsFailed: 0,
    totalTracks: 0,
    errors: []
  }

  // 1) Liked Songs
  try {
    const liked = await getUserLikedSongs()
    result.likedTotal = liked.length
    if (liked.length > 0) {
      if (isDataRemovalInProgress()) throw new Error('App data is being removed')
      const likedId = ensureLikedSongs()
      result.likedAdded = addTracks(
        likedId,
        liked.map((t) => ({ videoId: t.videoId, title: t.title, artist: t.artist, thumbnailUrl: t.thumbnailUrl ?? '', durationSec: t.durationSec ?? null }))
      )
      result.totalTracks += liked.length
      log.info(TAG, `Liked Songs: ${liked.length} on YouTube Music, ${result.likedAdded} newly added`)
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    result.errors.push(`Liked songs: ${msg}`)
    log.warn(TAG, `Liked songs sync failed: ${msg}`)
  }

  // 2) User playlists
  let userPlaylists: Track[] = []
  try {
    userPlaylists = await getUserPlaylists()
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    result.errors.push(`Playlist list: ${msg}`)
    log.warn(TAG, `Playlist list fetch failed: ${msg}`)
  }

  log.info(TAG, `User YouTube Music playlists found: ${userPlaylists.length}${userPlaylists.length ? ' (' + userPlaylists.map((p) => p.title).join(', ') + ')' : ''}`)
  for (const pl of userPlaylists) {
    if (isDataRemovalInProgress()) break
    const cleanId = pl.videoId.replace(/^VL/, '')
    try {
      const remote = await getYouTubePlaylist(pl.videoId)
      const tracks = remote.tracks.filter((t) => /^[A-Za-z0-9_-]{11}$/.test(t.videoId) && (t.type === 'song' || t.type === 'video' || !t.type))
      if (tracks.length === 0) continue
      const tag = `yt:${cleanId}`
      const existing = listPlaylists().find((p) => p.spotifyPlaylistId === tag)
      let playlistId: number
      if (existing) {
        playlistId = existing.id
        clearTracks(playlistId)
        result.playlistsRefreshed++
      } else {
        playlistId = createPlaylist((remote.title || pl.title || 'YouTube playlist').trim() || 'YouTube playlist', {
          spotifyPlaylistId: tag,
          coverArtUrl: remote.thumbnailUrl ?? pl.thumbnailUrl ?? null
        })
        result.playlistsImported++
      }
      addTracks(
        playlistId,
        tracks.map((t) => ({ videoId: t.videoId, title: t.title, artist: t.artist, thumbnailUrl: t.thumbnailUrl ?? '', durationSec: t.durationSec ?? null }))
      )
      if (remote.thumbnailUrl) updatePlaylistCover(playlistId, remote.thumbnailUrl)
      result.totalTracks += tracks.length
      log.info(TAG, `${existing ? 'Refreshed' : 'Imported'} YouTube playlist "${remote.title}" (${tracks.length} tracks)`)
    } catch (error) {
      result.playlistsFailed++
      const msg = error instanceof Error ? error.message : String(error)
      result.errors.push(`${pl.title}: ${msg}`)
      log.warn(TAG, `Playlist sync failed for "${pl.title}": ${msg}`)
    }
  }
  lastSyncAt = Date.now()
  return result
}

export function resetYouTubeSyncCooldownForTests(): void {
  lastSyncAt = 0
}
