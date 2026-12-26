import { describe, expect, it } from 'vitest'
import {
  ADDON_ATMOS_HINT,
  addonManifestFromJson,
  addonStreamFromJson,
  addonStreamFromResponse,
  addonTrackFromJson,
  addonTrackIsHiRes,
  addonTrackIsLossless,
  manifestDisplayName,
  manifestIsPlayable,
  manifestSupportsDolbyAtmos,
  manifestSupportsHiRes,
  manifestSupportsLossless,
  streamBits,
  streamIsDolbyAtmos,
  streamIsLossless,
  streamKbps,
  streamQualityText,
  streamResolvedUrl,
  streamSampleRateHz
} from '../../src/main/sources/addon/AddonModels'
import { detectAddonFormat, extractAddonErrorMessage, manifestUrl, normalizeBase, normalizeStoredUrl } from '../../src/main/sources/addon/SourceFormats'
import { extractAddonTrackArray, matchTier } from '../../src/main/sources/addon/AddonClient'

describe('Addon manifest parsing', () => {
  it('parses a REST manifest with settings and capabilities', () => {
    const m = addonManifestFromJson({
      id: 'myaddon',
      name: 'My Addon',
      version: '1.2.3',
      resources: ['search', 'stream'],
      settings: [
        { key: 'quality', default: 'FLAC', options: ['128', '320', 'FLAC', 'Hi-Res', 'Atmos'] },
        { key: 'atmos', default: 'off', options: ['off', 'on'] }
      ],
      allowDownloads: false,
      lossless: true,
      hiRes: true,
      atmos: true
    })
    expect(m.id).toBe('myaddon')
    expect(m.name).toBe('My Addon')
    expect(m.version).toBe('1.2.3')
    expect(m.protocol).toBe('REST')
    expect(m.resources).toEqual(['search', 'stream'])
    expect(m.settings).toHaveLength(2)
    expect(m.settings[0].options).toEqual(['128', '320', 'FLAC', 'Hi-Res', 'Atmos'])
    expect(m.settings[0].defaultValue).toBe('FLAC')
    expect(m.downloadsAllowed).toBe(false)
    expect(m.capabilitiesLossless).toBe(true)
    expect(m.capabilitiesHiRes).toBe(true)
    expect(m.capabilitiesDolbyAtmos).toBe(true)
    expect(manifestDisplayName(m)).toBe('My Addon')
    expect(manifestIsPlayable(m)).toBe(true)
    expect(manifestSupportsLossless(m)).toBe(true)
    expect(manifestSupportsHiRes(m)).toBe(true)
    expect(manifestSupportsDolbyAtmos(m)).toBe(true)
  })

  it('parses an OpenSubsonic ping envelope', () => {
    const m = addonManifestFromJson({ 'subsonic-response': { status: 'ok', type: 'navidrome', serverVersion: '0.52.5' } })
    expect(m.protocol).toBe('OPENSUBSONIC')
    expect(m.name).toBe('navidrome')
    expect(m.id).toBe('navidrome')
    expect(m.version).toBe('0.52.5')
    expect(m.resources).toEqual(['search', 'stream'])
    expect(manifestSupportsLossless(m)).toBe(true)
  })

  it('parses a Jellyfin public system info response', () => {
    const m = addonManifestFromJson({ ServerName: 'MyJellyfin', Id: 'abc123', Version: '10.9.0' })
    expect(m.protocol).toBe('JELLYFIN')
    expect(m.name).toBe('MyJellyfin')
    expect(m.id).toBe('abc123')
    expect(m.version).toBe('10.9.0')
    expect(manifestSupportsLossless(m)).toBe(true)
  })

  it('infers Atmos / Hi-Res / Lossless support from setting options', () => {
    const m = addonManifestFromJson({
      id: 'x',
      name: 'X',
      settings: [{ key: 'quality', options: ['low', 'high', 'Hi-Res', 'Dolby Atmos'] }]
    })
    expect(manifestSupportsDolbyAtmos(m)).toBe(true)
    expect(manifestSupportsHiRes(m)).toBe(true)
    expect(manifestSupportsLossless(m)).toBe(true)

    const lowOnly = addonManifestFromJson({ id: 'y', name: 'Y', settings: [{ key: 'quality', options: ['low', 'high'] }] })
    expect(manifestSupportsDolbyAtmos(lowOnly)).toBe(false)
    expect(manifestSupportsHiRes(lowOnly)).toBe(false)
    expect(manifestSupportsLossless(lowOnly)).toBe(false)

    const atmosSetting = addonManifestFromJson({ id: 'z', name: 'Z', settings: [{ key: 'atmos', options: ['off', 'on'] }] })
    expect(manifestSupportsDolbyAtmos(atmosSetting)).toBe(true)
    expect(manifestSupportsLossless(atmosSetting)).toBe(false)
  })

  it('honours resources: playable requires search', () => {
    const m = addonManifestFromJson({ id: 'p', name: 'Podcasts', resources: ['podcasts'] })
    expect(manifestIsPlayable(m)).toBe(false)
    expect(manifestIsPlayable(addonManifestFromJson({ id: 'q', name: 'Q' }))).toBe(true)
  })
})

