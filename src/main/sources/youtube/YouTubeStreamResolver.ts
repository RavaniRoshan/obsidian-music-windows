import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { StreamFormat } from '../../../shared/types'
import { log } from '../../logging/logger'
import { getInnertube } from './YouTubeMusicClient'

const TAG = 'YouTubeStream'

export interface YouTubeStreamResult {
  url: string
  headers: Record<string, string>
  format: StreamFormat
  durationSec: number | null
  client: string
  itag: number
}

/**
 * youtubei.js player clients tried as a fallback. `IOS` is currently the only
 * unauthenticated client that returns direct (decipherable) audio URLs, but its URLs
 * are often capped to the first 1 MB, so every candidate is range-probed before use.
 */
export const YOUTUBE_CLIENT_ORDER = ['IOS', 'ANDROID_VR', 'ANDROID', 'WEB', 'MWEB', 'YTMUSIC'] as const
export type YouTubeClientName = (typeof YOUTUBE_CLIENT_ORDER)[number]

export const STREAM_URL_MAX_AGE_MS = 4 * 3600 * 1000
export const EXPIRY_SAFETY_BUFFER_MS = 120_000
export const MAX_CACHE = 48
export const YTDLP_TIMEOUT_MS = 45_000

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

let lastWorkingClient: YouTubeClientName | null = null
const streamCache = new Map<string, { result: YouTubeStreamResult; resolvedAt: number }>()

export interface YTAudioFormatLike {
  itag?: number
  mime_type?: string
  bitrate?: number
  average_bitrate?: number
  audio_sample_rate?: number
  audio_channels?: number
  audio_quality?: string
  approx_duration_ms?: number
  has_audio?: boolean
  has_video?: boolean
  url?: string
  signature_cipher?: string
  cipher?: string
}

export interface YtDlpFormatInfo extends YTAudioFormatLike {
  url?: string
  ext?: string
  acodec?: string
  vcodec?: string
  abr?: number
  asr?: number
  filesize?: number
  filesize_approx?: number
  format_id?: string
  http_headers?: Record<string, string>
}

export interface YtDlpInfo extends YtDlpFormatInfo {
  id?: string
  title?: string
  uploader?: string
  duration?: number
  formats?: YtDlpFormatInfo[]
}

// ── Pure helpers (unit tested) ────────────────────────────────────────────

export function isStreamUrlStale(url: string, nowMs: number = Date.now()): boolean {
  try {
    const u = new URL(url)
    const expire = u.searchParams.get('expire')
    if (expire) {
      const ms = Number(expire) * 1000
      if (Number.isFinite(ms) && ms > 0) return ms - nowMs < EXPIRY_SAFETY_BUFFER_MS
    }
  } catch {
    // not a URL
  }
  return false
}

/**
 * Picks the best audio-only format that has something decipherable: higher bitrate wins,
 * Opus breaks ties (Chromium decodes it natively and it is the codec the Android app prefers).
 */
export function pickBestAudioFormat<T extends YTAudioFormatLike>(formats: T[]): T | null {
  const audio = (formats ?? []).filter((f) => f && f.has_audio === true && f.has_video !== true)
  const usable = audio.filter((f) => !!(f.url || f.signature_cipher || f.cipher))
  if (usable.length === 0) return null
  return [...usable].sort((a, b) => {
    const aRate = a.bitrate ?? 0
    const bRate = b.bitrate ?? 0
    if (aRate !== bRate) return bRate - aRate
    const aOpus = /opus/i.test(a.mime_type ?? '') ? 1 : 0
    const bOpus = /opus/i.test(b.mime_type ?? '') ? 1 : 0
    return bOpus - aOpus
  })[0]
}

export function getYtDlpPath(): string {
  try {
    if (app && app.isPackaged) return path.join(process.resourcesPath, 'bin', 'yt-dlp.exe')
    if (app) return path.join(app.getAppPath(), 'tools', 'yt-dlp.exe')
  } catch {
    // fall through to cwd
  }
  return path.join(process.cwd(), 'tools', 'yt-dlp.exe')
}

