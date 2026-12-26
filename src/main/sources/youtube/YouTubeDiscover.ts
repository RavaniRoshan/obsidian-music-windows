/**
 * Recommendation feed for the Discover page (a simplified port of the Android Discovery reel
 * data source: YouTube Music up-next / radio around the current or last played track).
 */
import type { Track } from '../../../shared/types'
import type { DiscoverResult } from '../../../shared/youtube'

export type { DiscoverResult }
import { log } from '../../logging/logger'
import { listHistory } from '../../db/repositories/misc'
import { getHomeFeed, getUpNextTracks, searchYouTubeMusic } from './YouTubeMusicClient'

const TAG = 'Discover'
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/

export async function getDiscoverTracks(
  options: { seedVideoId?: string | null; seedTitle?: string | null; seedArtist?: string | null; seedThumbnailUrl?: string | null; limit?: number } = {}
): Promise<DiscoverResult> {
  const limit = Math.min(50, Math.max(1, options.limit ?? 25))
  let seed: Track | null = null
  let seedId: string | null = null

  if (options.seedVideoId && VIDEO_ID_REGEX.test(options.seedVideoId)) {
    seedId = options.seedVideoId
    seed = {
      videoId: options.seedVideoId,
      title: options.seedTitle ?? '',
      artist: options.seedArtist ?? '',
      thumbnailUrl: options.seedThumbnailUrl ?? null,
      type: 'song'
    }
  } else {
    const history = listHistory(50)
    const recent = history.find((h) => VIDEO_ID_REGEX.test(h.videoId))
    if (recent) {
      seedId = recent.videoId
      seed = {
        videoId: recent.videoId,
        title: recent.title,
        artist: recent.uploader,
        thumbnailUrl: recent.thumbnailUrl,
        type: 'song'
      }
    }
  }

  if (seedId) {
    try {
      const upNext = await getUpNextTracks(seedId, limit + 5)
      const seen = new Set<string>([seedId])
      const tracks = upNext.filter((t) => {
        if (seen.has(t.videoId)) return false
        seen.add(t.videoId)
        return true
      }).slice(0, limit)
      if (tracks.length > 0) return { seed, tracks, origin: 'seed' }
    } catch (error) {
      log.warn(TAG, `Up-next recommendations failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  try {
    const home = await getHomeFeed()
    const seen = new Set<string>()
    const tracks: Track[] = []
    for (const section of home.sections) {
      for (const t of section.tracks) {
        if (!(t.type === 'song' || t.type === 'video' || !t.type)) continue
        if (seen.has(t.videoId)) continue
        seen.add(t.videoId)
        tracks.push(t)
        if (tracks.length >= limit) break
      }
      if (tracks.length >= limit) break
    }
    if (tracks.length > 0) return { seed, tracks, origin: 'home' }
  } catch (error) {
    log.warn(TAG, `Home fallback for recommendations failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  const res = await searchYouTubeMusic('Top hits', 'song')
  return { seed, tracks: res.songs.slice(0, limit), origin: 'search' }
}
