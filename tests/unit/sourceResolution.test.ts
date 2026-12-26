import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import {
  activeForDownloads,
  activeForPlayback,
  buildAllConfigs,
  clearSourceCachesForTests,
  isMonochromeSelectedAnywhere,
  parseAddonConfigs,
  serializeAddonConfigs
} from '../../src/main/sources/SourceRegistry'
import { resolveFromSources, shouldAttemptSubstitution, validateCandidateStream, requestForSettings } from '../../src/main/sources/SourceResolver'
import type { MusicSource, SourceCandidate, SourceStream } from '../../src/main/sources/types'
import type { SourceConfig, SourceKind } from '../../src/shared/types'
import type { SettingsMap } from '../../src/shared/settings'
import { DEFAULT_SETTINGS } from '../../src/main/settings/defaults'

function tmpSettings(overrides: Partial<SettingsMap> = {}): SettingsStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-src-'))
  const store = new SettingsStore(dir)
  if (Object.keys(overrides).length > 0) store.setMany(overrides)
  return store
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface FakeSourceOptions {
  kind: SourceKind
  delayMs?: number
  candidate?: Partial<SourceCandidate>
  stream?: Partial<SourceStream> | null
  searchThrows?: boolean
}

function makeSource(opts: FakeSourceOptions): MusicSource & { calls: number } {
  const src: MusicSource & { calls: number } = {
    configId: `${opts.kind}-fake`,
    kind: opts.kind,
    displayName: opts.kind,
    calls: 0,
    async health() {
      return { ok: true }
    },
    async search() {
      src.calls++
      if (opts.delayMs) await sleep(opts.delayMs)
      if (opts.searchThrows) throw new Error('search failed')
      return [{ trackId: 'cand-1', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200, isLossless: true, album: null, ...opts.candidate }]
    },
    async stream() {
      if (opts.stream === null) return null
      return {
        url: 'https://cdn.example/audio.flac',
        format: { codec: 'flac', bitDepth: 16, sampleRateHz: 44100, isLossless: true, isDolbyAtmos: false },
        headers: {},
        durationSec: 200,
        ...opts.stream
      }
    }
  }
  return src
}

const target = { title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 }