export function buildYtDlpArgs(videoId: string): string[] {
  return ['--no-warnings', '--no-playlist', '--skip-download', '-f', 'bestaudio/best', '-J', `https://www.youtube.com/watch?v=${videoId}`]
}

const LOSSLESS_ACODECS = new Set(['flac', 'alac', 'pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'wav'])

export function parseYtDlpInfo(info: YtDlpInfo | null | undefined): YouTubeStreamResult | null {
  if (!info || typeof info.url !== 'string' || info.url.length === 0) return null
  const acodec = (info.acodec ?? '').toLowerCase()
  const format: StreamFormat = {
    codec: acodec && acodec !== 'none' ? acodec : null,
    kbps: typeof info.abr === 'number' && info.abr > 0 ? Math.round(info.abr) : null,
    sampleRateHz: typeof info.asr === 'number' && info.asr > 0 ? info.asr : null,
    channels: typeof info.audio_channels === 'number' ? info.audio_channels : null,
    isLossless: LOSSLESS_ACODECS.has(acodec),
    isDolbyAtmos: false
  }
  const headers: Record<string, string> = {}
  if (info.http_headers && typeof info.http_headers === 'object') {
    for (const [k, v] of Object.entries(info.http_headers)) {
      if (typeof v === 'string' && v.length > 0) headers[k] = v
    }
  }
  if (!headers['User-Agent']) headers['User-Agent'] = BROWSER_USER_AGENT
  return {
    url: info.url,
    headers,
    format,
    durationSec: typeof info.duration === 'number' && info.duration > 0 ? info.duration : null,
    client: 'yt-dlp',
    itag: Number(info.format_id) || 0
  }
}

export function parseYtDlpStderr(stderr: string, code: number | null): string {
  const lines = (stderr ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  const last = lines[lines.length - 1] ?? ''
  return last.replace(/^ERROR:\s*/, '') || `yt-dlp exited with code ${code ?? 'unknown'}`
}

// ── yt-dlp sidecar ────────────────────────────────────────────────────────

export async function runYtDlp(args: string[], timeoutMs: number = YTDLP_TIMEOUT_MS): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return await new Promise((resolve, reject) => {
    const exe = getYtDlpPath()
    if (!fs.existsSync(exe)) {
      reject(new Error(`yt-dlp not found at ${exe}`))
      return
    }
    const child = spawn(exe, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        child.kill()
      } catch {
        // ignore
      }
      reject(new Error(`yt-dlp timed out after ${timeoutMs} ms`))
    }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ stdout, stderr, code })
    })
  })
}

