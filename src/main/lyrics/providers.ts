/* eslint-disable no-useless-escape */
/**
 * Lyrics providers ported from Android core/data/lyrics/*.kt:
 * LrcLib, BetterLyrics (+Portato), BiniLyrics, LyricsPlus, LrcRed, KuGou, Megalobiz,
 * Musixmatch, PaxSenix, Unison, Genius, YouTube captions and YouTube Music.
 */
import crypto from 'node:crypto'
import type { LyricsLine } from '../../shared/types'
import { log } from '../logging/logger'
import { lyricsGet, lyricsGetAuthorized, lyricsGetBearer, safeJsonParse } from './http'
import { withInstrumentalGaps, wordsFromRuns, type TimedRun } from './models'
import { decodeEntities, parseEnhancedLrc, parseLrc, parseProviderLyrics, parseTtml } from './parsers'
import { getInnertube } from '../sources/youtube/YouTubeMusicClient'

const TAG = 'LyricsProviders'

export interface LyricsProviderContext {
  videoId: string
  title: string
  artist: string
  durationMs: number
  album?: string | null
  isrc?: string | null
}

export type LyricsProviderFn = (ctx: LyricsProviderContext) => Promise<LyricsLine[] | null>

function nonEmpty(lines: LyricsLine[] | null | undefined): LyricsLine[] | null {
  if (!lines) return null
  return lines.some((l) => l.text.trim().length > 0) ? lines : null
}

// ── LRCLIB ────────────────────────────────────────────────────────────────
// Port of core/data/lyrics/LrcLib.kt

export const LRCLIB_BASE = 'https://lrclib.net/api'

const LRCLIB_NOISE = /\((?:from|feat\.?|official|lyrical|video|audio|remix)[^)]*\)|\[[^]]*]|\b(?:official (?:video|audio|music video)|lyrical|full song|4k video)\b/gi

export function cleanLrcLibText(raw: string): string {
  const cleaned = (raw ?? '')
    .replace(LRCLIB_NOISE, ' ')
    .split(' | ')[0]
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || (raw ?? '')
}

export async function fetchLrcLib(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const title = cleanLrcLibText(ctx.title)
  const artist = cleanLrcLibText(ctx.artist)
  const seconds = Math.floor(ctx.durationMs / 1000)

  const exactUrl = `${LRCLIB_BASE}/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}&duration=${seconds}`
  const exactBody = await lyricsGet(exactUrl)
  if (exactBody) {
    const json = safeJsonParse<Record<string, any>>(exactBody)
    if (json && typeof json.syncedLyrics === 'string' && json.syncedLyrics.trim()) {
      const lines = parseLrc(json.syncedLyrics)
      if (lines.length) return lines
    }
  }

  const searchUrl = `${LRCLIB_BASE}/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`
  const searchBody = await lyricsGet(searchUrl)
  if (!searchBody) return null
  const hits = safeJsonParse<Record<string, any>[]>(searchBody)
  if (!Array.isArray(hits)) return null
  const withSynced = hits
    .filter((h) => typeof h.syncedLyrics === 'string' && h.syncedLyrics.trim().length > 0)
    .sort((a, b) => Math.abs((Number(a.duration) || 0) - seconds) - Math.abs((Number(b.duration) || 0) - seconds))
  const synced = withSynced[0]?.syncedLyrics
  if (typeof synced === 'string') {
    const lines = parseLrc(synced)
    if (lines.length) return lines
  }
  return null
}

// ── BetterLyrics / BetterLyrics Portato ──────────────────────────────────

export const BETTER_LYRICS_BASE = 'https://lyrics-api.boidu.dev/getLyrics'
export const BETTER_LYRICS_PORTATO = 'https://lyrics-api.boidu.dev/qq/getLyrics'

async function fetchBetterLyricsEndpoint(endpoint: string, ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const q = new URLSearchParams()
  q.set('s', ctx.title)
  q.set('a', ctx.artist)
  const seconds = Math.floor(ctx.durationMs / 1000)
  if (seconds > 0) q.set('d', String(seconds))
  if (ctx.album && ctx.album.trim()) q.set('al', ctx.album)
  const body = await lyricsGet(`${endpoint}?${q.toString()}`)
  if (!body) return null
  return nonEmpty(parseProviderLyrics(body))
}

export const fetchBetterLyrics: LyricsProviderFn = (ctx) => fetchBetterLyricsEndpoint(BETTER_LYRICS_BASE, ctx)
export const fetchBetterLyricsPortato: LyricsProviderFn = (ctx) => fetchBetterLyricsEndpoint(BETTER_LYRICS_PORTATO, ctx)

// ── BiniLyrics ────────────────────────────────────────────────────────────
// Port of core/data/lyrics/BiniLyrics.kt

export const BINI_LYRICS_BASE = 'https://lyrics-api.binimum.org/'

export interface BiniLyricsHit {
  trackName: string | null
  artistName: string | null
  albumName: string | null
  duration: number | null
  isrc: string | null
  timingType: string | null
  lyricsUrl: string | null
}

export function buildBiniIdentifyUrl(ctx: { title: string; artist: string; durationMs: number; album?: string | null; isrc?: string | null }): string {
  const q = new URLSearchParams()
  if (ctx.isrc && ctx.isrc.trim()) {
    q.set('isrc', ctx.isrc.trim())
  } else {
    q.set('track', ctx.title)
    q.set('artist', ctx.artist)
    if (ctx.album && ctx.album.trim()) q.set('album', ctx.album)
    const seconds = Math.floor(ctx.durationMs / 1000)
    if (seconds > 0) q.set('duration', String(seconds))
  }
  return `${BINI_LYRICS_BASE}?${q.toString()}`
}

export async function identifyBiniLyrics(ctx: { title: string; artist: string; durationMs: number; album?: string | null; isrc?: string | null }): Promise<BiniLyricsHit | null> {
  const body = await lyricsGet(buildBiniIdentifyUrl(ctx))
  if (!body) return null
  const json = safeJsonParse<Record<string, any>>(body)
  const results = json?.results
  if (!Array.isArray(results) || results.length === 0) return null
  const first = results[0] as Record<string, any>
  return {
    trackName: (first.track_name as string) ?? null,
    artistName: (first.artist_name as string) ?? null,
    albumName: (first.album_name as string) ?? null,
    duration: typeof first.duration === 'number' ? first.duration : null,
    isrc: (first.isrc as string) ?? null,
    timingType: (first.timing_type as string) ?? null,
    lyricsUrl: (first.lyricsUrl as string) ?? null
  }
}

