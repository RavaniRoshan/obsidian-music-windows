import { describe, expect, it } from 'vitest'
import { AudioQualityTier, formatSummary, isBetterQuality, parseStreamFormatFromMime, qualityTierOf } from '../../src/main/sources/QualityTier'
import { requestForSettings, formatQualityLabel } from '../../src/main/sources/SourceResolver'
import { DEFAULT_SETTINGS } from '../../src/main/settings/defaults'
import type { StreamFormat } from '../../src/shared/types'

const aac128: StreamFormat = { codec: 'aac', kbps: 128, isLossless: false }
const aac320: StreamFormat = { codec: 'aac', kbps: 320, isLossless: false }
const opus160: StreamFormat = { codec: 'opus', kbps: 160, isLossless: false }
const flac16: StreamFormat = { codec: 'flac', kbps: 900, bitDepth: 16, sampleRateHz: 44100, isLossless: true }
const flac24: StreamFormat = { codec: 'flac', kbps: 2400, bitDepth: 24, sampleRateHz: 96000, isLossless: true }
const atmos: StreamFormat = { codec: 'eac3', kbps: 448, isDolbyAtmos: true, isLossless: false }

describe('qualityTierOf', () => {
  it('classifies standard, high, lossless and hi-res lossless', () => {
    expect(qualityTierOf(aac128)).toBe(AudioQualityTier.STANDARD)
    expect(qualityTierOf(opus160)).toBe(AudioQualityTier.STANDARD)
    expect(qualityTierOf(aac320)).toBe(AudioQualityTier.HIGH)
    expect(qualityTierOf(flac16)).toBe(AudioQualityTier.LOSSLESS)
    expect(qualityTierOf(flac24)).toBe(AudioQualityTier.HI_RES_LOSSLESS)
    expect(qualityTierOf(null)).toBe(AudioQualityTier.STANDARD)
  })

  it('infers lossless from codec even if the flag is missing', () => {
    expect(qualityTierOf({ codec: 'FLAC', bitDepth: 16, sampleRateHz: 44100 })).toBe(AudioQualityTier.LOSSLESS)
    expect(qualityTierOf({ codec: 'alac' })).toBe(AudioQualityTier.LOSSLESS)
  })
})

describe('isBetterQuality (monotonic, port of SourceResolver.isBetterQuality)', () => {
  it('first candidate is only accepted when it matches what we want', () => {
    expect(isBetterQuality(aac128, null, false, true)).toBe(true)
    expect(isBetterQuality(flac16, null, false, true)).toBe(true)
    expect(isBetterQuality(aac128, null, false, false)).toBe(false)
    expect(isBetterQuality(atmos, null, true, false)).toBe(true)
  })

  it('never downgrades to a lower tier', () => {
    expect(isBetterQuality(aac128, flac16, false, true)).toBe(false)
    expect(isBetterQuality(aac320, flac16, false, true)).toBe(false)
    expect(isBetterQuality(flac16, flac24, false, true)).toBe(false)
  })

  it('upgrades lossy to lossless and lossless to hi-res', () => {
    expect(isBetterQuality(flac16, aac320, false, true)).toBe(true)
    expect(isBetterQuality(flac24, flac16, false, true)).toBe(true)
  })

  it('does not swap equal lossless streams', () => {
    expect(isBetterQuality(flac16, flac16, false, true)).toBe(false)
  })

  it('upgrades high bitrate only by >= 64 kbps', () => {
    expect(isBetterQuality({ ...aac320, kbps: 320 }, aac320, false, true)).toBe(false)
    expect(isBetterQuality({ ...aac320, kbps: 384 }, aac320, false, true)).toBe(true)
  })

  it('prefers higher bit-depth or sample-rate within hi-res', () => {
    expect(isBetterQuality({ ...flac24, bitDepth: 32 }, flac24, false, true)).toBe(true)
    expect(isBetterQuality({ ...flac24, sampleRateHz: 192000 }, flac24, false, true)).toBe(true)
    expect(isBetterQuality(flac24, flac24, false, true)).toBe(false)
  })

  it('respects Dolby Atmos preference', () => {
    expect(isBetterQuality(atmos, flac16, false, true)).toBe(false)
    expect(isBetterQuality(atmos, flac16, true, true)).toBe(true)
    expect(isBetterQuality(flac16, atmos, true, true)).toBe(false)
    // between two Atmos streams, higher kbps wins
    expect(isBetterQuality({ ...atmos, kbps: 768 }, atmos, true, true)).toBe(true)
    expect(isBetterQuality({ ...atmos, kbps: 320 }, atmos, true, true)).toBe(false)
  })

  it('never upgrades when lossless is not wanted (except Dolby)', () => {
    expect(isBetterQuality(flac16, aac128, false, false)).toBe(false)
    expect(isBetterQuality(atmos, aac128, true, false)).toBe(true)
  })
})

describe('parseStreamFormatFromMime', () => {
  it('maps mime types and bitrates', () => {
    expect(parseStreamFormatFromMime('audio/webm; codecs="opus"', 146263, 48000)).toEqual({ codec: 'opus', kbps: 146, sampleRateHz: 48000, isLossless: false })
    expect(parseStreamFormatFromMime('audio/mp4; codecs="mp4a.40.2"', 131046, 44100)).toEqual({ codec: 'aac', kbps: 131, sampleRateHz: 44100, isLossless: false })
    expect(parseStreamFormatFromMime('audio/flac', 900000, 44100)).toEqual({ codec: 'flac', kbps: 900, sampleRateHz: 44100, isLossless: true })
    expect(parseStreamFormatFromMime('audio/ogg; codecs="vorbis"', null, null)).toEqual({ codec: 'vorbis', kbps: null, sampleRateHz: null, isLossless: false })
    expect(parseStreamFormatFromMime('audio/eac3', 448000, null)).toEqual({ codec: 'eac3', kbps: 448, sampleRateHz: null, isLossless: false })
  })
})

describe('formatSummary / formatQualityLabel', () => {
  it('produces human readable descriptions', () => {
    expect(formatSummary(flac24)).toBe('Lossless FLAC 24-bit 96kHz 2400kbps')
    expect(formatSummary(atmos)).toBe('Dolby Atmos EAC3 448kbps')
    expect(formatSummary(null)).toBe('Audio Stream')
    expect(formatQualityLabel(flac16)).toBe('Lossless')
    expect(formatQualityLabel(flac24)).toBe('Hi-Res Lossless')
    expect(formatQualityLabel(atmos)).toBe('Dolby Atmos')
    expect(formatQualityLabel(aac320)).toBe('AAC 320 kbps')
  })
})

describe('requestForSettings', () => {
  it('maps audio quality settings to stream requests', () => {
    expect(requestForSettings({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'LOW' })).toEqual({ kind: 'capped', maxKbps: 96, wantsDolbyAtmos: true })
    expect(requestForSettings({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'MEDIUM' })).toEqual({ kind: 'capped', maxKbps: 192, wantsDolbyAtmos: true })
    expect(requestForSettings({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'HIGH' })).toEqual({ kind: 'best', wantsDolbyAtmos: true })
    expect(requestForSettings({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'LOSSLESS' })).toEqual({ kind: 'lossless', wantsDolbyAtmos: true })
    expect(requestForSettings({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'MONOCHROME_LOSSLESS', dolby_atmos: false })).toEqual({ kind: 'lossless', wantsDolbyAtmos: false })
  })
})
