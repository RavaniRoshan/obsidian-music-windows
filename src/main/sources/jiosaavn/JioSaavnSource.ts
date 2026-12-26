import type { SourceKind } from '../../../shared/types'
import type { MusicSource, SourceCandidate, SourceHealthResult, SourceStream, StreamRequest } from '../types'
import { JIOSAAVN_USER_AGENT, getSaavnStreamUrl, isCoolingDown, searchSaavnSongs } from './JioSaavnService'

const MIN_USABLE_KBPS = 160

function padded(n: number): string {
  return String(n).padStart(2, '0')
}

/** Port of Android core/sources/jiosaavn/JioSaavnSource.kt. */
export class JioSaavnSource implements MusicSource {
  readonly configId = 'jiosaavn'
  readonly kind: SourceKind = 'jiosaavn'
  readonly displayName = 'JioSaavn'

  async health(): Promise<SourceHealthResult> {
    if (isCoolingDown()) return { ok: false, detail: 'JioSaavn temporarily unavailable (network timeout cooldown)' }
    return { ok: true, detail: 'JioSaavn' }
  }

  async search(query: string, limit: number = 25): Promise<SourceCandidate[]> {
    if (!query || !query.trim()) return []
    const results = await searchSaavnSongs(query)
    return results.slice(0, limit).map((raw) => ({
      trackId: raw.id,
      title: raw.title,
      artist: raw.artist,
      album: raw.album || null,
      durationSec: raw.durationSec,
      durationText: raw.durationSec != null ? `${Math.floor(raw.durationSec / 60)}:${padded(raw.durationSec % 60)}` : null,
      thumbnailUrl: raw.image,
      format: 'mp4',
      isLossless: false,
      isDolbyAtmos: false,
      isExplicit: raw.isExplicit,
      sourceQuality: raw.supports320 ? 'HIGH' : 'MEDIUM'
    }))
  }

  async stream(trackId: string, _request: StreamRequest): Promise<SourceStream | null> {
    const stream = await getSaavnStreamUrl(trackId)
    if (!stream || !stream.url) return null
    if (stream.kbps != null && stream.kbps <= MIN_USABLE_KBPS) return null
    return {
      url: stream.url,
      format: { codec: 'aac', kbps: stream.kbps ?? 320, isLossless: false, isDolbyAtmos: false },
      headers: { 'User-Agent': JIOSAAVN_USER_AGENT },
      belowRequest: false,
      durationSec: null,
      sourceConfigId: this.configId
    }
  }
}