describe('Addon URL normalization and detection', () => {
  it('normalizes base and stored URLs', () => {
    expect(normalizeBase('https://example.com/')).toBe('https://example.com')
    expect(normalizeBase('https://example.com/manifest.json/')).toBe('https://example.com')
    expect(normalizeBase('https://example.com/api/manifest.json')).toBe('https://example.com/api')
    expect(normalizeBase('https://example.com/api?token=abc')).toBe('https://example.com/api')
    expect(normalizeStoredUrl('https://example.com/api/manifest.json?token=abc')).toBe('https://example.com/api?token=abc')
    expect(manifestUrl('https://example.com')).toBe('https://example.com/manifest.json')
  })

  it('detects valid manifests and rejects non-manifests', () => {
    const ok = detectAddonFormat(JSON.stringify({ id: 'a', name: 'A', version: '1', resources: ['search'] }), 'https://a.example')
    expect(ok.kind).toBe('addon')
    if (ok.kind === 'addon') expect(ok.manifest.name).toBe('A')

    const okPing = detectAddonFormat(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), 'https://s.example')
    expect(okPing.kind).toBe('addon')

    const list = detectAddonFormat('[{"id":"x"}]', 'https://a.example')
    expect(list).toMatchObject({ kind: 'unsupported', reason: expect.stringContaining('must be a JSON object') })

    const html = detectAddonFormat('<html><body>hi</body></html>', 'https://a.example')
    expect(html).toMatchObject({ kind: 'unsupported', reason: expect.stringContaining('valid JSON') })

    const empty = detectAddonFormat('', 'https://a.example')
    expect(empty).toMatchObject({ kind: 'unsupported' })

    const errorJson = detectAddonFormat(JSON.stringify({ error: 'Server is disabled' }), 'https://a.example')
    expect(errorJson).toMatchObject({ kind: 'unsupported', reason: 'Server is disabled' })

    const notManifest = detectAddonFormat(JSON.stringify({ hello: 'world' }), 'https://a.example')
    expect(notManifest).toMatchObject({ kind: 'unsupported', reason: expect.stringContaining('not an addon manifest') })

    const noSearch = detectAddonFormat(JSON.stringify({ id: 'p', name: 'P', resources: ['podcasts'] }), 'https://a.example')
    expect(noSearch).toMatchObject({ kind: 'unsupported', reason: expect.stringContaining('requires search capability') })
  })

  it('extracts addon error messages', () => {
    expect(extractAddonErrorMessage({ error: ' Nope ' })).toBe('Nope')
    expect(extractAddonErrorMessage({ error: { message: 'Nested error' } })).toBe('Nested error')
    expect(extractAddonErrorMessage({ success: false, message: 'Failed' })).toBe('Failed')
    expect(extractAddonErrorMessage({ ok: true })).toBeNull()
  })
})

