import type { StreamFormat } from '../../shared/types'

/**
 * Port of SourceResolver.AudioQualityTier (Android core/sources/SourceResolver.kt).
 * Higher rank = better quality. Comparisons are monotonic: we never downgrade on purpose.
 */
export enum AudioQualityTier {
  STANDARD = 1, // Lossy < 256 kbps (e.g. Opus 160, AAC 128)
  HIGH = 2, // Lossy >= 256 kbps (e.g. 320 kbps AAC/MP3)
  LOSSLESS = 3, // 16-bit / 44.1-48 kHz FLAC
  HI_RES_LOSSLESS = 4 // >16-bit (24-bit) or >48 kHz FLAC
}

export function isLosslessCodec(codec?: string | null): boolean {
  if (!codec) return false
  const c = codec.toLowerCase()
  return c.includes('flac') || c.includes('alac') || c.includes('wav') || c.includes('pcm') || c.includes('aiff') || c.includes('lpcm') || c === 'ape' || c === 'wv' || c === 'dsf' || c === 'dff' || c === 'dsd' || c === 'mqa'
}

export function qualityTierOf(format?: StreamFormat | null): AudioQualityTier {
  if (!format) return AudioQualityTier.STANDARD
  const lossless = format.isLossless === true || isLosslessCodec(format.codec)
  if (lossless) {
    const depth = format.bitDepth ?? 16
    const rate = format.sampleRateHz ?? 44100
    return depth > 16 || rate > 48000 ? AudioQualityTier.HI_RES_LOSSLESS : AudioQualityTier.LOSSLESS
  }
  const kbps = format.kbps ?? 160
  return kbps >= 256 ? AudioQualityTier.HIGH : AudioQualityTier.STANDARD
}

/**
 * Port of SourceResolver.isBetterQuality: returns true when `candidate` is a better
 * choice than `current`. Never returns true for a lower tier candidate.
 */
export function isBetterQuality(
  candidate: StreamFormat,
  current: StreamFormat | null | undefined,
  wantsDolby: boolean,
  wantsLossless: boolean
): boolean {
  if (current == null) return wantsLossless || (wantsDolby && candidate.isDolbyAtmos === true)

  if (!wantsDolby && candidate.isDolbyAtmos && !current.isDolbyAtmos) return false

  if (wantsDolby) {
    if (candidate.isDolbyAtmos && !current.isDolbyAtmos) return true
    if (current.isDolbyAtmos && !candidate.isDolbyAtmos) return false
    if (candidate.isDolbyAtmos && current.isDolbyAtmos) {
      const candKbps = candidate.kbps ?? 448
      const currKbps = current.kbps ?? 448
      return candKbps > currKbps
    }
  }

  if (!wantsLossless) return false

  const candTier = qualityTierOf(candidate)
  const currTier = qualityTierOf(current)
  if (candTier < currTier) return false
  if (candTier > currTier) return true

  switch (currTier) {
    case AudioQualityTier.HI_RES_LOSSLESS: {
      const candBits = candidate.bitDepth ?? 24
      const currBits = current.bitDepth ?? 24
      const candRate = candidate.sampleRateHz ?? 48000
      const currRate = current.sampleRateHz ?? 48000
      return (candBits > currBits && candRate >= currRate) || (candRate > currRate && candBits >= currBits)
    }
    case AudioQualityTier.LOSSLESS:
      return false
    case AudioQualityTier.HIGH: {
      const candKbps = candidate.kbps ?? 256
      const currKbps = current.kbps ?? 256
      return candKbps >= currKbps + 64
    }
    default:
      return false
  }
}

export function formatSummary(format?: StreamFormat | null): string {
  if (!format) return 'Audio Stream'
  const parts: string[] = []
  if (format.isDolbyAtmos) parts.push('Dolby Atmos')
  else if (format.isLossless) parts.push('Lossless')
  if (format.codec) parts.push(format.codec.toUpperCase())
  if (format.bitDepth) parts.push(`${format.bitDepth}-bit`)
  if (format.sampleRateHz) parts.push(`${Math.round(format.sampleRateHz / 1000)}kHz`)
  if (format.kbps) parts.push(`${format.kbps}kbps`)
  return parts.join(' ').trim() || 'Audio Stream'
}

export function parseStreamFormatFromMime(mime: string, bitrate?: number | null, sampleRate?: number | null): StreamFormat {
  const m = (mime ?? '').toLowerCase()
  let codec: string | null = null
  let isLossless: boolean | null = false
  if (m.includes('opus')) codec = 'opus'
  else if (m.includes('mp4a') || m.includes('audio/mp4') || m.includes('aac')) codec = 'aac'
  else if (m.includes('mpeg') || m.includes('mp3')) codec = 'mp3'
  else if (m.includes('flac')) {
    codec = 'flac'
    isLossless = true
  } else if (m.includes('vorbis')) codec = 'vorbis'
  else if (m.includes('webm')) codec = 'webm'
  else if (m.includes('eac3') || m.includes('ec-3')) {
    codec = 'eac3'
    isLossless = false
  } else if (m.includes('wav')) {
    codec = 'wav'
    isLossless = true
  }
  return {
    codec,
    kbps: bitrate && bitrate > 0 ? Math.round(bitrate / 1000) : null,
    sampleRateHz: sampleRate && sampleRate > 0 ? sampleRate : null,
    isLossless
  }
}