describe('SourceRegistry configs', () => {
  beforeEach(() => clearSourceCachesForTests())

  it('parses and serializes addon configs', () => {
    const configs: SourceConfig[] = [
      {
        id: 'a1',
        kind: 'addon',
        label: 'Home addon',
        baseUrl: 'https://addon.example',
        enabled: true,
        allowDownloads: false,
        checkValidLossless: true,
        supportsLossless: true,
        supportsHiRes: true,
        supportsDolbyAtmos: true,
        customHeaders: { Authorization: 'Bearer x' }
      }
    ]
    const parsed = parseAddonConfigs({ ...DEFAULT_SETTINGS, addon_sources_json: serializeAddonConfigs(configs) })
    expect(parsed).toEqual(configs)
    expect(parseAddonConfigs({ ...DEFAULT_SETTINGS, addon_sources_json: 'garbage' })).toEqual([])
  })

  it('builds configs in rank order: addons, monochrome, jiosaavn, youtube', () => {
    const cfg: SourceConfig = {
      id: 'a1',
      kind: 'addon',
      label: 'A',
      baseUrl: 'https://a.example',
      enabled: true,
      allowDownloads: true,
      checkValidLossless: false,
      supportsLossless: true,
      supportsHiRes: false,
      supportsDolbyAtmos: false,
      customHeaders: {}
    }
    const settings = { ...DEFAULT_SETTINGS, addon_sources_json: serializeAddonConfigs([cfg]), jiosaavn_enabled: true }
    expect(buildAllConfigs(settings).map((c) => c.kind)).toEqual(['addon', 'monochrome', 'jiosaavn', 'youtube'])
  })

  it('detects when Monochrome is selected anywhere', () => {
    expect(isMonochromeSelectedAnywhere(DEFAULT_SETTINGS)).toBe(false)
    expect(isMonochromeSelectedAnywhere({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'MONOCHROME_LOSSLESS' })).toBe(true)
    expect(isMonochromeSelectedAnywhere({ ...DEFAULT_SETTINGS, download_quality: 'MONOCHROME_LOSSLESS' })).toBe(true)
  })

  it('returns active sources for playback and downloads', () => {
    const store = tmpSettings()
    // JioSaavn is enabled out of the box
    expect(activeForPlayback(store).map((s) => s.kind)).toEqual(['jiosaavn', 'youtube'])
    expect(activeForDownloads(store).map((s) => s.kind)).toEqual(['jiosaavn', 'youtube'])

    store.set('jiosaavn_enabled', false)
    expect(activeForPlayback(store).map((s) => s.kind)).toEqual(['youtube'])
    expect(activeForDownloads(store).map((s) => s.kind)).toEqual(['youtube'])

    store.set('jiosaavn_enabled', true)
    expect(activeForPlayback(store).map((s) => s.kind)).toEqual(['jiosaavn', 'youtube'])

    store.set('audio_quality_wifi', 'MONOCHROME_LOSSLESS')
    expect(activeForPlayback(store).map((s) => s.kind)).toEqual(['monochrome', 'jiosaavn', 'youtube'])

    store.set('download_quality', 'MONOCHROME_LOSSLESS')
    expect(activeForDownloads(store).map((s) => s.kind)).toEqual(['monochrome', 'jiosaavn', 'youtube'])

    const addon: SourceConfig = {
      id: 'a1',
      kind: 'addon',
      label: 'A',
      baseUrl: 'https://a.example',
      enabled: true,
      allowDownloads: false,
      checkValidLossless: false,
      supportsLossless: true,
      supportsHiRes: false,
      supportsDolbyAtmos: false,
      customHeaders: {}
    }
    store.set('addon_sources_json', serializeAddonConfigs([addon]))
    expect(activeForPlayback(store).map((s) => s.kind)).toEqual(['addon', 'monochrome', 'jiosaavn', 'youtube'])
    expect(activeForDownloads(store).map((s) => s.kind)).toEqual(['monochrome', 'jiosaavn', 'youtube']) // allowDownloads=false excluded
  })
})

describe('shouldAttemptSubstitution', () => {
  it('only substitutes for lossless or Dolby with at least one non-YouTube source', () => {
    expect(shouldAttemptSubstitution(DEFAULT_SETTINGS, 1)).toBe(true) // lossless + dolby
    expect(shouldAttemptSubstitution({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'HIGH' }, 1)).toBe(true) // dolby on
    expect(shouldAttemptSubstitution({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'HIGH', dolby_atmos: false }, 1)).toBe(false)
    expect(shouldAttemptSubstitution({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'LOW', dolby_atmos: false }, 1)).toBe(false)
    expect(shouldAttemptSubstitution({ ...DEFAULT_SETTINGS, audio_quality_wifi: 'LOW', dolby_atmos: true }, 1)).toBe(true)
    expect(shouldAttemptSubstitution(DEFAULT_SETTINGS, 0)).toBe(false)
  })
})

