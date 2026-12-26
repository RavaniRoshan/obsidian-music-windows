/**
 * Port of Android core/audio/AudioQuality.kt :: FlacStreamInfoParser.
 * Parses the mandatory first metadata block (STREAMINFO) from a FLAC file head.
 */
export interface FlacStreamInfo {
  sampleRateHz: number
  channels: number
  bitDepth: number
  totalSamples: number
}

export const FLAC_MAGIC = 'fLaC'

export function parseFlacStreamInfo(bytes: Uint8Array | null | undefined): FlacStreamInfo | null {
  if (!bytes || bytes.length < 42) return null
  if (bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) return null

  const blockType = bytes[4] & 0x7f
  const isLast = (bytes[4] & 0x80) !== 0
  if (blockType !== 0) return null
  if (!isLast && bytes.length < 4 + 4 + 34) return null

  const base = 8
  const p = (i: number): bigint => BigInt(bytes[base + i] & 0xff)
  const bits =
    (p(10) << 56n) |
    (p(11) << 48n) |
    (p(12) << 40n) |
    (p(13) << 32n) |
    (p(14) << 24n) |
    (p(15) << 16n) |
    (p(16) << 8n) |
    p(17)

  const sampleRate = Number((bits >> 44n) & 0xfffffn)
  const channels = Number((bits >> 41n) & 0x7n) + 1
  const bitDepth = Number((bits >> 36n) & 0x1fn) + 1
  const totalSamples = Number(bits & 0xfffffffffn)

  if (sampleRate <= 0 || channels <= 0 || bitDepth <= 0) return null
  return { sampleRateHz: sampleRate, channels, bitDepth, totalSamples }
}

/** Builds a minimal valid 42-byte FLAC head with STREAMINFO (used by tests). */
export function buildFlacHead(opts: { sampleRateHz: number; channels: number; bitDepth: number; totalSamples?: number }): Uint8Array {
  const bytes = new Uint8Array(42)
  bytes.set([0x66, 0x4c, 0x61, 0x43], 0)
  bytes[4] = 0x80 // last block + type 0 (STREAMINFO)
  bytes[5] = 0
  bytes[6] = 0
  bytes[7] = 34
  const base = 8
  // min/max block size = 4096
  bytes[base] = 0x10
  bytes[base + 1] = 0x00
  bytes[base + 2] = 0x10
  bytes[base + 3] = 0x00
  const total = BigInt(opts.totalSamples ?? 44100)
  const bits =
    (BigInt(opts.sampleRateHz) << 44n) |
    (BigInt(opts.channels - 1) << 41n) |
    (BigInt(opts.bitDepth - 1) << 36n) |
    total
  for (let i = 0; i < 8; i++) {
    bytes[base + 10 + i] = Number((bits >> BigInt(56 - i * 8)) & 0xffn)
  }
  return bytes
}
