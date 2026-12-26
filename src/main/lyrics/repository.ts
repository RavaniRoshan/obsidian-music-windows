/**
 * Port of Android core/data/lyrics/LyricsRepository.kt.
 * Runs enabled lyrics providers in parallel and returns the best result following the user's
 * provider order and word-sync preference, with in-memory + SQLite caching.
 */
import fs from 'node:fs'
import type { LyricsLine, LyricsResult } from '../../shared/types'
import { DEFAULT_LYRICS_ORDER, LYRICS_SOURCES, OFFERED_LYRICS_SOURCES, lyricsSourceLabel } from '../../shared/lyrics'
import { cacheGet, cacheSet } from '../db/repositories/misc'
import { log } from '../logging/logger'
import { artistForLyricsSearch, forLyricsSearch, parseEnhancedLrc, parseLrc } from './parsers'
import { withBackgroundVocals } from '../../shared/lyricsModels'
import {
  fetchBetterLyrics,
  fetchBetterLyricsPortato,
  fetchBiniLyrics,
  fetchGenius,
  fetchKuGou,
  fetchLrcLib,
  fetchLrcRed,
  fetchLyricsPlus,
  fetchMegalobiz,
  fetchMusixmatch,
  fetchPaxSenix,
  fetchPaxSenixMusixmatch,
  fetchPaxSenixSpotify,
  fetchUnison,
  fetchYouTubeTranscript,
  identifyBiniLyrics,
  type LyricsProviderContext,
  type LyricsProviderFn
} from './providers'
import { getLyricsFromYouTubeMusic } from '../sources/youtube/YouTubeMusicClient'
import type { LyricsFetchResponse, LyricsSourceState } from '../../shared/lyrics'

const TAG = 'LyricsRepository'
const IDENTIFY_TIMEOUT_MS = 2500
const PROVIDER_TIMEOUT_MS = 12_000
const MAX_MEMORY_CACHE = 48

const memoryCache = new Map<string, LyricsResult>()
const isrcMemory = new Map<string, string>()

function memoryGet(key: string): LyricsResult | null {
  const v = memoryCache.get(key)
  if (!v) return null
  // refresh LRU position
  memoryCache.delete(key)
  memoryCache.set(key, v)
  return v
}

function memoryPut(key: string, value: LyricsResult): void {
  memoryCache.set(key, value)
  while (memoryCache.size > MAX_MEMORY_CACHE) {
    const first = memoryCache.keys().next().value
    if (first === undefined) break
    memoryCache.delete(first)
  }
}

async function fetchYouTubeMusicProvider(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const text = await getLyricsFromYouTubeMusic(ctx.videoId)
  if (!text) return null
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => ({ timeMs: 0, text: l }))
  return lines.length > 0 ? lines : null
}

export const PROVIDERS: Record<string, LyricsProviderFn> = {
  LRC_RED: fetchLrcRed,
  BINI_LYRICS: fetchBiniLyrics,
  BETTER_LYRICS: fetchBetterLyrics,
  BETTER_LYRICS_PORTATO: fetchBetterLyricsPortato,
  PAXSENIX: fetchPaxSenix,
  PAXSENIX_SPOTIFY: fetchPaxSenixSpotify,
  PAXSENIX_MUSIXMATCH: fetchPaxSenixMusixmatch,
  LYRICS_PLUS: fetchLyricsPlus,
  UNISON: fetchUnison,
  YOUTUBE_TRANSCRIPT: fetchYouTubeTranscript,
  YOUTUBE_MUSIC: fetchYouTubeMusicProvider,
  MEGALOBIZ: fetchMegalobiz,
  KUGOU: fetchKuGou,
  LRCLIB: fetchLrcLib,
  MUSIXMATCH: fetchMusixmatch,
  GENIUS: fetchGenius
}

export interface LyricsQuery {
  videoId: string
  title: string
  artist: string
  durationMs: number
  album?: string | null
  isrc?: string | null
  /** Enabled provider keys; null = all offered providers. */
  sources?: string[] | null
  /** Priority order; null = the app's default order. */
  order?: string[] | null
  prioritizeSyllableSync?: boolean
  /** For local files: path of the audio file (used to find a sidecar .lrc). */
  localPath?: string | null
  /** Fetch from one specific provider on demand. */
  forceSource?: string | null
  /** Bypass caches (used when retrying a provider). */
  bypassCache?: boolean
}