export async function resolveWithYtDlp(videoId: string): Promise<YouTubeStreamResult> {
  const startedAt = Date.now()
  const { stdout, stderr, code } = await runYtDlp(buildYtDlpArgs(videoId))
  if (code !== 0) {
    throw new Error(parseYtDlpStderr(stderr, code))
  }
  let info: YtDlpInfo
  try {
    info = JSON.parse(stdout) as YtDlpInfo
  } catch (error) {
    throw new Error(`yt-dlp returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const parsed = parseYtDlpInfo(info)
  if (!parsed) throw new Error('yt-dlp returned no audio URL')
  log.info(TAG, `yt-dlp resolved ${videoId} in ${Date.now() - startedAt} ms (${parsed.format.codec} ${parsed.format.kbps}kbps)`)
  return parsed
}

// ── Range probing ─────────────────────────────────────────────────────────

export interface RangeProbe {
  status: number
  contentRange: string | null
}

export async function probeRange(
  url: string,
  headers: Record<string, string>,
  range: string,
  timeoutMs: number = 8000
): Promise<RangeProbe> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { ...headers, Range: range },
      signal: controller.signal
    })
    const contentRange = res.headers.get('content-range')
    await res.body?.cancel().catch(() => undefined)
    return { status: res.status, contentRange }
  } catch {
    return { status: 0, contentRange: null }
  } finally {
    clearTimeout(timer)
  }
}

export function parseTotalBytesFromContentRange(contentRange: string | null | undefined): number | null {
  if (!contentRange) return null
  const m = /bytes\s+\d+-\d+\/(\d+)/i.exec(contentRange)
  if (!m) return null
  const total = Number(m[1])
  return Number.isFinite(total) && total > 0 ? total : null
}

export interface FullRangeProbe {
  ok: boolean
  head: number
  mid: number
  totalBytes: number | null
}

/**
 * yt-dlp URLs often answer 403 for the first ~1 s while the edge signature propagates,
 * and youtubei.js IOS URLs answer 403 for anything past the first 1 MB. We retry the
 * head probe with backoff, then require a mid-file probe to succeed too.
 */
export async function probeFullRange(
  url: string,
  headers: Record<string, string>,
  opts: { headRetryDelaysMs?: number[]; midRetryDelaysMs?: number[] } = {}
): Promise<FullRangeProbe> {
  const headDelays = opts.headRetryDelaysMs ?? [0, 400, 800, 1200, 1800, 2500]
  const midDelays = opts.midRetryDelaysMs ?? [0, 600, 1000, 1500, 2000]
  let head: RangeProbe = { status: 0, contentRange: null }
  for (const delay of headDelays) {
    if (delay > 0) await sleep(delay)
    head = await probeRange(url, headers, 'bytes=0-63')
    if (head.status === 200 || head.status === 206) break
    if (head.status !== 403 && head.status !== 0) break
  }
  const totalBytes = parseTotalBytesFromContentRange(head.contentRange)
  if (head.status !== 200 && head.status !== 206) {
    return { ok: false, head: head.status, mid: 0, totalBytes }
  }
  if (totalBytes !== null && totalBytes <= 1_048_576) {
    return { ok: true, head: head.status, mid: 0, totalBytes }
  }
  const midStart = totalBytes !== null ? Math.max(0, Math.floor(totalBytes / 2)) : 1_048_576
  let mid: RangeProbe = { status: 0, contentRange: null }
  for (const delay of midDelays) {
    if (delay > 0) await sleep(delay)
    mid = await probeRange(url, headers, `bytes=${midStart}-${midStart + 63}`)
    if (mid.status === 200 || mid.status === 206) break
    if (mid.status !== 403 && mid.status !== 0) break
  }
  const ok = mid.status === 200 || mid.status === 206
  return { ok, head: head.status, mid: mid.status, totalBytes }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ── Main resolver ─────────────────────────────────────────────────────────

export function clearYouTubeStreamCache(): void {
  streamCache.clear()
  lastWorkingClient = null
}

function putCache(videoId: string, result: YouTubeStreamResult): void {
  streamCache.set(videoId, { result, resolvedAt: Date.now() })
  while (streamCache.size > MAX_CACHE) {
    const oldest = streamCache.keys().next().value
    if (oldest === undefined) break
    streamCache.delete(oldest)
  }
}

export function getCachedYouTubeStream(videoId: string): YouTubeStreamResult | null {
  const cached = streamCache.get(videoId)
  if (!cached) return null
  if (Date.now() - cached.resolvedAt >= STREAM_URL_MAX_AGE_MS) return null
  if (isStreamUrlStale(cached.result.url)) return null
  return cached.result
}

/** Resolves a playable audio stream URL for a YouTube video id. */
export async function resolveYouTubeStream(
  videoId: string,
  options: { forceFresh?: boolean; skipProbe?: boolean } = {}
): Promise<YouTubeStreamResult> {
  if (!options.forceFresh) {
    const cached = getCachedYouTubeStream(videoId)
    if (cached) return cached
  }

  const failures: string[] = []

  // 1) yt-dlp sidecar (primary — handles YouTube's current client/PO-token logic)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const viaYtDlp = await resolveWithYtDlp(videoId)
      if (options.skipProbe) {
        putCache(videoId, viaYtDlp)
        return viaYtDlp
      }
      const probe = await probeFullRange(viaYtDlp.url, viaYtDlp.headers)
      if (probe.ok) {
        putCache(videoId, viaYtDlp)
        return viaYtDlp
      }
      log.warn(TAG, `yt-dlp URL failed range probe (head=${probe.head} mid=${probe.mid} total=${probe.totalBytes})`)
      if (probe.head === 200 || probe.head === 206) {
        // googlevideo sometimes 403s mid-file ranges transiently (rate limiting per edge).
        // A head-valid yt-dlp URL is still better than the capped youtubei.js fallback.
        log.warn(TAG, 'Accepting yt-dlp URL with head access only (mid-range probe failed after retries)')
        putCache(videoId, viaYtDlp)
        return viaYtDlp
      }
      failures.push(`yt-dlp: stream URL failed range probe (head=${probe.head} mid=${probe.mid})`)
    } catch (error) {
      failures.push(`yt-dlp: ${error instanceof Error ? error.message : String(error)}`)
      break
    }
  }

  // 2) youtubei.js player clients as a verified fallback
  try {
    const yt = await getInnertube()
    const order: YouTubeClientName[] = lastWorkingClient
      ? [lastWorkingClient, ...YOUTUBE_CLIENT_ORDER.filter((c) => c !== lastWorkingClient)]
      : [...YOUTUBE_CLIENT_ORDER]
    for (const client of order) {
      try {
        const info = await yt.getBasicInfo(videoId, { client: client as never })
        const status = info.playability_status?.status
        if (status && status !== 'OK') {
          const reason = info.playability_status?.reason ? ` (${info.playability_status.reason.slice(0, 90)})` : ''
          failures.push(`${client}: ${status}${reason}`)
          continue
        }
        const formats = (info.streaming_data?.adaptive_formats ?? []) as YTAudioFormatLike[]
        const chosen = pickBestAudioFormat(formats) as unknown as (YTAudioFormatLike & { decipher(player?: unknown): Promise<string> }) | null
        if (!chosen) {
          failures.push(`${client}: no direct audio format`)
          continue
        }
        const url = await chosen.decipher(yt.session.player)
        if (!url) {
          failures.push(`${client}: empty deciphered URL`)
          continue
        }
        const headers = { 'User-Agent': BROWSER_USER_AGENT }
        if (!options.skipProbe) {
          const probe = await probeFullRange(url, headers)
          if (!probe.ok) {
            log.warn(TAG, `${client} URL failed range probe (head=${probe.head} mid=${probe.mid} total=${probe.totalBytes})`)
            failures.push(`${client}: stream URL failed range probe (head=${probe.head} mid=${probe.mid})`)
            continue
          }
        }
        const mime = chosen.mime_type ?? ''
        const mimeCodec = /opus/i.test(mime) ? 'opus' : /vorbis/i.test(mime) ? 'vorbis' : /mp4|aac/i.test(mime) ? 'aac' : /webm/i.test(mime) ? 'webm' : 'aac'
        const format: StreamFormat = {
          codec: mimeCodec,
          kbps: chosen.bitrate ? Math.round(chosen.bitrate / 1000) : null,
          sampleRateHz: chosen.audio_sample_rate ?? null,
          channels: chosen.audio_channels ?? null,
          isLossless: false,
          isDolbyAtmos: false
        }
        const durationSec =
          typeof info.basic_info?.duration === 'number' && info.basic_info.duration > 0
            ? info.basic_info.duration
            : chosen.approx_duration_ms
              ? Math.round(chosen.approx_duration_ms / 1000)
              : null
        const result: YouTubeStreamResult = {
          url,
          headers,
          format,
          durationSec,
          client,
          itag: chosen.itag ?? 0
        }
        lastWorkingClient = client
        putCache(videoId, result)
        log.info(TAG, `youtubei.js resolved ${videoId} via ${client} itag=${result.itag} codec=${result.format.codec} ${result.format.kbps ?? '?'}kbps`)
        return result
      } catch (error) {
        failures.push(`${client}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  } catch (error) {
    failures.push(`youtubei.js: ${error instanceof Error ? error.message : String(error)}`)
  }

  throw new Error(`Could not resolve audio stream from YouTube: ${failures.join(' | ')}`)
}

export function cacheYouTubeStream(videoId: string, result: YouTubeStreamResult): void {
  putCache(videoId, result)
}
