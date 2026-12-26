/**
 * YouTube "Most replayed" heatmap for a video (the data BestPart uses).
 * youtubei.js exposes it as `VideoInfo.heat_map.heat_markers`.
 */
import type { Heatmap, RawHeatMarker } from '../../../shared/bestPart'
import { parseHeatmap } from '../../../shared/bestPart'
import { log } from '../../logging/logger'
import { getInnertube } from './YouTubeMusicClient'

const TAG = 'YouTubeHeatmap'
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/

interface RawYtHeatMarker {
  time_range_start_millis?: number
  marker_duration_millis?: number
  heat_marker_intensity_score_normalized?: number
}

export async function getHeatmapForVideo(videoId: string): Promise<Heatmap | null> {
  if (!videoId || !VIDEO_ID_REGEX.test(videoId)) return null
  try {
    const yt = await getInnertube()
    const info = await yt.getInfo(videoId, { client: 'IOS' as never })
    const heatMap = (info as unknown as { heat_map?: { heat_markers?: RawYtHeatMarker[] } }).heat_map
    const markers = heatMap?.heat_markers ?? []
    if (!Array.isArray(markers) || markers.length === 0) return null
    const raw: RawHeatMarker[] = markers.map((m) => ({
      startMillis: m.time_range_start_millis,
      durationMillis: m.marker_duration_millis,
      intensity: m.heat_marker_intensity_score_normalized
    }))
    return parseHeatmap(raw)
  } catch (error) {
    log.warn(TAG, `Heatmap lookup failed for ${videoId}: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}