describe('validateCandidateStream', () => {
  it('accepts a lossless stream for a lossless request', async () => {
    const src = makeSource({ kind: 'monochrome' })
    const res = await validateCandidateStream(src, { trackId: 'c', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 }, target, { kind: 'lossless', wantsDolbyAtmos: true })
    expect(res).not.toBeNull()
  })
  it('rejects preview URLs', async () => {
    const src = makeSource({ kind: 'monochrome', stream: { url: 'https://p.scdn.co/mp3-preview/abc' } })
    expect(await validateCandidateStream(src, { trackId: 'c', title: 'x', artist: 'y' }, target, { kind: 'lossless', wantsDolbyAtmos: false })).toBeNull()
  })
  it('rejects manifest streams', async () => {
    const src = makeSource({ kind: 'addon', stream: { url: 'https://cdn.example/master.m3u8' } })
    expect(await validateCandidateStream(src, { trackId: 'c', title: 'x', artist: 'y' }, target, { kind: 'lossless', wantsDolbyAtmos: false })).toBeNull()
  })
  it('rejects too-short streams for full-length targets', async () => {
    const src = makeSource({ kind: 'monochrome', stream: { durationSec: 30 } })
    expect(await validateCandidateStream(src, { trackId: 'c', title: 'x', artist: 'y', durationSec: 30 }, target, { kind: 'lossless', wantsDolbyAtmos: false })).toBeNull()
  })
  it('rejects low-bitrate lossy streams when lossless was requested', async () => {
    const src = makeSource({ kind: 'monochrome', stream: { format: { codec: 'aac', kbps: 96, isLossless: false }, durationSec: 200 } })
    expect(await validateCandidateStream(src, { trackId: 'c', title: 'x', artist: 'y' }, target, { kind: 'lossless', wantsDolbyAtmos: false })).toBeNull()
  })
  it('accepts 320kbps lossy or Dolby Atmos substitutes', async () => {
    const high = makeSource({ kind: 'jiosaavn', stream: { format: { codec: 'aac', kbps: 320, isLossless: false }, durationSec: 200 } })
    expect(await validateCandidateStream(high, { trackId: 'c', title: 'x', artist: 'y' }, target, { kind: 'lossless', wantsDolbyAtmos: false })).not.toBeNull()
    const atmos = makeSource({ kind: 'addon', stream: { format: { codec: 'eac3-joc', isDolbyAtmos: true, isLossless: false }, durationSec: 200 } })
    expect(await validateCandidateStream(atmos, { trackId: 'c', title: 'x', artist: 'y' }, target, { kind: 'lossless', wantsDolbyAtmos: true })).not.toBeNull()
  })
  it('returns null when the source has no stream', async () => {
    const src = makeSource({ kind: 'monochrome', stream: null })
    expect(await validateCandidateStream(src, { trackId: 'c', title: 'x', artist: 'y' }, target, { kind: 'lossless', wantsDolbyAtmos: false })).toBeNull()
  })
})

describe('resolveFromSources ranked racing', () => {
  const request = { kind: 'lossless', wantsDolbyAtmos: false } as const

  it('prefers the higher-ranked source when it answers within the grace window', async () => {
    const low = makeSource({ kind: 'jiosaavn', delayMs: 5, stream: { format: { codec: 'aac', kbps: 320, isLossless: false } } })
    const high = makeSource({ kind: 'monochrome', delayMs: 60 })
    const res = await resolveFromSources([high, low], target, request, { graceMs: 300 })
    expect(res?.sourceKind).toBe('monochrome')
    expect(res?.sourceName).toBe('monochrome')
  })

  it('falls back to the lower-ranked result after the grace window expires', async () => {
    const low = makeSource({ kind: 'jiosaavn', delayMs: 5, stream: { format: { codec: 'aac', kbps: 320, isLossless: false } } })
    const high = makeSource({ kind: 'monochrome', delayMs: 800 })
    const startedAt = Date.now()
    const res = await resolveFromSources([high, low], target, request, { graceMs: 80 })
    expect(res?.sourceKind).toBe('jiosaavn')
    expect(Date.now() - startedAt).toBeLessThan(700)
  })

  it('returns null when all sources fail or find nothing', async () => {
    const failing = makeSource({ kind: 'monochrome', searchThrows: true })
    const empty = makeSource({ kind: 'jiosaavn', stream: null })
    expect(await resolveFromSources([failing, empty], target, request, { graceMs: 50 })).toBeNull()
    expect(await resolveFromSources([], target, request)).toBeNull()
  })

  it('still waits for a higher-ranked source that returns a stream later within the grace window', async () => {
    const mid = makeSource({ kind: 'jiosaavn', delayMs: 5, stream: { format: { codec: 'aac', kbps: 320, isLossless: false } } })
    const top = makeSource({ kind: 'addon', delayMs: 100 })
    const bottom = makeSource({ kind: 'youtube', delayMs: 5 })
    const res = await resolveFromSources([top, mid, bottom], target, request, { graceMs: 400 })
    expect(res?.sourceKind).toBe('addon')
  })
})

describe('requestForSettings defaults', () => {
  it('defaults to lossless with Dolby preference', () => {
    expect(requestForSettings(DEFAULT_SETTINGS)).toEqual({ kind: 'lossless', wantsDolbyAtmos: true })
  })
})
