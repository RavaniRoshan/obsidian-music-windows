import { describe, expect, it } from 'vitest'
import { buildFlacHead, parseFlacStreamInfo } from '../../src/main/sources/audio/FlacInfo'
import {
  buildDefaultTrackUrl,
  buildListenUrl,
  isNumericSnowflakeId,
  normalizeTrackId,
  parseCatalogSearchResponse,
  parseStreamFormat
} from '../../src/main/sources/monochrome/MonochromeSource'
import { fallbackChain, MONOCHROME_QUALITY_ORDER, monochromeQualityFromName } from '../../src/main/sources/monochrome/MonochromeQuality'
import { hasValidMonochromeSession, normalizeSessionExpiryEpochSec } from '../../src/main/sources/monochrome/MonochromeConstants'

describe('FLAC STREAMINFO parser (port of FlacStreamInfoParser)', () => {
  it('parses a valid FLAC head', () => {
    const head = buildFlacHead({ sampleRateHz: 44100, channels: 2, bitDepth: 16, totalSamples: 123456 })
    const info = parseFlacStreamInfo(head)
    expect(info).toEqual({ sampleRateHz: 44100, channels: 2, bitDepth: 16, totalSamples: 123456 })
  })
  it('parses hi-res 24-bit/96k', () => {
    const info = parseFlacStreamInfo(buildFlacHead({ sampleRateHz: 96000, channels: 2, bitDepth: 24, totalSamples: 1000 }))
    expect(info?.sampleRateHz).toBe(96000)
    expect(info?.bitDepth).toBe(24)
  })
  it('rejects non-FLAC / truncated / wrong block type', () => {
    expect(parseFlacStreamInfo(null)).toBeNull()
    expect(parseFlacStreamInfo(new Uint8Array(10))).toBeNull()
    const wrongMagic = buildFlacHead({ sampleRateHz: 44100, channels: 2, bitDepth: 16 })
    wrongMagic[0] = 0x00
    expect(parseFlacStreamInfo(wrongMagic)).toBeNull()
    const wrongBlock = buildFlacHead({ sampleRateHz: 44100, channels: 2, bitDepth: 16 })
    wrongBlock[4] = 0x81 // block type 1, not STREAMINFO
    expect(parseFlacStreamInfo(wrongBlock)).toBeNull()
  })
})

describe('Monochrome quality tiers', () => {
  it('maps names and tokens', () => {
    expect(monochromeQualityFromName('HI_RES_LOSSLESS')).toBe('HI_RES_LOSSLESS')
    expect(monochromeQualityFromName('DOLBY_ATMOS_EAC3_HIGH')).toBe('DOLBY_ATMOS')
    expect(monochromeQualityFromName('lossless')).toBe('LOSSLESS')
    expect(monochromeQualityFromName('high')).toBe('HIGH')
    expect(monochromeQualityFromName('low')).toBe('LOW')
    expect(monochromeQualityFromName(null)).toBe('HI_RES_LOSSLESS')
    expect(monochromeQualityFromName('something atmos')).toBe('DOLBY_ATMOS')
  })
  it('builds fallback chains', () => {
    expect(fallbackChain('HI_RES_LOSSLESS')).toEqual(['HI_RES_LOSSLESS', 'LOSSLESS', 'HIGH', 'LOW'])
    expect(fallbackChain('LOSSLESS')).toEqual(['LOSSLESS', 'HI_RES_LOSSLESS', 'HIGH', 'LOW'])
    expect(fallbackChain('DOLBY_ATMOS', true)).toEqual(['DOLBY_ATMOS', 'HI_RES_LOSSLESS', 'LOSSLESS', 'HIGH', 'LOW'])
    expect(fallbackChain('DOLBY_ATMOS', false)).toEqual(['HI_RES_LOSSLESS', 'LOSSLESS', 'HIGH', 'LOW'])
    expect(fallbackChain('HIGH')).toEqual(['HIGH', 'LOSSLESS', 'LOW'])
    expect(fallbackChain('LOW')).toEqual(['LOW', 'HIGH'])
    expect(MONOCHROME_QUALITY_ORDER).toEqual(['HI_RES_LOSSLESS', 'LOSSLESS', 'DOLBY_ATMOS', 'HIGH', 'LOW'])
  })
})

describe('Monochrome URL building', () => {
  it('normalizes track ids', () => {
    expect(normalizeTrackId('tracks:123')).toBe('123')
    expect(normalizeTrackId('mono:track:abc')).toBe('abc')
    expect(normalizeTrackId('  abc  ')).toBe('abc')
    expect(isNumericSnowflakeId('1234567890123456789')).toBe(true)
    expect(isNumericSnowflakeId('abc')).toBe(false)
  })
  it('builds listen URLs per tier with session and retry attempts', () => {
    expect(buildListenUrl('abc', 'HI_RES_LOSSLESS', 'sess-1')).toBe('https://apiv2.monochrome.st/listen/abc?q=lossless&s=sess-1')
    expect(buildListenUrl('abc', 'LOSSLESS', 'sess-1', 1)).toBe('https://apiv2.monochrome.st/listen/abc?q=lossless&n=1&s=sess-1')
    expect(buildListenUrl('abc', 'HIGH', '')).toBe('https://apiv2.monochrome.st/listen/abc?q=high')
    expect(buildListenUrl('abc', 'LOW', 's')).toBe('https://apiv2.monochrome.st/listen/abc?q=low&s=s')
    expect(buildDefaultTrackUrl('abc', 'sess')).toBe('https://apiv2.monochrome.st/default/track/abc?s=sess')
    expect(buildDefaultTrackUrl('abc', '')).toBe('https://apiv2.monochrome.st/default/track/abc')
  })
})

