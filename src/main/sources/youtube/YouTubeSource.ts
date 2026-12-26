import type { SourceKind } from '../../../shared/types'
import type { MusicSource, SourceCandidate, SourceHealthResult, SourceStream, StreamRequest } from '../types'
import { resolveYouTubeStream } from './YouTubeStreamResolver'
import { searchYouTubeMusic } from './YouTubeMusicClient'

/** YouTube Music as a MusicSource (used for matching/substitution and downloads). */
export class YouTubeSource implements MusicSource {
  readonly configId = 'youtube'
  readonly kind: SourceKind = 'youtube'
  readonly displayName = 'YouTube Music'

  async health(): Promise<SourceHealthResult> {
    return { ok: true, detail: 'YouTube Music' }
  }

  async search(query: string, limit: number = 25): Promise<SourceCandidate[]> {
    const res = await searchYouTubeMusic(query, 'song')
    return res.songs.slice(0, limit).map((t) => ({
      trackId: t.videoId,
      title: t.title,
      artist: t.artist,
      album: t.album ?? null,
      durationSec: t.durationSec ?? null,
      thumbnailUrl: t.thumbnailUrl ?? null,
      format: 'webm',
      isLossless: false,
      isDolbyAtmos: false,
      sourceQuality: 'MEDIUM'
    }))
  }

  async stream(trackId: string, request: StreamRequest): Promise<SourceStream | null> {
    const yt = await resolveYouTubeStream(trackId)
    return {
      url: yt.url,
      format: yt.format,
      headers: yt.headers,
      belowRequest: request.kind === 'lossless',
      durationSec: yt.durationSec,
      sourceConfigId: this.configId
    }
  }
}