/** Reads a sidecar `.lrc` next to a local audio file, if present. */
export function readSidecarLyrics(localPath?: string | null): LyricsLine[] | null {
  if (!localPath) return null
  try {
    const base = localPath.replace(/\.[^./\\]+$/, '')
    for (const ext of ['.lrc', '.LRC']) {
      const candidate = base + ext
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8')
        const enhanced = parseEnhancedLrc(raw)
        const lines = enhanced.length > 0 ? enhanced : parseLrc(raw)
        if (lines.some((l) => l.text.trim().length > 0)) return lines
      }
    }
  } catch {
    // ignore unreadable sidecar
  }
  return null
}

export function lyricsOrderFromSettings(sources: string[] | null | undefined, order: string[] | null | undefined): string[] {
  const offered = new Set(OFFERED_LYRICS_SOURCES.map((s) => s.key))
  const enabled = sources == null ? offered : new Set(sources.filter((s) => offered.has(s)))
  const base = order && order.length > 0 ? order : DEFAULT_LYRICS_ORDER
  const ordered = base.filter((k) => enabled.has(k))
  for (const k of DEFAULT_LYRICS_ORDER) {
    if (enabled.has(k) && !ordered.includes(k)) ordered.push(k)
  }
  return Array.from(new Set(ordered))
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    let done = false
    const timer = setTimeout(() => {
      if (!done) {
        done = true
        resolve(null)
      }
    }, ms)
    promise
      .then((value) => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(value)
      })
      .catch(() => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(null)
      })
  })
}

function linesHaveTime(lines: LyricsLine[]): boolean {
  return lines.some((l) => l.timeMs > 0)
}

function linesHaveWords(lines: LyricsLine[]): boolean {
  return lines.some((l) => (l.words?.length ?? 0) > 0)
}

function buildContext(params: LyricsQuery, isrc: string | null): LyricsProviderContext {
  return {
    videoId: params.videoId,
    title: params.title,
    artist: params.artist,
    durationMs: params.durationMs,
    album: params.album ?? null,
    isrc: isrc ?? params.isrc ?? null
  }
}

async function fetchFromProvider(source: string, ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const fn = PROVIDERS[source]
  if (!fn) return null
  const lines = await withTimeout(Promise.resolve().then(() => fn(ctx)), PROVIDER_TIMEOUT_MS)
  if (!lines) return null
  return lines.some((l) => l.text.trim().length > 0) ? lines : null
}

function cacheKeyFor(params: LyricsQuery): string {
  return `lyrics:v1:${params.videoId}`
}