describe('Monochrome catalog search parsing', () => {
  it('parses tracks with artistNames / artists / artist fallbacks', () => {
    const body = JSON.stringify({
      tracks: [
        { id: 't1', title: 'First', artistNames: ['A'], albumTitle: 'Alb', duration: 200, artwork: 'https://img/1.jpg', audioQuality: 'FLAC_HIRES', isrc: 'ISRC1', explicit: true },
        { trackId: 't2', title: 'Second', artists: [{ name: 'B', displayName: 'Bee' }], duration: 185000, album: { title: 'Alb2' } },
        { id: 't3', title: 'Third', artist: { name: 'C' }, duration: 0, playable: false },
        { id: 't4', title: 'Fourth', artist: { name: 'D' }, duration: 245 }
      ]
    })
    const res = parseCatalogSearchResponse(body, 25)
    expect(res.length).toBe(3)
    expect(res[0]).toMatchObject({ trackId: 't1', title: 'First', artist: 'A', album: 'Alb', durationSec: 200, thumbnailUrl: 'https://img/1.jpg', sourceQuality: 'FLAC_HIRES', isrc: 'ISRC1', isExplicit: true, isLossless: true, format: 'flac' })
    expect(res[1]).toMatchObject({ trackId: 't2', title: 'Second', artist: 'B', album: 'Alb2', durationSec: 185 })
    expect(res[1].durationText).toBe('3:05')
    expect(res[2]).toMatchObject({ trackId: 't4', title: 'Fourth', artist: 'D', durationSec: 245 })
  })
  it('handles data.items and root array envelopes and bad JSON', () => {
    expect(parseCatalogSearchResponse(JSON.stringify({ data: { items: [{ id: 'x', title: 'X' }] } }), 10).length).toBe(1)
    expect(parseCatalogSearchResponse(JSON.stringify({ items: [{ id: 'y', title: 'Y' }] }), 10).length).toBe(1)
    expect(parseCatalogSearchResponse('not json', 10)).toEqual([])
    expect(parseCatalogSearchResponse('', 10)).toEqual([])
  })
  it('respects the limit', () => {
    const tracks = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, title: `T${i}` }))
    expect(parseCatalogSearchResponse(JSON.stringify({ tracks }), 5).length).toBe(5)
  })
})

describe('Monochrome stream format inference', () => {
  it('detects FLAC via STREAMINFO with estimated kbps', () => {
    const head = buildFlacHead({ sampleRateHz: 96000, channels: 2, bitDepth: 24 })
    const fmt = parseStreamFormat(head, 'audio/flac', 'HI_RES_LOSSLESS')
    expect(fmt).toMatchObject({ codec: 'flac', sampleRateHz: 96000, bitDepth: 24, channels: 2, isLossless: true })
    expect(fmt?.kbps).toBe(Math.floor((96000 * 24 * 2) / 2000))
  })
  it('detects AAC from ftyp / content type', () => {
    const ftyp = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41])
    expect(parseStreamFormat(ftyp, 'audio/mp4', 'HIGH', 320)).toMatchObject({ codec: 'aac', kbps: 320, isLossless: false })
    expect(parseStreamFormat(new Uint8Array(0), 'audio/mp4', 'LOW')).toMatchObject({ codec: 'aac', kbps: 96 })
  })
  it('detects OGG/Opus, MP3 and E-AC-3', () => {
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0])
    expect(parseStreamFormat(ogg, 'audio/ogg', 'HIGH', 160)).toMatchObject({ codec: 'ogg', kbps: 160 })
    const id3 = new Uint8Array([0x49, 0x44, 0x33, 0x04])
    expect(parseStreamFormat(id3, 'audio/mpeg', 'HIGH', 320)).toMatchObject({ codec: 'mp3', kbps: 320 })
    expect(parseStreamFormat(new Uint8Array(0), 'audio/eac3', 'LOSSLESS', 448)).toMatchObject({ codec: 'eac3', kbps: 448, isDolbyAtmos: true, channels: 6 })
  })
  it('rejects HTML/JSON and leading < / { payloads', () => {
    expect(parseStreamFormat(new Uint8Array(0), 'text/html', 'LOSSLESS')).toBeNull()
    expect(parseStreamFormat(new Uint8Array(0), 'application/json', 'LOSSLESS')).toBeNull()
    expect(parseStreamFormat(new TextEncoder().encode('<html>'), 'audio/flac', 'LOSSLESS')).toBeNull()
    expect(parseStreamFormat(new TextEncoder().encode('{"error":"x"}'), 'audio/aac', 'LOSSLESS')).toBeNull()
  })
})

describe('Monochrome session helpers', () => {
  it('normalizes expiry values (seconds, ms, relative)', () => {
    const now = 1_800_000_000
    expect(normalizeSessionExpiryEpochSec(0, now)).toBe(0)
    expect(normalizeSessionExpiryEpochSec(now + 3600, now)).toBe(now + 3600)
    expect(normalizeSessionExpiryEpochSec((now + 3600) * 1000, now)).toBe(now + 3600)
    expect(normalizeSessionExpiryEpochSec(3600, now)).toBe(now + 3600)
  })
  it('validates session tokens with a safety margin', () => {
    const now = 1_800_000_000
    expect(hasValidMonochromeSession('', 0, now)).toBe(false)
    expect(hasValidMonochromeSession('tok', 0, now)).toBe(true)
    expect(hasValidMonochromeSession('tok', now + 30, now)).toBe(false) // within 60s safety margin
    expect(hasValidMonochromeSession('tok', now + 61, now)).toBe(true)
  })
})