describe('AddonClient.matchTier', () => {
  it('maps lossless requests to the best declared lossless option', () => {
    expect(matchTier('lossless', ['128', '320', 'FLAC', 'Hi-Res', 'Master'])).toBe('Hi-Res')
    expect(matchTier('lossless', ['128', '320', 'FLAC'])).toBe('FLAC')
    expect(matchTier('lossless', ['128', '320', 'Hi-Res', 'Dolby Atmos'])).toBe('Hi-Res')
  })
  it('prefers Atmos when requested', () => {
    expect(matchTier('lossless', ['FLAC', 'Dolby Atmos'], true)).toBe('Dolby Atmos')
    expect(matchTier('lossless', ['FLAC', 'Dolby Atmos'], false)).toBe('FLAC')
  })
  it('maps high and low requests', () => {
    expect(matchTier('high', ['128', '320', 'FLAC'])).toBe('320')
    expect(matchTier('low', ['64', '128', '320'])).toBe('128')
    expect(matchTier('high', [])).toBeNull()
    expect(matchTier('custom', ['a', 'custom'])).toBe('custom')
  })
})

describe('AddonTrack parsing', () => {
  it('parses names, artists, durations and quality hints', () => {
    const t = addonTrackFromJson({
      id: 't1',
      title: 'Song Title',
      artists: [{ name: 'Artist One' }, { name: 'Artist Two' }],
      album: { name: 'Album X' },
      durationMs: 201000,
      artworkURL: 'https://img/cover.jpg',
      format: 'flac',
      audioQuality: '24-bit/96kHz',
      isrc: 'US1234567890'
    })
    expect(t.id).toBe('t1')
    expect(t.title).toBe('Song Title')
    expect(t.artist).toBe('Artist One, Artist Two')
    expect(t.album).toBe('Album X')
    expect(t.durationSec).toBe(201)
    expect(t.artworkURL).toBe('https://img/cover.jpg')
    expect(addonTrackIsHiRes(t)).toBe(true)
    expect(addonTrackIsLossless(t)).toBe(true)
    expect(t.isrc).toBe('US1234567890')
  })
  it('parses RunTimeTicks and detection of atmos', () => {
    const t = addonTrackFromJson({ Id: 'j1', Name: 'Jelly Song', Artists: ['Someone'], RunTimeTicks: 1800000000, audioQuality: 'Dolby Atmos' })
    expect(t.id).toBe('j1')
    expect(t.title).toBe('Jelly Song')
    expect(t.artist).toBe('Someone')
    expect(t.durationSec).toBe(180)
    expect(t.isDolbyAtmos).toBe(true)
    expect(addonTrackIsLossless(t)).toBe(false)
  })
  it('detects lossy tracks', () => {
    const t = addonTrackFromJson({ id: 'a', title: 'A', artist: 'B', durationSec: 200, audioQuality: '320kbps' })
    expect(addonTrackIsLossless(t)).toBe(false)
    expect(addonTrackIsHiRes(t)).toBe(false)
    expect(t.durationSec).toBe(200)
  })
})

