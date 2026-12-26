import type { AudioQuality, SourceKind, StreamFormat, Track } from '../../shared/types'
import type { SettingsMap } from '../../shared/settings'
import { log } from '../logging/logger'
import type { SettingsStore } from '../settings/SettingsStore'
import { isManifestUrl } from './addon/AddonSource'
import { activeForDownloads, activeForPlayback } from './SourceRegistry'
import { MIN_FULL_TRACK_SEC, isPreviewUrl, queries, ranked, type TrackTarget } from './TrackMatcher'
import { isBetterQuality } from './QualityTier'
import type { MusicSource, SourceCandidate, SourceStream, StreamRequest } from './types'
import { resolveYouTubeStream } from './youtube/YouTubeStreamResolver'

const TAG = 'SourceResolver'

export const HIGHER_RANK_GRACE_MS = 1500
export const SUBSTITUTION_SOURCE_BUDGET_MS = 10_000

export interface ResolvedSourceStream extends SourceStream {
  sourceKind: SourceKind
  sourceName: string
}

/** Mirrors SourceResolver.requestForNow() / AudioQuality semantics. */
export function requestForSettings(settings: SettingsMap): StreamRequest {
  const wantsDolby = settings.dolby_atmos === true
  const quality: AudioQuality = settings.audio_quality_wifi ?? 'LOSSLESS'
  switch (quality) {
    case 'LOW':
      return { kind: 'capped', maxKbps: 96, wantsDolbyAtmos: wantsDolby }
    case 'MEDIUM':
      return { kind: 'capped', maxKbps: 192, wantsDolbyAtmos: wantsDolby }
    case 'HIGH':
      return { kind: 'best', wantsDolbyAtmos: wantsDolby }
    case 'LOSSLESS':
    case 'MONOCHROME_LOSSLESS':
    default:
      return { kind: 'lossless', wantsDolbyAtmos: wantsDolby }
  }
}

export function wantsLossless(settings: SettingsMap): boolean {
  return settings.audio_quality_wifi === 'LOSSLESS' || settings.audio_quality_wifi === 'MONOCHROME_LOSSLESS'
}

export function targetForTrack(track: Track): TrackTarget {
  return {
    title: track.title,
    artist: track.artist,
    durationSec: track.durationSec ?? null,
    album: track.album ?? null
  }
}

/**
 * Port of shouldTriggerPlaybackUpgrade: only attempt non-YouTube sources when the user wants
 * lossless or Dolby Atmos, and at least one non-YouTube source is active.
 */
export function shouldAttemptSubstitution(settings: SettingsMap, nonYouTubeCount: number): boolean {
  return (wantsLossless(settings) || settings.dolby_atmos === true) && nonYouTubeCount > 0
}

/** Validates a stream candidate: not a preview, not a manifest, long enough, and good quality. */
export async function validateCandidateStream(
  source: MusicSource,
  candidate: SourceCandidate,
  target: TrackTarget,
  request: StreamRequest,
  options: { allowManifests?: boolean } = {}
): Promise<SourceStream | null> {
  const stream = await source.stream(candidate.trackId, request)
  if (!stream) return null
  if (isPreviewUrl(stream.url)) {
    log.warn(TAG, `${source.displayName} returned a preview URL for '${target.title}'; skipping`)
    return null
  }
  if (isManifestUrl(stream.url) && options.allowManifests !== true) {
    log.warn(TAG, `${source.displayName} returned a manifest stream for '${target.title}'; skipping for download`)
    return null
  }
  const streamDuration = stream.durationSec ?? candidate.durationSec ?? null
  if (streamDuration != null && streamDuration <= MIN_FULL_TRACK_SEC) {
    if (target.durationSec == null || target.durationSec > MIN_FULL_TRACK_SEC) {
      log.warn(TAG, `${source.displayName} stream too short (${streamDuration}s) for '${target.title}'; skipping`)
      return null
    }
  }
  if (request.kind === 'lossless' && !(stream.format.isLossless === true || stream.format.isDolbyAtmos === true)) {
    // Don't accept a low-bitrate lossy substitute when Lossless was requested; YouTube is better.
    if ((stream.format.kbps ?? 0) < 256) {
      return null
    }
  }
  return stream
}

function pickBetter(current: SourceStream | null, candidate: SourceStream, request: StreamRequest): SourceStream {
  if (!current) return candidate
  const wantsLossless = request.kind === 'lossless'
  const candBetter = isBetterQuality(candidate.format, current.format, request.wantsDolbyAtmos, wantsLossless)
  if (candBetter) return candidate
  return current
}