export async function fetchBiniLyricsForHit(hit: BiniLyricsHit): Promise<{ isrc: string | null; lines: LyricsLine[] } | null> {
  const documentUrl = (hit.lyricsUrl ?? '').trim()
  if (!documentUrl) return null
  const ttml = await lyricsGet(documentUrl)
  if (!ttml) return null
  const lines = parseTtml(ttml)
  if (lines.length === 0) return null
  return { isrc: hit.isrc && hit.isrc.trim() ? hit.isrc : null, lines }
}

export const fetchBiniLyrics: LyricsProviderFn = async (ctx) => {
  const hit = await identifyBiniLyrics(ctx)
  if (!hit) return null
  const match = await fetchBiniLyricsForHit(hit)
  return match ? nonEmpty(match.lines) : null
}

// ── LyricsPlus ───────────────────────────────────────────────────────────
// Port of core/data/lyrics/LyricsPlus.kt

export const LYRICS_PLUS_MIRRORS = [
  'https://lyricsplus.prjktla.my.id',
  'https://lyricsplus.atomix.one',
  'https://lyricsplus.binimum.org',
  'https://lyricsplus.prjktla.workers.dev',
  'https://lyricsplus-seven.vercel.app',
  'https://lyrics-plus-backend.vercel.app'
]

let lyricsPlusLastGood: string | null = null

export interface LyricsPlusLine {
  time?: number
  duration?: number
  text?: string
  syllabus?: { time?: number; duration?: number; text?: string }[]
  element?: unknown
}

export interface LyricsPlusResponse {
  type?: string
  lyrics?: LyricsPlusLine[]
  metadata?: { agents?: Record<string, { type?: string; alias?: string }> }
}

export function parseLyricsPlusResponse(response: LyricsPlusResponse): LyricsLine[] {
  const lines: LyricsLine[] = []
  for (const line of response?.lyrics ?? []) {
    const start = typeof line.time === 'number' ? line.time : null
    if (start == null) continue
    const words = wordsFromRuns(
      (line.syllabus ?? [])
        .filter((s) => s && typeof s.time === 'number' && typeof s.text === 'string' && s.text.length > 0)
        .map((s) => ({ startMs: s.time as number, endMs: (s.time as number) + (s.duration ?? 0), raw: s.text as string })),
      true
    )
    if (words.length > 0) {
      lines.push({
        timeMs: Math.min(start, words[0].startMs),
        text: words.map((w) => w.text).join(' '),
        words
      })
    } else if (line.text && line.text.trim().length > 0) {
      lines.push({
        timeMs: start,
        text: line.text.trim(),
        sungUntilMs: line.duration && line.duration > 0 ? start + line.duration : null
      })
    }
  }
  lines.sort((a, b) => a.timeMs - b.timeMs)
  return withInstrumentalGaps(lines)
}

async function fetchLyricsPlusHost(host: string, ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const q = new URLSearchParams()
  q.set('title', ctx.title)
  q.set('artist', ctx.artist)
  const seconds = Math.floor(ctx.durationMs / 1000)
  if (seconds > 0) q.set('duration', String(seconds))
  if (ctx.album && ctx.album.trim()) q.set('album', ctx.album)
  if (ctx.isrc && ctx.isrc.trim()) q.set('isrc', ctx.isrc.trim())
  const body = await lyricsGet(`${host}/v2/lyrics/get?${q.toString()}`, 8000)
  if (!body) return null
  const json = safeJsonParse<LyricsPlusResponse>(body)
  if (!json) return null
  const lines = parseLyricsPlusResponse(json)
  return lines.length > 0 ? lines : null
}

export const fetchLyricsPlus: LyricsProviderFn = async (ctx) => {
  const hosts = lyricsPlusLastGood ? [lyricsPlusLastGood, ...LYRICS_PLUS_MIRRORS.filter((m) => m !== lyricsPlusLastGood)] : [...LYRICS_PLUS_MIRRORS]
  const pending = hosts.map((host) => ({ host, promise: fetchLyricsPlusHost(host, ctx) }))
  try {
    for (const { host, promise } of pending) {
      const lines = await promise
      if (lines && lines.length > 0) {
        lyricsPlusLastGood = host
        return lines
      }
    }
    return null
  } catch {
    return null
  }
}

// ── LrcRed ───────────────────────────────────────────────────────────────
// Port of core/data/lyrics/LrcRed.kt

export const LRC_RED_BASE = 'https://lrc.red/'
const ISRC_REGEX = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/

export function lrcRedDocumentUrl(isrc: string | null | undefined): string | null {
  if (!isrc) return null
  const clean = isrc.trim().toUpperCase()
  if (!ISRC_REGEX.test(clean)) return null
  return `${LRC_RED_BASE}s/${clean}.ttml`
}

const LRC_RED_BRACKETED = /[(\[][^)\]]*[)\]]/
const LRC_RED_BRACKETED_ALL = /[(\[][^)\]]*[)\]]/g
const LRC_RED_ARTIST_SEPARATORS = /\s*(?:,|&|;|\/|\s+and\s+|\s+x\s+|\s+with\s+|\s+feat\.?\s+|\s+ft\.?\s+)\s*/i
const LRC_RED_VERSION_WORDS = new Set([
  'live', 'remix', 'remixed', 'mix', 'acoustic', 'unplugged', 'instrumental',
  'karaoke', 'cappella', 'acapella', 'demo', 'edit', 'version', 'cover',
  'sped', 'slowed', 'reverb', 'nightcore', 'lofi', 'orchestral', 'extended'
])

export interface LrcRedHit {
  isrc?: string | null
  title?: string | null
  artist?: string | null
  album?: string | null
  year?: number | null
  duration?: number | null
}

function lrcRedNormalize(value: string): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function lrcRedCore(title: string): string {
  const stripped = title.replace(LRC_RED_BRACKETED, ' ').split(' - ')[0]
  return lrcRedNormalize(stripped) || lrcRedNormalize(title)
}

