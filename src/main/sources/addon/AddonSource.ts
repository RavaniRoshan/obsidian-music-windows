import type { SourceKind, StreamFormat } from '../../../shared/types'
import { log } from '../../logging/logger'
import {
  addonTrackIsHiRes,
  addonTrackIsLossless,
  manifestDisplayName,
  manifestSupportsDolbyAtmos,
  manifestSupportsHiRes,
  manifestSupportsLossless
} from './AddonModels'
import { AddonClient } from './AddonClient'
import type { MusicSource, SourceCandidate, SourceHealthResult, SourceStream, StreamRequest } from '../types'
import { requestTier } from '../types'
import {
  streamBits,
  streamIsDolbyAtmos,
  streamIsLossless,
  streamKbps,
  streamResolvedUrl,
  streamSampleRateHz,
  streamStatedCodec,
  streamStatedContainer,
  type AddonStream
} from './AddonModels'

const TAG = 'AddonSource'

const LOSSLESS_TEXT = /flac|alac|wav|aiff|pcm|lpcm|lossless|hi-?res|24-?bit|master|studio/i

export function addonStreamFormat(ans: AddonStream): StreamFormat {
  const hay = `${ans.format} ${ans.quality} ${ans.streamQuality} ${ans.audioQuality} ${ans.codec ?? ''} ${ans.container ?? ''}`
  const isAtmos = streamIsDolbyAtmos(ans)
  const isLossless = streamIsLossless(ans)
  let codec = streamStatedCodec(ans) ?? streamStatedContainer(ans) ?? null
  if (!codec) {
    if (/flac/i.test(hay)) codec = 'flac'
    else if (/alac/i.test(hay)) codec = 'alac'
    else if (/wav/i.test(hay)) codec = 'wav'
    else if (/aiff/i.test(hay)) codec = 'aiff'
    else if (/opus/i.test(hay)) codec = 'opus'
    else if (/vorbis|ogg/i.test(hay)) codec = 'ogg'
    else if (/mp3|mpeg/i.test(hay)) codec = 'mp3'
    else if (/webm/i.test(hay)) codec = 'opus'
    else if (isAtmos) codec = 'eac3-joc'
    else if (isLossless) codec = 'flac'
    else codec = 'aac'
  }
  return {
    codec,
    kbps: streamKbps(ans),
    sampleRateHz: streamSampleRateHz(ans),
    bitDepth: streamBits(ans) ?? (isLossless && !isAtmos ? 16 : null),
    channels: isAtmos ? 6 : 2,
    isLossless,
    isDolbyAtmos: isAtmos
  }
}

export function isManifestUrl(url: string | null | undefined): boolean {
  if (!url) return false
  const lower = url.toLowerCase()
  return lower.startsWith('data:application/dash') || lower.startsWith('data:application/vnd.apple.mpegurl') || /\.m3u8(\?|$)/.test(lower) || /\.mpd(\?|$)/.test(lower)
}

export class AddonSource implements MusicSource {
  readonly kind: SourceKind = 'addon'
  readonly configId: string
  readonly displayName: string
  readonly client: AddonClient
  readonly baseUrl: string
  readonly allowDownloads: boolean

  constructor(config: { id: string; label: string; baseUrl: string; customHeaders?: Record<string, string>; allowDownloads?: boolean }) {
    this.configId = config.id
    this.baseUrl = config.baseUrl
    this.allowDownloads = config.allowDownloads !== false
    let hostLabel = config.label?.trim() ?? ''
    if (!hostLabel) {
      try {
        hostLabel = new URL(config.baseUrl).host.replace(/^www\./, '')
      } catch {
        hostLabel = 'Addon'
      }
    }
    this.displayName = hostLabel || 'Addon'
    this.client = new AddonClient(config.baseUrl, config.customHeaders ?? {})
  }

  capabilities(): { lossless: boolean; hiRes: boolean; dolbyAtmos: boolean; downloads: boolean; verified: boolean } {
    const m = this.client.latestManifest()
    if (!m) {
      return { lossless: false, hiRes: false, dolbyAtmos: false, downloads: this.allowDownloads, verified: false }
    }
    return {
      lossless: manifestSupportsLossless(m),
      hiRes: manifestSupportsHiRes(m),
      dolbyAtmos: manifestSupportsDolbyAtmos(m),
      downloads: this.allowDownloads && m.downloadsAllowed,
      verified: true
    }
  }

  async health(): Promise<SourceHealthResult> {
    try {
      const manifest = await this.client.manifest()
      const caps = this.capabilities()
      return {
        ok: true,
        detail: `${manifestDisplayName(manifest)} ${manifest.version}`.trim() + ` · ${manifest.protocol}${caps.lossless ? ' · Lossless' : ''}`
      }
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
  }

  async search(query: string, limit: number = 25, request?: StreamRequest): Promise<SourceCandidate[]> {
    const tier = request ? requestTier(request) : 'lossless'
    const wantsDolby = request?.wantsDolbyAtmos === true
    const tracks = await this.client.search(query, tier, wantsDolby)
    return tracks.slice(0, limit).map((t) => ({
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album || null,
      durationSec: t.durationSec,
      thumbnailUrl: t.artworkURL,
      format: t.format || null,
      isLossless: addonTrackIsLossless(t),
      isDolbyAtmos: t.isDolbyAtmos,
      sourceQuality: t.audioQuality || (addonTrackIsHiRes(t) ? 'HI_RES_LOSSLESS' : addonTrackIsLossless(t) ? 'LOSSLESS' : 'HIGH'),
      isrc: t.isrc
    }))
  }

  async stream(trackId: string, request: StreamRequest): Promise<SourceStream | null> {
    const tier = requestTier(request)
    try {
      const ans = await this.client.stream(trackId, tier, request.wantsDolbyAtmos)
      const url = streamResolvedUrl(ans)
      if (!url) {
        log.warn(TAG, `Addon ${this.displayName} returned no playable URL for ${trackId}`)
        return null
      }
      if (isManifestUrl(url)) {
        log.warn(TAG, `Addon ${this.displayName} returned a manifest stream (not playable in the Windows port) for ${trackId}`)
        return null
      }
      const format = addonStreamFormat(ans)
      const belowRequest = request.kind === 'lossless' ? !format.isLossless && !format.isDolbyAtmos : false
      return {
        url,
        format,
        headers: { ...(ans.headers ?? {}), 'User-Agent': ans.headers?.['User-Agent'] ?? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ObsidianMusic/3.5.4' },
        belowRequest,
        durationSec: null,
        sourceConfigId: this.configId
      }
    } catch (error) {
      log.warn(TAG, `Addon ${this.displayName} stream failed for ${trackId}: ${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }
}

export { LOSSLESS_TEXT }