describe('AddonStream parsing', () => {
  it('parses direct stream JSON', () => {
    const s = addonStreamFromJson({
      url: 'https://cdn.example/audio.flac',
      format: 'flac',
      quality: '24-bit/96kHz',
      bitrate: 2400000,
      sampleRate: 96000,
      bitDepth: 24,
      headers: { Authorization: 'Bearer x' }
    })
    expect(streamResolvedUrl(s)).toBe('https://cdn.example/audio.flac')
    expect(streamIsLossless(s)).toBe(true)
    expect(streamBits(s)).toBe(24)
    expect(streamSampleRateHz(s)).toBe(96000)
    expect(streamKbps(s)).toBe(2400)
    expect(s.headers).toEqual({ Authorization: 'Bearer x' })
  })

  it('picks the best stream from an array (prefers lossless, then atmos when requested)', () => {
    const json = {
      streams: [
        { url: 'https://cdn/a.mp3', format: 'mp3', bitrate: 128 },
        { url: 'https://cdn/a.flac', format: 'flac', quality: '24-bit/96kHz' },
        { url: 'https://cdn/a.eac3', format: 'eac3', audioQuality: 'Dolby Atmos', bitrate: 768 }
      ]
    }
    const bestLossless = addonStreamFromResponse(json, 'lossless', false)
    expect(streamResolvedUrl(bestLossless)).toBe('https://cdn/a.flac')
    expect(streamIsLossless(bestLossless)).toBe(true)
    const bestAtmos = addonStreamFromResponse(json, 'lossless', true)
    expect(streamResolvedUrl(bestAtmos)).toBe('https://cdn/a.eac3')
    expect(streamIsDolbyAtmos(bestAtmos)).toBe(true)
    expect(streamIsLossless(bestAtmos)).toBe(false)
  })

  it('unwraps data/result envelopes and handles string entries', () => {
    expect(streamResolvedUrl(addonStreamFromResponse({ data: { url: 'https://x/1.flac' } }, 'lossless'))).toBe('https://x/1.flac')
    expect(streamResolvedUrl(addonStreamFromResponse({ result: { sources: ['https://x/2.mp3'] } }, 'high'))).toBe('https://x/2.mp3')
  })

  it('builds data URLs for embedded manifests and fails when no URL exists', () => {
    const hls = addonStreamFromJson({ manifest: '#EXTM3U\n#EXTINF:1\na' })
    expect(streamResolvedUrl(hls)).toMatch(/^data:application\/vnd\.apple\.mpegurl;base64,/)
    const none = addonStreamFromJson({ quality: 'FLAC' })
    expect(streamResolvedUrl(none)).toBeNull()
    expect(streamQualityText(addonStreamFromJson({ quality: 'a', streamQuality: 'b', audioQuality: 'c', format: 'd' }))).toBe('a b c d')
  })

    it('atmos hint regex matches typical labels', () => {
    for (const label of ['Dolby Atmos', 'E-AC-3 JOC', 'EAC3', 'AC-4', 'truehd', '360 RA', 'Spatial Audio']) {
      expect(ADDON_ATMOS_HINT.test(label), label).toBe(true)
    }
    expect(ADDON_ATMOS_HINT.test('FLAC 16-bit')).toBe(false)
  })
})

describe('extractAddonTrackArray', () => {
  const track = (id: string) => ({ id, title: `Title ${id}`, artist: 'A' })
  it('handles top-level arrays', () => {
    expect(extractAddonTrackArray(JSON.stringify([track('a'), track('b')])).map((t) => t.id)).toEqual(['a', 'b'])
  })
  it('handles named arrays and envelopes', () => {
    expect(extractAddonTrackArray(JSON.stringify({ tracks: [track('t')] })).map((t) => t.id)).toEqual(['t'])
    expect(extractAddonTrackArray(JSON.stringify({ items: [track('i')] })).map((t) => t.id)).toEqual(['i'])
    expect(extractAddonTrackArray(JSON.stringify({ data: { items: [track('d')] } })).map((t) => t.id)).toEqual(['d'])
    expect(extractAddonTrackArray(JSON.stringify({ results: [track('r')] })).map((t) => t.id)).toEqual(['r'])
  })
  it('handles OpenSubsonic and Jellyfin shapes', () => {
    const sub = { 'subsonic-response': { searchResult3: { song: [track('s1')] } } }
    expect(extractAddonTrackArray(JSON.stringify(sub)).map((t) => t.id)).toEqual(['s1'])
    const subSingle = { 'subsonic-response': { searchResult2: { song: track('s2') } } }
    expect(extractAddonTrackArray(JSON.stringify(subSingle)).map((t) => t.id)).toEqual(['s2'])
    expect(extractAddonTrackArray(JSON.stringify({ Items: [track('j1')] })).map((t) => t.id)).toEqual(['j1'])
  })
  it('throws on addon error payloads and rejects non-JSON', () => {
    expect(() => extractAddonTrackArray(JSON.stringify({ error: 'boom' }))).toThrow('boom')
    expect(() => extractAddonTrackArray('<html>nope</html>')).toThrow(/non-JSON/i)
    expect(extractAddonTrackArray('')).toEqual([])
  })
})