function lrcRedVersion(title: string): Set<string> {
  const extras = (title.match(LRC_RED_BRACKETED_ALL) ?? []).join(' ') + ' ' + title.split(' - ').slice(1).join(' ')
  return new Set(lrcRedNormalize(extras).split(' ').filter((w) => LRC_RED_VERSION_WORDS.has(w)))
}

function lrcRedArtists(artist: string): Set<string> {
  return new Set(
    (artist ?? '')
      .split(LRC_RED_ARTIST_SEPARATORS)
      .map(lrcRedNormalize)
      .filter((x) => x.length > 0)
  )
}

export function bestLrcRedHit(hits: LrcRedHit[], title: string, artist: string, durationMs: number): LrcRedHit | null {
  const wantedTitle = lrcRedCore(title)
  const wantedVersion = lrcRedVersion(title)
  const wantedArtists = lrcRedArtists(artist)
  const seconds = durationMs / 1000
  const distance = (hit: LrcRedHit): number =>
    durationMs > 0 && typeof hit.duration === 'number' ? Math.abs(hit.duration - seconds) : 0
  const sameSet = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x))
  const candidates = hits.filter((hit) => {
    if (!hit.title) return false
    if (!lrcRedDocumentUrl(hit.isrc)) return false
    if (lrcRedCore(hit.title) !== wantedTitle) return false
    if (!sameSet(lrcRedVersion(hit.title), wantedVersion)) return false
    if (wantedArtists.size > 0) {
      const hitArtists = lrcRedArtists(hit.artist ?? '')
      if (![...hitArtists].some((a) => wantedArtists.has(a))) return false
    }
    return distance(hit) <= 3.0
  })
  candidates.sort((a, b) => distance(a) - distance(b))
  return candidates[0] ?? null
}

export async function fetchLrcRed(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const known = lrcRedDocumentUrl(ctx.isrc)
  if (known) {
    const ttml = await lyricsGet(known)
    if (ttml) {
      const lines = nonEmpty(parseTtml(ttml))
      if (lines) return lines
    }
  }
  const q = new URLSearchParams({ q: `${ctx.title} ${ctx.artist}`.trim() })
  const searchBody = await lyricsGet(`${LRC_RED_BASE}search.json?${q.toString()}`)
  if (!searchBody) return null
  const json = safeJsonParse<{ hits?: LrcRedHit[] }>(searchBody)
  const hit = bestLrcRedHit(json?.hits ?? [], ctx.title, ctx.artist, ctx.durationMs)
  const docUrl = lrcRedDocumentUrl(hit?.isrc)
  if (!docUrl || docUrl === known) return null
  const ttml = await lyricsGet(docUrl)
  if (!ttml) return null
  return nonEmpty(parseTtml(ttml))
}

// ── KuGou ─────────────────────────────────────────────────────────────────
// Port of core/data/lyrics/KuGou.kt