function persistCache(params: LyricsQuery, result: LyricsResult): void {
  try {
    cacheSet('lyrics_cache', cacheKeyFor(params), JSON.stringify(result), result.source)
  } catch (error) {
    log.warn(TAG, `Could not cache lyrics: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function readPersistedCache(params: LyricsQuery): LyricsResult | null {
  try {
    const raw = cacheGet('lyrics_cache', cacheKeyFor(params))
    if (!raw) return null
    const parsed = JSON.parse(raw) as LyricsResult
    if (!parsed || !Array.isArray(parsed.lines)) return null
    return parsed
  } catch {
    return null
  }
}

async function identifyIsrc(params: LyricsQuery, sequence: string[]): Promise<string | null> {
  if (params.isrc && params.isrc.trim()) return params.isrc.trim()
  if (isrcMemory.has(params.videoId)) return isrcMemory.get(params.videoId) ?? null
  const needsIsrc = sequence.some((s) => s === 'BINI_LYRICS' || s === 'LRC_RED' || s === 'LYRICS_PLUS')
  if (!needsIsrc) return null
  try {
    const hit = await withTimeout(
      identifyBiniLyrics({
        title: forLyricsSearch(params.title),
        artist: artistForLyricsSearch(params.artist),
        durationMs: params.durationMs,
        album: params.album ?? null
      }),
      IDENTIFY_TIMEOUT_MS
    )
    if (hit?.isrc && hit.isrc.trim()) {
      isrcMemory.set(params.videoId, hit.isrc.trim())
      if (isrcMemory.size > 100) {
        const first = isrcMemory.keys().next().value
        if (first !== undefined) isrcMemory.delete(first)
      }
      return hit.isrc.trim()
    }
  } catch {
    // identify is best-effort
  }
  return null
}

/** Fetches lyrics for one specific provider (used by the provider picker / retry UI). */
export async function fetchLyricsFromSource(source: string, params: LyricsQuery): Promise<LyricsResult | null> {
  const known = await identifyIsrc(params, [source])
  const ctx = buildContext(params, known)
  const lines = await fetchFromProvider(source, ctx)
  if (!lines) return null
  return { source, sourceLabel: lyricsSourceLabel(source), lines: withBackgroundVocals(lines) }
}

/** Main lyrics entry point. */
export async function fetchLyrics(params: LyricsQuery): Promise<LyricsFetchResponse> {
  // 1) Local sidecar .lrc wins for local files
  const localLines = readSidecarLyrics(params.localPath)
  if (localLines) {
    return {
      result: { source: 'LOCAL', sourceLabel: 'Local .lrc file', lines: localLines },
      providerStates: []
    }
  }

  // 2) Cache (skip when a specific provider or cache bypass was requested)
  if (!params.forceSource && !params.bypassCache) {
    const mem = memoryGet(cacheKeyFor(params))
    if (mem) return { result: { ...mem, fromCache: true }, providerStates: [] }
    const persisted = readPersistedCache(params)
    if (persisted) {
      memoryPut(cacheKeyFor(params), persisted)
      return { result: { ...persisted, fromCache: true }, providerStates: [] }
    }
  }

  // 3) Specific provider on demand
  if (params.forceSource) {
    const source = params.forceSource
    const result = await fetchLyricsFromSource(source, params)
    if (result) {
      memoryPut(cacheKeyFor(params), result)
      persistCache(params, result)
      return { result, providerStates: [{ source, state: 'found' }] }
    }
    return { result: null, providerStates: [{ source, state: 'empty' }] }
  }

  const sequence = lyricsOrderFromSettings(params.sources, params.order)
  if (sequence.length === 0) {
    return { result: null, providerStates: [], error: 'No lyrics providers are enabled' }
  }

  const isrc = await identifyIsrc(params, sequence)
  const ctx = buildContext(params, isrc)

  // 4) Start every provider concurrently
  const providerStates = new Map<string, LyricsSourceState>()
  for (const source of sequence) providerStates.set(source, { source, state: 'pending' })

  const tasks = sequence.map((source) => ({
    source,
    promise: fetchFromProvider(source, ctx)
      .then((lines) => {
        providerStates.set(source, { source, state: lines ? 'found' : 'empty' })
        return lines ? withBackgroundVocals(lines) : null
      })
      .catch(() => {
        providerStates.set(source, { source, state: 'empty' })
        return null
      })
  }))

  let lineSynced: LyricsResult | null = null
  let winner: LyricsResult | null = null
  const prioritizeWords = params.prioritizeSyllableSync === true

  for (const { source, promise } of tasks) {
    const lines = await promise
    if (!lines) continue
    const result: LyricsResult = { source, sourceLabel: lyricsSourceLabel(source), lines }
    if (linesHaveWords(lines)) {
      winner = result
      break
    }
    if (!prioritizeWords && linesHaveTime(lines)) {
      winner = result
      break
    }
    if (lineSynced === null) lineSynced = result
  }
  winner = winner ?? lineSynced

  // Any provider not yet resolved is cancelled for this request
  const states: LyricsSourceState[] = sequence.map((source) => {
    const st = providerStates.get(source)
    if (st && st.state === 'pending') return { source, state: 'cancelled' }
    return st ?? { source, state: 'cancelled' }
  })

  if (winner) {
    memoryPut(cacheKeyFor(params), winner)
    persistCache(params, winner)
    log.info(TAG, `Lyrics for "${params.title}" from ${winner.source} (${winner.lines.length} lines)`)
  }
  return { result: winner, providerStates: states }
}

export function clearLyricsCaches(): void {
  memoryCache.clear()
  isrcMemory.clear()
}

export { LYRICS_SOURCES }
