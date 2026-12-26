/**
 * Picks the best part of a track (heatmap peak → lyric chorus → fallback), cached in memory.
 * Port of Android features/discovery/BestPart.kt usage in DiscoveryViewModel / DiscoveryRanking.
 */
import type { Track } from '../../shared/types'
import type { BestPartLyricLine, BestPartStart } from '../../shared/bestPart'
import { pickBestPart } from '../../shared/bestPart'
import { fetchLyrics } from '../lyrics/repository'
import { log } from '../logging/logger'
import type { SettingsStore } from '../settings/SettingsStore'
import { getHeatmapForVideo } from '../sources/youtube/YouTubeHeatmap'

const TAG = 'BestPart'
const MAX_CACHE = 100
const cache = new Map<string, BestPartStart>()

export function clearBestPartCache(): void {
  cache.clear()
}

export async function getBestPartForTrack(track: Track, settings: SettingsStore): Promise<BestPartStart> {
  if (!track || !track.videoId) return { startMs: 0, source: 'FALLBACK' }
  const key = track.videoId
  const cached = cache.get(key)
  if (cached) return cached

  const durationMs = Math.max(0, Math.round((track.durationSec ?? 0) * 1000))

  // 1) Heatmap ("Most replayed")
  const heat = await getHeatmapForVideo(track.videoId).catch(() => null)

  // 2) Lyrics (only needed when there is no heatmap peak)
  let lines: BestPartLyricLine[] = []
  if (!heat) {
    try {
      const all = settings.getAll()
      const res = await fetchLyrics({
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        durationMs,
        album: track.album ?? null,
        sources: all.lyrics_sources,
        order: all.lyrics_source_order,
        prioritizeSyllableSync: all.prioritize_syllable_sync
      })
      lines = (res.result?.lines ?? []).map((l) => ({ timeMs: l.timeMs, text: l.text, isGap: l.text.trim().length === 0 }))
    } catch (error) {
      log.warn(TAG, `Lyrics lookup for best part failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const result = pickBestPart(heat, lines, durationMs)
  cache.set(key, result)
  while (cache.size > MAX_CACHE) {
    const first = cache.keys().next().value
    if (first === undefined) break
    cache.delete(first)
  }
  return result
}