/** Searches a source and resolves its best matching candidate stream. */
export async function matchAndStream(
  source: MusicSource,
  target: TrackTarget,
  request: StreamRequest,
  maxCandidates: number = 3,
  allowManifests: boolean = true
): Promise<SourceStream | null> {
  const queryList = queries(target)
  const tried = new Set<string>()
  for (const q of queryList) {
    if (!q.trim()) continue
    let results: SourceCandidate[]
    try {
      results = await source.search(q, 10, request)
    } catch (error) {
      log.warn(TAG, `${source.displayName} search failed for '${q}': ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    const cands = ranked(results, target, request.wantsDolbyAtmos)
      .slice(0, maxCandidates)
      .filter((c) => !tried.has(c.trackId))
    if (cands.length === 0) continue
    cands.forEach((c) => tried.add(c.trackId))
    const settled = await Promise.allSettled(cands.map((c) => validateCandidateStream(source, c, target, request, { allowManifests })))
    let best: SourceStream | null = null
    for (const outcome of settled) {
      if (outcome.status !== 'fulfilled' || !outcome.value) continue
      best = pickBetter(best, outcome.value, request)
    }
    if (best) return best
  }
  return null
}

/**
 * Resolves a track from several sources in parallel while preferring higher-ranked sources:
 * the first successful result waits up to `graceMs` for any higher-ranked source still in flight.
 */
export async function resolveFromSources(
  sources: MusicSource[],
  target: TrackTarget,
  request: StreamRequest,
  options: { graceMs?: number; perSourceBudgetMs?: number; allowManifests?: boolean } = {}
): Promise<ResolvedSourceStream | null> {
  if (sources.length === 0) return null
  const graceMs = options.graceMs ?? HIGHER_RANK_GRACE_MS
  const budgetMs = options.perSourceBudgetMs ?? SUBSTITUTION_SOURCE_BUDGET_MS
  const allowManifests = options.allowManifests !== false

  return await new Promise<ResolvedSourceStream | null>((resolve) => {
    const results: (ResolvedSourceStream | null)[] = new Array(sources.length).fill(null)
    const done: boolean[] = new Array(sources.length).fill(false)
    let finished = false
    let graceTimer: NodeJS.Timeout | null = null

    const finish = (): void => {
      if (finished) return
      finished = true
      if (graceTimer) clearTimeout(graceTimer)
      for (let i = 0; i < sources.length; i++) {
        if (results[i]) {
          resolve(results[i])
          return
        }
      }
      resolve(null)
    }

    const check = (): void => {
      if (finished) return
      const bestIndex = results.findIndex((r) => r != null)
      if (bestIndex >= 0) {
        const higherPending = done.slice(0, bestIndex).some((d) => !d)
        if (!higherPending) {
          finish()
          return
        }
        if (!graceTimer) graceTimer = setTimeout(finish, graceMs)
      } else if (done.every(Boolean)) {
        finish()
      }
    }

    sources.forEach((source, index) => {
      const run = async (): Promise<SourceStream | null> => {
        let timer: NodeJS.Timeout | null = null
        try {
          return await Promise.race([
            matchAndStream(source, target, request, 3, allowManifests),
            new Promise<null>((res) => {
              timer = setTimeout(() => res(null), budgetMs)
            })
          ])
        } finally {
          if (timer) clearTimeout(timer)
        }
      }
      run()
        .catch((error) => {
          log.warn(TAG, `${source.displayName} failed: ${error instanceof Error ? error.message : String(error)}`)
          return null
        })
        .then((stream) => {
          done[index] = true
          if (stream) {
            results[index] = {
              ...stream,
              sourceConfigId: source.configId,
              sourceKind: source.kind,
              sourceName: source.displayName
            }
            log.info(TAG, `Substituted '${target.title}' with ${source.displayName} (${formatQualityLabel(stream.format)})`)
          }
          check()
        })
    })
  })
}

export interface ResolveOptions {
  /** Use the download-eligible source list and a download-quality request. */
  forDownload?: boolean
  /** Explicit quality request overriding the playback settings. */
  request?: StreamRequest
}

/**
 * Resolves the best playable stream for a track.
 * Addon > Monochrome > JioSaavn when the user wants lossless/Dolby, then YouTube fallback.
 */
export async function resolveBestStream(settings: SettingsStore, track: Track, options: ResolveOptions = {}): Promise<ResolvedSourceStream> {
  const all = settings.getAll()
  const request = options.request ?? requestForSettings(all)
  const target = targetForTrack(track)
  log.debug(TAG, `Resolving "${track.title}" (${track.videoId}) tier=${request.kind}${options.forDownload ? ' (download)' : ''}`)

  const active = options.forDownload === true ? activeForDownloads(settings) : activeForPlayback(settings)
  const nonYouTube = active.filter((s) => s.kind !== 'youtube')
  if (shouldAttemptSubstitution(all, nonYouTube.length)) {
    const substituted = await resolveFromSources(nonYouTube, target, request, { allowManifests: options.forDownload !== true })
    if (substituted) return substituted
  }

  const yt = await resolveYouTubeStream(track.videoId)
  return {
    url: yt.url,
    headers: yt.headers,
    format: yt.format,
    belowRequest: request.kind === 'lossless' && yt.format.isLossless !== true,
    durationSec: track.durationSec ?? yt.durationSec ?? null,
    sourceConfigId: 'youtube',
    sourceKind: 'youtube',
    sourceName: 'YouTube Music'
  }
}

export function formatQualityLabel(format: StreamFormat | null | undefined): string {
  if (!format) return ''
  if (format.isLossless) {
    if ((format.bitDepth ?? 16) > 16 || (format.sampleRateHz ?? 44100) > 48000) return 'Hi-Res Lossless'
    return 'Lossless'
  }
  if (format.isDolbyAtmos) return 'Dolby Atmos'
  if (format.codec) return `${format.codec.toUpperCase()}${format.kbps ? ` ${format.kbps} kbps` : ''}`
  return 'Audio'
}
