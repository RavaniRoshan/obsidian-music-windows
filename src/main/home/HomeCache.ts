/**
 * Persists YouTube Music home shelves into the local SQLite cache (home_shelves / home_tracks)
 * so the Home page works offline after the first successful load.
 */
import type { YTHomeFeed, YTSection } from '../../shared/youtube'
import { loadHomeShelves, replaceHomeShelves } from '../db/repositories/misc'
import { isDataRemovalInProgress } from '../data/dataLifecycle'

export function cacheHomeFeed(feed: YTHomeFeed): void {
  if (isDataRemovalInProgress()) return
  replaceHomeShelves(
    feed.sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      subtitle: sec.subtitle,
      tracks: sec.tracks.map((t) => ({
        videoId: t.videoId,
        title: t.title,
        artist: t.artist,
        thumbnailUrl: t.thumbnailUrl ?? '',
        durationSeconds: t.durationSec ?? 0,
        isOfficial: t.isOfficial === true,
        type: t.type ?? 'song',
        browseId: t.browseId ?? null
      }))
    }))
  )
}

export function loadCachedHomeFeed(): YTHomeFeed | null {
  const shelves = loadHomeShelves()
  if (shelves.length === 0) return null
  const sections: YTSection[] = shelves.map((sec) => ({
    id: sec.id,
    title: sec.title,
    subtitle: sec.subtitle,
    tracks: sec.tracks.map((t) => ({
      videoId: t.videoId,
      title: t.title,
      artist: t.artist,
      durationSec: t.durationSeconds || null,
      thumbnailUrl: t.thumbnailUrl,
      type: t.type,
      browseId: t.browseId
    }))
  }))
  return { chips: [], sections, fromCache: true }
}