export const KUGOU_DURATION_TOLERANCE_SECONDS = 8
const KUGOU_STAMPED = /^\[\d{2}:\d{2}\.\d{2,3}].*/
const KUGOU_CREDIT = /.+][^[]+[:：].+/

export function stripKuGouCredits(lrc: string): string {
  const lines = lrc.split(/\r?\n/).filter((l) => KUGOU_STAMPED.test(l))
  if (lines.length === 0) return ''
  const headLimit = Math.min(30, lines.length - 1)
  let headCut = 0
  for (let i = headLimit; i >= 0; i--) {
    if (KUGOU_CREDIT.test(lines[i])) {
      headCut = i + 1
      break
    }
  }
  const body = lines.slice(headCut)
  const tailLimit = Math.min(30, body.length - 1)
  let tailCut = 0
  for (let i = 0; i <= tailLimit; i++) {
    if (KUGOU_CREDIT.test(body[body.length - 1 - i])) {
      tailCut = i + 1
      break
    }
  }
  return tailCut > 0 ? body.slice(0, body.length - tailCut).join('\n') : body.join('\n')
}

export function kuGouKeyword(title: string, artist: string, album?: string | null): string {
  const stripParen = (s: string): string => s.replace(/[(（].*?[)）]/g, '').trim() || s
  const base = `${stripParen(title)} - ${stripParen(artist)}`
  return album && album.trim() ? `${base} ${album.trim()}` : base
}

export async function fetchKuGou(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const keyword = kuGouKeyword(ctx.title, ctx.artist, ctx.album)
  const seconds = Math.floor(ctx.durationMs / 1000)

  const searchSongs = async (): Promise<string[]> => {
    const url = `https://mobileservice.kugou.com/api/v3/search/song?version=9108&plat=0&pagesize=8&showtype=0&keyword=${encodeURIComponent(keyword)}`
    const body = await lyricsGet(url)
    const json = safeJsonParse<{ data?: { info?: { hash?: string; duration?: number }[] } }>(body)
    const info = json?.data?.info ?? []
    return info
      .filter((i) => seconds <= 0 || Math.abs((i.duration ?? 0) - seconds) <= KUGOU_DURATION_TOLERANCE_SECONDS)
      .sort((a, b) => Math.abs((a.duration ?? 0) - seconds) - Math.abs((b.duration ?? 0) - seconds))
      .map((i) => i.hash ?? '')
      .filter((h) => h.length > 0)
  }

  const searchLyrics = async (params: { hash?: string; keyword?: string }): Promise<{ id: string; accesskey: string }[]> => {
    const q = new URLSearchParams({ ver: '1', man: 'yes', client: 'pc' })
    if (params.hash) q.set('hash', params.hash)
    if (params.keyword) {
      q.set('keyword', params.keyword)
      if (seconds > 0) q.set('duration', String(seconds * 1000))
    }
    const body = await lyricsGet(`https://lyrics.kugou.com/search?${q.toString()}`)
    const json = safeJsonParse<{ candidates?: { id?: string; accesskey?: string }[] }>(body)
    return (json?.candidates ?? [])
      .filter((c) => c.id && c.accesskey)
      .map((c) => ({ id: String(c.id), accesskey: String(c.accesskey) }))
  }

  let candidate: { id: string; accesskey: string } | null = null
  const hashes = await searchSongs()
  for (const hash of hashes) {
    const list = await searchLyrics({ hash })
    if (list.length > 0) {
      candidate = list[0]
      break
    }
  }
  if (!candidate) {
    const list = await searchLyrics({ keyword })
    candidate = list[0] ?? null
  }
  if (!candidate) return null

  const dlUrl = `https://lyrics.kugou.com/download?fmt=lrc&charset=utf8&client=pc&ver=1&id=${encodeURIComponent(candidate.id)}&accesskey=${encodeURIComponent(candidate.accesskey)}`
  const dlBody = await lyricsGet(dlUrl)
  const dlJson = safeJsonParse<{ content?: string }>(dlBody)
  if (!dlJson?.content) return null
  let decoded: string
  try {
    decoded = Buffer.from(dlJson.content, 'base64').toString('utf8')
  } catch {
    return null
  }
  const stripped = stripKuGouCredits(decoded)
  if (!stripped) return null
  return nonEmpty(parseLrc(stripped))
}

// ── Megalobiz ─────────────────────────────────────────────────────────────
// Port of core/data/lyrics/Megalobiz.kt

export const MEGALOBIZ_BASE = 'https://www.megalobiz.com'
const MEGALOBIZ_LRC_LINK = /href=["'](\/lrc\/maker\/download\/[^"']+)["']/i
const MEGALOBIZ_LRC_BODY = /id=["']lrc_[^"']*_details["'][^>]*>([\s\S]*?)<\/span>/i

export async function fetchMegalobiz(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const search = `${MEGALOBIZ_BASE}/searchall?qry=${encodeURIComponent(`${ctx.artist} ${ctx.title}`.trim())}`
  const results = await lyricsGet(search)
  if (!results) return null
  const link = MEGALOBIZ_LRC_LINK.exec(results)?.[1]
  if (!link) return null
  const page = await lyricsGet(MEGALOBIZ_BASE + link.replace(/&amp;/g, '&'))
  if (!page) return null
  const raw = MEGALOBIZ_LRC_BODY.exec(page)?.[1]
  if (!raw) return null
  const lrc = decodeEntities(raw.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
  const lines = parseLrc(lrc)
  return nonEmpty(lines)
}

// ── Musixmatch ──────────────────────────────────────────────────────────
// Port of core/data/lyrics/Musixmatch.kt

export const MUSIXMATCH_BASE = 'https://apic.musixmatch.com/ws/1.1'
export const MUSIXMATCH_APP_ID = 'mobile-app-v1.0'
export const MUSIXMATCH_SEARCH_PAGE = 'https://www.musixmatch.com/search'
export const MUSIXMATCH_BROWSER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

let musixmatchSecret: string | null = null
let musixmatchToken: string | null = null
const musixmatchGuid = crypto.randomUUID()

async function musixmatchGet(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': MUSIXMATCH_BROWSER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

async function scrapeMusixmatchSecret(): Promise<string | null> {
  const html = await musixmatchGet(MUSIXMATCH_SEARCH_PAGE)
  if (!html) return null
  const scripts = html.match(/<script[^>]+src=["']([^"']+)["']/gi) ?? []
  for (const tag of scripts) {
    const src = /src=["']([^"']+)["']/i.exec(tag)?.[1]
    if (!src) continue
    const absolute = src.startsWith('http') ? src : `https://www.musixmatch.com${src}`
    const body = await musixmatchGet(absolute)
    if (!body) continue
    const secret = /["']([a-f0-9]{32})["']/i.exec(body)?.[1]
    if (secret) return secret
  }
  return null
}

async function getMusixmatchSecret(): Promise<string | null> {
  if (musixmatchSecret) return musixmatchSecret
  musixmatchSecret = await scrapeMusixmatchSecret()
  return musixmatchSecret
}

export function musixmatchSignUrl(url: string, params: { name: string; value: string }[], secret: string, dateUtc?: string): string {
  const full = new URL(url)
  for (const p of params) full.searchParams.append(p.name, p.value)
  const date = dateUtc ?? new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const fullUrl = full.toString()
  const signature = crypto.createHmac('sha1', Buffer.from(secret, 'utf8')).update(Buffer.from(fullUrl + date, 'utf8')).digest('base64url')
  const signed = new URL(fullUrl)
  signed.searchParams.set('signature', signature)
  signed.searchParams.set('signature_protocol', 'sha1')
  return signed.toString()
}

async function musixmatchSignedGet(endpoint: string, params: { name: string; value: string }[]): Promise<string | null> {
  const secret = await getMusixmatchSecret()
  if (!secret) return null
  const signedUrl = musixmatchSignUrl(`${MUSIXMATCH_BASE}/${endpoint}`, params, secret)
  return await musixmatchGet(signedUrl)
}

async function getMusixmatchToken(): Promise<string | null> {
  if (musixmatchToken) return musixmatchToken
  const body = await musixmatchSignedGet('token.get', [
    { name: 'app_id', value: MUSIXMATCH_APP_ID },
    { name: 'guid', value: musixmatchGuid }
  ])
  if (!body) return null
  const json = safeJsonParse<Record<string, any>>(body)
  const token = json?.message?.body?.user_token
  if (typeof token === 'string' && token.trim()) {
    musixmatchToken = token
    return token
  }
  return null
}

function musixmatchNormalize(value: string): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/\(feat\..*?\)|\(ft\..*?\)|\(with.*?\)|\[.*?\]/gi, '')
    .replace(/[^a-z0-9]/g, '')
    .trim()
}

function musixmatchClean(value: string): string {
  const cleaned = (value ?? '')
    .replace(/\(feat\..*?\)|\(ft\..*?\)|\(with.*?\)|\[.*?\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || (value ?? '').trim()
}

export function scoreMusixmatchCandidate(candidate: { trackName?: string; artistName?: string; trackLength?: number }, title: string, artist: string, seconds: number): number {
  const ct = musixmatchNormalize(candidate.trackName ?? '')
  const tt = musixmatchNormalize(title)
  const ca = musixmatchNormalize(candidate.artistName ?? '')
  const ta = musixmatchNormalize(artist)
  let points = 0
  if (ct === tt) points += 60
  else if (ct.includes(tt) || tt.includes(ct)) points += 35
  if (ta && ca) {
    if (ca === ta) points += 40
    else if (ca.includes(ta) || ta.includes(ca)) points += 25
  }
  const len = candidate.trackLength ?? 0
  if (seconds > 0 && len > 0) {
    const diff = Math.abs(seconds - len)
    if (diff <= 2) points += 30
    else if (diff <= 5) points += 20
    else if (diff <= 10) points += 10
    else if (diff > 30) points -= 25
  }
  return points
}

export async function fetchMusixmatch(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const token = await getMusixmatchToken()
  if (!token) return null
  const seconds = Math.floor(ctx.durationMs / 1000)
  const title = musixmatchClean(ctx.title)
  const artist = musixmatchClean(ctx.artist)

  const search = async (extra: { name: string; value: string }[]): Promise<Record<string, any>[]> => {
    const params = [...extra, { name: 'usertoken', value: token }, { name: 'app_id', value: MUSIXMATCH_APP_ID }]
    const body = await musixmatchSignedGet('track.search', params)
    const json = safeJsonParse<Record<string, any>>(body)
    const list = json?.message?.body?.track_list
    if (!Array.isArray(list)) return []
    return list.map((item: Record<string, any>) => item?.track).filter((t: unknown) => t && typeof t === 'object')
  }

  let candidates = await search([
    { name: 'q_track', value: title },
    { name: 'q_artist', value: artist },
    { name: 's_track_rating', value: 'desc' }
  ])
  if (candidates.length === 0) {
    candidates = await search([
      { name: 'q', value: `${artist} ${title}`.trim() },
      { name: 's_track_rating', value: 'desc' }
    ])
  }
  const scored = candidates
    .filter((c) => Number(c.has_subtitles ?? 0) !== 0 || Number(c.has_richsync ?? 0) !== 0)
    .map((c) => ({ track: c, score: scoreMusixmatchCandidate({ trackName: c.track_name, artistName: c.artist_name, trackLength: Number(c.track_length ?? 0) }, title, artist, seconds) }))
    .filter((x) => x.score >= 10)
    .sort((a, b) => b.score - a.score)
  const best = scored[0]?.track
  if (!best) return null
  const trackId = String(best.track_id ?? '')
  if (!trackId) return null

  if (Number(best.has_richsync ?? 0) !== 0) {
    const body = await musixmatchSignedGet('track.richsync.get', [
      { name: 'track_id', value: trackId },
      { name: 'usertoken', value: token },
      { name: 'app_id', value: MUSIXMATCH_APP_ID }
    ])
    const json = safeJsonParse<Record<string, any>>(body)
    const raw = json?.message?.body?.richsync?.richsync_body
    if (typeof raw === 'string' && raw.trim()) {
      const richLines = safeJsonParse<{ ts: number; te: number; l?: { c: string; o: number; d: number }[] }[]>(raw)
      if (Array.isArray(richLines)) {
        const parsed: LyricsLine[] = []
        for (const line of richLines) {
          const startMs = Math.round((line.ts ?? 0) * 1000)
          const endMs = Math.round((line.te ?? 0) * 1000)
          const runs: TimedRun[] = (line.l ?? []).map((w) => ({
            startMs: startMs + Math.round((w.o ?? 0) * 1000),
            endMs: startMs + Math.round((w.o ?? 0) * 1000) + Math.round((w.d ?? 0) * 1000),
            raw: w.c ?? ''
          })).filter((r) => r.raw.length > 0)
          const words = wordsFromRuns(runs)
          if (words.length === 0) continue
          parsed.push({
            timeMs: Math.min(startMs, words[0].startMs),
            text: words.map((w) => w.text).join(' '),
            words,
            sungUntilMs: Math.max(endMs, words[words.length - 1].endMs)
          })
        }
        parsed.sort((a, b) => a.timeMs - b.timeMs)
        const withGaps = withInstrumentalGaps(parsed)
        if (nonEmpty(withGaps)) return withGaps
      }
    }
  }

  if (Number(best.has_subtitles ?? 0) !== 0) {
    const body = await musixmatchSignedGet('track.subtitle.get', [
      { name: 'track_id', value: trackId },
      { name: 'usertoken', value: token },
      { name: 'app_id', value: MUSIXMATCH_APP_ID }
    ])
    const json = safeJsonParse<Record<string, any>>(body)
    const raw = json?.message?.body?.subtitle?.subtitle_body
    if (typeof raw === 'string' && raw.trim()) {
      const lines = parseLrc(raw)
      if (lines.length > 0) return lines
    }
  }
  return null
}

// ── PaxSenix ──────────────────────────────────────────────────────────────
// Port of core/data/lyrics/PaxSenix.kt

export const PAXSENIX_API = 'https://api.paxsenix.org'
export const PAXSENIX_PUBLIC_PROXY = 'https://lyrics.paxsenix.org'
export const APPLE_CATALOG_SEARCH = 'https://amp-api.music.apple.com/v1/catalog/us/search'
export const MINIMUM_PAXSENIX_MATCH_SCORE = 10

let paxSenixCatalogToken: string | null = null
let paxSenixApiKey = process.env.PAXSENIX_API_KEY ?? ''

export function setPaxSenixApiKey(value: string): void {
  const trimmed = (value ?? '').trim()
  paxSenixApiKey = /^Bearer\s+/i.test(trimmed) ? trimmed.slice(7).trim() : trimmed
}

export function normalizePaxSenixApiKey(value: string): string {
  const trimmed = (value ?? '').trim()
  return /^Bearer\s+/i.test(trimmed) ? trimmed.slice(7).trim() : trimmed
}

const CATALOG_INDEX_JS = /\/assets\/index-[^"]+\.js/
const CATALOG_DEVELOPER_TOKEN = /(?:developerToken|jwt)\s*[:=]\s*["']([^"']+)["']/i

async function getPaxSenixCatalogToken(): Promise<string | null> {
  if (paxSenixCatalogToken) return paxSenixCatalogToken
  const html = await lyricsGet('https://music.apple.com/us/browse')
  if (!html) return null
  const script = CATALOG_INDEX_JS.exec(html)?.[0]
  if (!script) return null
  const scriptUrl = script.startsWith('http') ? script : `https://music.apple.com${script}`
  const body = await lyricsGet(scriptUrl)
  if (!body) return null
  const token = CATALOG_DEVELOPER_TOKEN.exec(body)?.[1]
  if (token) paxSenixCatalogToken = token
  return token ?? null
}

export interface PaxSenixCandidate {
  id: string
  title: string
  artist: string
  durationMs: number | null
}

function paxNormalize(value: string): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/\(feat\..*?\)|\(ft\..*?\)|\(with.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim()
}

export function scorePaxSenixCandidate(candidate: PaxSenixCandidate, title: string, artist: string, durationMs: number): number {
  const tt = paxNormalize(title)
  const ct = paxNormalize(candidate.title)
  const ta = paxNormalize(artist)
  const ca = paxNormalize(candidate.artist)
  let points = 0
  if (ct === tt) points += 60
  else if (ct.includes(tt) || tt.includes(ct)) points += 35
  if (ta && ca) {
    if (ca === ta) points += 40
    else if (ca.includes(ta) || ta.includes(ca)) points += 25
  }
  if (durationMs > 0 && candidate.durationMs && candidate.durationMs > 0) {
    const diff = Math.abs(durationMs - candidate.durationMs)
    if (diff <= 1500) points += 30
    else if (diff <= 3500) points += 20
    else if (diff <= 8000) points += 10
    else if (diff > 20_000) points -= 25
  }
  return points
}

function extractPaxSenixCandidates(element: unknown): PaxSenixCandidate[] {
  const direct = parsePaxSenixCandidateArray(element)
  if (direct.length > 0) return direct
  if (element && typeof element === 'object' && !Array.isArray(element)) {
    const obj = element as Record<string, unknown>
    const unwrapped = ['data', 'results', 'songs', 'tracks', 'items', 'candidates'].map((k) => obj[k]).find((v) => v !== undefined)
    if (unwrapped === undefined) return []
    const parsed = parsePaxSenixCandidateArray(unwrapped)
    if (parsed.length > 0) return parsed
    if (unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped)) {
      return Object.values(unwrapped as Record<string, unknown>).flatMap((v) => extractPaxSenixCandidates(v))
    }
  }
  return []
}

function parsePaxSenixCandidateArray(element: unknown): PaxSenixCandidate[] {
  let arr: unknown[] | null = null
  if (Array.isArray(element)) arr = element
  else if (element && typeof element === 'object') {
    const obj = element as Record<string, any>
    arr = [obj.data, obj.items, obj.tracks, obj.candidates].find((v) => Array.isArray(v)) ?? null
  }
  if (!arr) return []
  const out: PaxSenixCandidate[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, any>
    const attributes = obj.attributes && typeof obj.attributes === 'object' ? (obj.attributes as Record<string, any>) : undefined
    const id = (typeof obj.id === 'string' && obj.id) || (typeof attributes?.id === 'string' && attributes.id) || (typeof obj.trackId === 'string' && obj.trackId) || null
    if (!id) continue
    const title =
      (typeof attributes?.name === 'string' && attributes.name) ||
      (typeof obj.name === 'string' && obj.name) ||
      (typeof obj.title === 'string' && obj.title) ||
      (typeof attributes?.title === 'string' && attributes.title) ||
      ''
    let artistName = ''
    if (typeof attributes?.artistName === 'string') artistName = attributes.artistName
    else if (typeof obj.artistName === 'string') artistName = obj.artistName
    else if (typeof obj.artist === 'string') artistName = obj.artist
    else if (Array.isArray(obj.artists) && obj.artists[0] && typeof obj.artists[0].name === 'string') artistName = obj.artists[0].name
    const rawDur =
      (typeof attributes?.durationInMillis === 'number' && attributes.durationInMillis) ||
      (typeof obj.durationInMillis === 'number' && obj.durationInMillis) ||
      (typeof obj.duration_ms === 'number' && obj.duration_ms) ||
      (typeof obj.duration === 'number' ? obj.duration * 1000 : 0) ||
      null
    out.push({ id, title, artist: artistName || '', durationMs: rawDur })
  }
  return out
}

function bestPaxCandidate(root: unknown, title: string, artist: string, durationMs: number): PaxSenixCandidate | null {
  const scored = extractPaxSenixCandidates(root)
    .map((c) => ({ c, score: scorePaxSenixCandidate(c, title, artist, durationMs) }))
    .filter((x) => x.score >= MINIMUM_PAXSENIX_MATCH_SCORE)
    .sort((a, b) => b.score - a.score)
  return scored[0]?.c ?? null
}

export function parsePaxSenixResponse(raw: string): LyricsLine[] | null {
  const json = safeJsonParse<Record<string, unknown>>(raw)
  if (json && json.status === false) return null
  return parseProviderLyrics(raw)
}

export async function fetchPaxSenix(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const token = await getPaxSenixCatalogToken()
  if (!token) return null
  const q = new URLSearchParams({ term: `${ctx.title} ${ctx.artist}`, types: 'songs', limit: '10', l: 'en-US' })
  const body = await lyricsGetAuthorized(`${APPLE_CATALOG_SEARCH}?${q.toString()}`, token)
  const root = safeJsonParse(body)
  const best = bestPaxCandidate(root, ctx.title, ctx.artist, ctx.durationMs)
  if (!best) return null
  const url = `${PAXSENIX_PUBLIC_PROXY}/apple-music/lyrics?id=${encodeURIComponent(best.id)}&ttml=true`
  const lyricsBody = await lyricsGet(url)
  return lyricsBody ? parsePaxSenixResponse(lyricsBody) : null
}

export const fetchPaxSenixSpotify: LyricsProviderFn = async (ctx) => {
  if (!paxSenixApiKey) return null
  return await fetchGenericPaxAuthenticated(ctx)
}

export const fetchPaxSenixMusixmatch: LyricsProviderFn = async (ctx) => {
  if (!paxSenixApiKey) return null
  const q = new URLSearchParams({ t: ctx.title, a: ctx.artist, d: String(Math.floor(ctx.durationMs / 1000)) })
  const body = await lyricsGetBearer(`${PAXSENIX_API}/lyrics/musixmatch?${q.toString()}`, paxSenixApiKey)
  return body ? parsePaxSenixResponse(body) : await fetchGenericPaxAuthenticated(ctx)
}

async function fetchGenericPaxAuthenticated(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  if (!paxSenixApiKey) return null
  const q = new URLSearchParams({ title: ctx.title, artist: ctx.artist })
  const seconds = Math.floor(ctx.durationMs / 1000)
  if (seconds > 0) q.set('duration', String(seconds))
  const body = await lyricsGetBearer(`${PAXSENIX_API}/lyrics?${q.toString()}`, paxSenixApiKey)
  return body ? parsePaxSenixResponse(body) : null
}

// ── Unison ─────────────────────────────────────────────────────────────────
// Port of core/data/lyrics/Unison.kt

export const UNISON_BASE = 'https://unison.boidu.dev/lyrics'

export function parseUnisonResponse(json: Record<string, any> | null): LyricsLine[] | null {
  if (!json || json.success !== true) return null
  const data = json.data
  if (!data || typeof data !== 'object') return null
  const text = typeof data.lyrics === 'string' && data.lyrics.trim() ? data.lyrics : null
  if (!text) return null
  const format = String(data.format ?? '').toLowerCase()
  const syncType = String(data.syncType ?? '').toLowerCase()
  let lines: LyricsLine[]
  if (format === 'ttml') lines = parseTtml(text)
  else if (syncType === 'plain') {
    lines = text
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter((l: string) => l.length > 0)
      .map((l: string) => ({ timeMs: 0, text: l }))
  } else {
    const enhanced = parseEnhancedLrc(text)
    lines = enhanced.length > 0 ? enhanced : parseLrc(text)
  }
  return nonEmpty(lines)
}

export async function fetchUnison(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  const q = new URLSearchParams({ song: ctx.title, artist: ctx.artist })
  if (ctx.album && ctx.album.trim()) q.set('album', ctx.album)
  const seconds = Math.floor(ctx.durationMs / 1000)
  if (seconds > 0) q.set('duration', String(seconds))
  const body = await lyricsGet(`${UNISON_BASE}?${q.toString()}`)
  if (!body) return null
  return parseUnisonResponse(safeJsonParse<Record<string, any>>(body))
}

// ── Genius ─────────────────────────────────────────────────────────────────
// Port of core/data/lyrics/Genius.kt

export const GENIUS_USER_AGENT = 'Obsidian'
const GENIUS_TITLE_SEPARATOR = /\s*[-–—:]\s*/
const GENIUS_DECORATIVE = /[♪♫★☆【】《》「」~_]/g
const GENIUS_PRODUCER = /\b(?:prod(?:uced)?\.?(?:\s+by)?)\s+.*$/i
const GENIUS_NOISE = /\s*[(\[]\s*(?:from|feat\.?|ft\.?|featuring|with|prod\.?|produced by|official|lyrical|video|audio|remix|music video|visualizer|mv|hd|4k|hq|full song)[^)\]]*[)\]]|\s*\b(?:official\s+(?:music\s+)?(?:video|audio)|lyrical(?:\s+video)?|full\s+song|4k\s+video|hd\s+video|music\s+video)\b/gi
const GENIUS_BRACKETED = /\s*[(\[].*?[)\]]/g
const GENIUS_YOU_MIGHT = /\d*You might also like/gi
const GENIUS_TRAILING_EMBED = /\d*Embed\s*$/i

function geniusCleanQuery(text: string): string {
  const cleaned = (text ?? '')
    .replace(GENIUS_DECORATIVE, ' ')
    .replace(GENIUS_NOISE, ' ')
    .replace(GENIUS_PRODUCER, ' ')
    .split(' | ')[0]
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || (text ?? '').trim()
}

export function stripGeniusArtifacts(raw: string): string {
  return raw
    .replace(/\u00A0/g, ' ')
    .replace(/\u200B/g, ' ')
    .replace(/\uFEFF/g, ' ')
    .replace(GENIUS_YOU_MIGHT, '')
    .trim()
    .replace(GENIUS_TRAILING_EMBED, '')
    .trim()
}

export function geniusTextToLyricLines(text: string): LyricsLine[] {
  const result: LyricsLine[] = []
  let lastWasGap = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(GENIUS_TRAILING_EMBED, '').trim()
    if (!line) {
      if (!lastWasGap && result.length > 0) {
        result.push({ timeMs: 0, text: '' })
        lastWasGap = true
      }
    } else {
      result.push({ timeMs: 0, text: line })
      lastWasGap = false
    }
  }
  // remove leading/trailing gaps
  while (result.length > 0 && result[0].text === '') result.shift()
  while (result.length > 0 && result[result.length - 1].text === '') result.pop()
  return result
}

/** Extracts lyrics text from a Genius song page HTML. */
export function parseGeniusHtml(html: string): LyricsLine[] | null {
  if (!html) return null
  // capture div[data-lyrics-container=true] blocks
  const blocks: string[] = []
  const containerRe = /<div[^>]*data-lyrics-container\s*=\s*["']true["'][^>]*>/gi
  let match: RegExpExecArray | null
  const starts: number[] = []
  while ((match = containerRe.exec(html)) !== null) starts.push(match.index)
  if (starts.length > 0) {
    // take from each container start to the next container start (or the end of body)
    for (let i = 0; i < starts.length; i++) {
      const start = starts[i]
      const end = i + 1 < starts.length ? starts[i + 1] : Math.min(html.length, start + 60_000)
      blocks.push(html.slice(start, end))
    }
  } else {
    const lyrClass = /<div[^>]*class\s*=\s*["'][^"']*lyrics[^"']*["'][^>]*>/i.exec(html)
    if (!lyrClass) return null
    blocks.push(html.slice(lyrClass.index, Math.min(html.length, lyrClass.index + 60_000)))
  }
  const texts: string[] = []
  for (let block of blocks) {
    // drop excluded sub-containers by name (best-effort)
    block = block.replace(/<div[^>]*(?:data-exclude-from-selection\s*=\s*["']true["']|LyricsHeader__Container|SongBioPreview__Container|InreadAd__Container)[\s\S]*?<\/div>/gi, '')
    block = block.replace(/<(?:button|script|style)\b[\s\S]*?<\/(?:button|script|style)>/gi, '')
    block = block.replace(/<br\s*\/?>/gi, '\n')
    block = block.replace(/<p\b[^>]*>/gi, '\n')
    block = block.replace(/<[^>]+>/g, '')
    const text = decodeEntities(block).trim()
    if (text) texts.push(text)
  }
  const raw = texts.join('\n')
  if (!raw.trim()) return null
  const cleaned = stripGeniusArtifacts(raw)
  const lines = geniusTextToLyricLines(cleaned)
  return lines.length > 0 ? lines : null
}

export function parseGeniusSearchUrl(body: string, targetTitle: string, targetArtist: string): string | null {
  const root = safeJsonParse<Record<string, any>>(body)
  const sections = root?.response?.sections
  if (!Array.isArray(sections)) return null
  const songSection = sections.find((s: Record<string, any>) => s?.type === 'song')
  const hits = songSection?.hits
  if (!Array.isArray(hits)) return null
  const candidates = hits.map((h: Record<string, any>) => h?.result).filter((r: unknown) => r && typeof r === 'object')
  const nt = targetTitle.toLowerCase()
  const na = targetArtist.toLowerCase()
  let best: { url: string; score: number } | null = null
  for (const item of candidates as Record<string, any>[]) {
    const title = String(item.title ?? '').toLowerCase()
    const artist = String(item.artist_names ?? '').toLowerCase()
    const titleMatches = nt.length > 0 && (title === nt || title.includes(nt) || nt.includes(title))
    const artistMatches = na.length > 0 && (artist === na || artist.includes(na) || na.includes(artist))
    if (!titleMatches && !artistMatches) continue
    let score = 0
    if (title === nt) score += 50
    else if (titleMatches) score += 25
    if (artistMatches) score += artist === na ? 40 : 20
    const p = String(item.path ?? '')
    if (p.toLowerCase().includes('translation') && !nt.includes('translation')) score -= 30
    if (p.toLowerCase().includes('türkçe') || p.toLowerCase().includes('polskie-tlumaczenie')) score -= 40
    if (p.toLowerCase().includes('tracklist') || p.toLowerCase().includes('album-art')) score -= 50
    if (score <= 0) continue
    if (!best || score > best.score) best = { url: String(item.url ?? ''), score }
  }
  return best?.url || null
}

async function geniusGet(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': GENIUS_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: AbortSignal.timeout(8000)
    })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

export async function fetchGenius(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  try {
    const cleanTitle = geniusCleanQuery(ctx.title)
    const cleanArtist = geniusCleanQuery(ctx.artist)
    const titleParts = cleanTitle.split(GENIUS_TITLE_SEPARATOR).length > 1 ? cleanTitle.split(GENIUS_TITLE_SEPARATOR) : null
    let extractedTitle = cleanTitle
    let extractedArtist = cleanArtist
    if (titleParts && titleParts.length >= 2) {
      const p0 = titleParts[0].trim()
      const p1 = titleParts[1].trim()
      if (p0.toLowerCase() === cleanArtist.toLowerCase()) extractedTitle = p1
      else if (p1.toLowerCase() === cleanArtist.toLowerCase()) extractedTitle = p0
      else if (p0 && p1) extractedTitle = p1
      if (p0.toLowerCase() === cleanArtist.toLowerCase() || p1.toLowerCase() === cleanArtist.toLowerCase()) extractedArtist = cleanArtist
      else if (!cleanArtist) extractedArtist = p0
    }
    const titleWithoutBrackets = extractedTitle.replace(GENIUS_BRACKETED, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()

    const attempts: { query: string; title: string; artist: string }[] = []
    if (extractedArtist && extractedTitle) attempts.push({ query: `${extractedArtist} ${extractedTitle}`.trim(), title: extractedTitle, artist: extractedArtist })
    if (extractedArtist && titleWithoutBrackets && titleWithoutBrackets !== extractedTitle) {
      attempts.push({ query: `${extractedArtist} ${titleWithoutBrackets}`.trim(), title: titleWithoutBrackets, artist: extractedArtist })
    }
    if (cleanTitle !== extractedTitle) {
      attempts.push({ query: `${cleanArtist} ${cleanTitle}`.trim(), title: cleanTitle, artist: cleanArtist })
      attempts.push({ query: cleanTitle, title: extractedTitle, artist: extractedArtist })
    }
    if (titleWithoutBrackets) attempts.push({ query: titleWithoutBrackets, title: titleWithoutBrackets, artist: extractedArtist })
    else if (extractedTitle) attempts.push({ query: extractedTitle, title: extractedTitle, artist: extractedArtist })

    const seenQueries = new Set<string>()
    const distinctAttempts = attempts.filter((a) => {
      if (seenQueries.has(a.query)) return false
      seenQueries.add(a.query)
      return true
    })

    let songUrl: string | null = null
    for (const attempt of distinctAttempts) {
      const searchBody = await geniusGet(`https://genius.com/api/search/multi?q=${encodeURIComponent(attempt.query)}`)
      if (!searchBody) continue
      songUrl = parseGeniusSearchUrl(searchBody, attempt.title, attempt.artist)
      if (songUrl) break
    }
    if (!songUrl) return null
    const html = await geniusGet(songUrl)
    if (!html) return null
    return parseGeniusHtml(html)
  } catch (error) {
    log.warn(TAG, `Genius failed: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

// ── YouTube captions ──────────────────────────────────────────────────────

export function parseYouTubeJson3Captions(body: string): LyricsLine[] | null {
  const json = safeJsonParse<{ events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }[] }>(body)
  const events = json?.events
  if (!Array.isArray(events)) return null
  const lines: LyricsLine[] = []
  for (const ev of events) {
    if (typeof ev.tStartMs !== 'number') continue
    const text = (ev.segs ?? []).map((s) => s.utf8 ?? '').join('').replace(/\n/g, ' ').trim()
    if (!text) continue
    lines.push({ timeMs: ev.tStartMs, text, sungUntilMs: ev.dDurationMs ? ev.tStartMs + ev.dDurationMs : null })
  }
  lines.sort((a, b) => a.timeMs - b.timeMs)
  return nonEmpty(lines)
}

export async function fetchYouTubeTranscript(ctx: LyricsProviderContext): Promise<LyricsLine[] | null> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(ctx.videoId)) return null
  try {
    const yt = await getInnertube()
    const info = await yt.getBasicInfo(ctx.videoId, { client: 'IOS' as never })
    const tracks = info.captions?.caption_tracks ?? []
    if (tracks.length === 0) return null
    const nonAsr = tracks.find((t) => t.kind !== 'asr') ?? tracks[0]
    const english = tracks.find((t) => (t.language_code ?? '').startsWith('en')) ?? nonAsr
    const chosen = nonAsr ?? english
    const baseUrl = chosen?.base_url
    if (!baseUrl) return null
    const body = await lyricsGet(`${baseUrl}&fmt=json3`)
    if (body) {
      const lines = parseYouTubeJson3Captions(body)
      if (lines) return lines
    }
    return null
  } catch (error) {
    log.warn(TAG, `YouTube transcript failed: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}
