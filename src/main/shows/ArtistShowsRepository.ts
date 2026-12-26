/**
 * Port of Android core/shows/ArtistShowsRepository.kt.
 * Fetches upcoming live concerts for an artist from Songkick search + Schema.org MusicEvent JSON-LD,
 * cached per normalized artist name.
 */
export const SONGKICK_BASE_URL = 'https://www.songkick.com'
export const SONGKICK_USER_AGENT = 'ObsidianMusic/1.0 (Android)'
export const MAX_SHOWS_CACHE = 64
export const MAX_UPCOMING_SHOWS = 20
const MAX_TOKENS = 400

import type { ArtistShow, ArtistShowsResult } from '../../shared/shows'

export type { ArtistShow, ArtistShowsResult }

const cache = new Map<string, ArtistShowsResult | null>()

const ARTIST_CARD_REGEX = /<li class="artist">[\s\S]*?<\/li>/g
const ARTIST_LINK_REGEX = /href="(\/artists\/\d+-[^"?#]+)"[^>]*>\s*<strong>([\s\S]*?)<\/strong>/g
const FALLBACK_ARTIST_LINK_REGEX = /href="(\/artists\/\d+-[^"?#]+)"/
const UPCOMING_COUNT_REGEX = /(\d+)\s+upcoming\s+event/i
const LD_JSON_REGEX = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
const HTML_TAG_REGEX = /<[^>]+>/g

export function unescapeHtml(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/g, ' ')
}

export function cleanArtistName(raw: string): string {
  let s = (raw ?? '').replace(/\s+-\s+Topic\b/gi, '').replace(/\bVEVO\b/gi, '')
  s = s.replace(/\s+/g, ' ').trim()
  return s
}

export function normalizedName(raw: string): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

export function containsTributeKeyword(name: string): boolean {
  return /\b(tribute|cover band|karaoke)\b/i.test(name ?? '')
}

function stripHtml(raw: string): string {
  return unescapeHtml((raw ?? '').replace(HTML_TAG_REGEX, '')).trim()
}

interface ArtistCandidate {
  path: string
  name: string
  norm: string
  upcomingCount: number
  isTribute: boolean
}

/** Port of ArtistShowsRepository.selectBestArtistPath. */
export function selectBestArtistPath(searchHtml: string, targetArtistName: string): string | null {
  const targetClean = cleanArtistName(targetArtistName)
  const targetNorm = normalizedName(targetClean)
  if (!targetNorm) return null
  const targetAllowsTribute = containsTributeKeyword(targetClean)

  const candidates: ArtistCandidate[] = []
  const cards = searchHtml.match(ARTIST_CARD_REGEX) ?? []
  const blockRegex = /<li class="artist">[\s\S]*?<\/li>/
  const sources = cards.length > 0 ? cards : [searchHtml]
  for (const block of sources) {
    const scope = blockRegex.exec(block)?.[0] ?? block
    let linkMatch: RegExpExecArray | null = null
    const linkRe = new RegExp(ARTIST_LINK_REGEX.source)
    linkMatch = linkRe.exec(scope)
    let path: string | null = null
    let rawName = ''
    if (linkMatch) {
      path = linkMatch[1]
      rawName = stripHtml(linkMatch[2] ?? '')
    } else {
      const fb = FALLBACK_ARTIST_LINK_REGEX.exec(scope)
      if (!fb) continue
      path = fb[1]
      rawName = stripHtml(scope.slice(scope.indexOf(fb[0]), scope.indexOf('</a>') >= 0 ? scope.indexOf('</a>') : undefined))
    }
    if (!path) continue
    const upcomingCount = Number(UPCOMING_COUNT_REGEX.exec(scope)?.[1] ?? 0) || 0
    candidates.push({
      path,
      name: rawName,
      norm: normalizedName(rawName),
      upcomingCount,
      isTribute: containsTributeKeyword(rawName)
    })
  }
  if (candidates.length === 0) return null

  const nonTribute = targetAllowsTribute ? candidates : candidates.filter((c) => !c.isTribute)
  const pool = nonTribute.length > 0 ? nonTribute : candidates

  // 1. Prefer an exact normalized name match, breaking ties by most upcoming events.
  const exact = pool.filter((c) => c.norm === targetNorm)
  if (exact.length > 0) {
    return exact.reduce((best, c) => (c.upcomingCount > best.upcomingCount ? c : best), exact[0]).path
  }

  // 2. Fallback: whole-token containment when the artist name uses punctuation or aliases.
  const targetTokens = targetClean
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2)
  if (targetTokens.length === 0) return null
  const fuzzy = pool.filter((c) => {
    const candLower = c.name.toLowerCase()
    return targetTokens.every((tok) => new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(candLower))
  })
  if (fuzzy.length === 0) return null
  return fuzzy.reduce((best, c) => (c.upcomingCount > best.upcomingCount ? c : best), fuzzy[0]).path
}

function extractJsonObjects(rawJson: string): Record<string, any>[] {
  try {
    const trimmed = rawJson.trim()
    if (trimmed.startsWith('[')) {
      const arr = JSON.parse(trimmed) as unknown[]
      return arr.filter((x): x is Record<string, any> => !!x && typeof x === 'object')
    }
    if (trimmed.startsWith('{')) return [JSON.parse(trimmed) as Record<string, any>]
    return []
  } catch {
    return []
  }
}

function extractPerformers(raw: unknown): string[] {
  const out: string[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const cleaned = unescapeHtml(String((item as Record<string, any>).name ?? '')).trim()
        if (cleaned) out.push(cleaned)
      }
    }
  } else if (raw && typeof raw === 'object') {
    const cleaned = unescapeHtml(String((raw as Record<string, any>).name ?? '')).trim()
    if (cleaned) out.push(cleaned)
  }
  return out
}

function matchesArtist(targetNorm: string, targetTokens: string[], performers: string[], eventName: string): boolean {
  if (!targetNorm) return true
  const candidates = performers.length > 0 ? performers : [eventName]
  return (
    candidates.some((cand) => {
      const candNorm = normalizedName(cleanArtistName(cand))
      if (candNorm === targetNorm) return true
      if (targetNorm.length >= 4 && (candNorm.includes(targetNorm) || targetNorm.includes(candNorm))) return true
      return targetTokens.length > 0 && targetTokens.every((tok) => cand.toLowerCase().includes(tok))
    }) || normalizedName(eventName).includes(targetNorm)
  )
}

function parseLocalDate(raw: string): { y: number; m: number; d: number; hasTime: boolean; hh: number; mm: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec((raw ?? '').trim())
  if (!m) return null
  return {
    y: Number(m[1]),
    m: Number(m[2]),
    d: Number(m[3]),
    hasTime: m[4] !== undefined,
    hh: Number(m[4] ?? 0),
    mm: Number(m[5] ?? 0)
  }
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export interface ParsedDateInfo {
  badgeMonth: string
  badgeDay: string
  formattedShortDate: string
  formattedFullDateTime: string
  formattedTime: string | null
  isUpcoming: boolean
}

export function parseDateInfo(startIso: string, _endIso: string | null, today: Date = new Date()): ParsedDateInfo | null {
  const p = parseLocalDate(startIso)
  if (!p) return null
  const date = new Date(p.y, p.m - 1, p.d)
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const isUpcoming = date.getTime() >= todayStart.getTime()
  const month = MONTH_SHORT[p.m - 1] ?? ''
  const dayShort = DAY_SHORT[date.getDay()] ?? ''
  const formattedShortDate = `${month} ${p.d}, ${p.y}`
  const formattedFullDateTime = `${dayShort}, ${month} ${p.d}, ${p.y}`
  let formattedTime: string | null = null
  if (p.hasTime) {
    const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12
    formattedTime = `${h12}:${String(p.mm).padStart(2, '0')} ${p.hh < 12 ? 'AM' : 'PM'}`
  }
  return {
    badgeMonth: month.toUpperCase(),
    badgeDay: String(p.d),
    formattedShortDate,
    formattedFullDateTime,
    formattedTime,
    isUpcoming
  }
}

function normalizeWebUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return null
  if (trimmed.toLowerCase().startsWith('http://')) return 'https://' + trimmed.slice(7)
  if (trimmed.toLowerCase().startsWith('https://')) return trimmed
  return null
}

function stripTrackingParams(url: string): string {
  try {
    const u = new URL(url)
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) u.searchParams.delete(key)
    return u.toString()
  } catch {
    return url
  }
}

function mapJsonEventToShow(obj: Record<string, any>, rawName: string, performers: string[], today: Date): ArtistShow | null {
  const startDateRaw = String(obj.startDate ?? '').trim()
  if (!startDateRaw) return null
  const endDateRaw = String(obj.endDate ?? '').trim() || null
  const dateInfo = parseDateInfo(startDateRaw, endDateRaw, today)
  if (!dateInfo) return null

  const location = (obj.location ?? {}) as Record<string, any>
  const address = (location.address ?? {}) as Record<string, any>
  const venueName = unescapeHtml(String(location.name ?? '')).trim()
  const city = unescapeHtml(String(address.addressLocality ?? '')).trim()
  const region = unescapeHtml(String(address.addressRegion ?? '')).trim() || null
  const country = unescapeHtml(String(address.addressCountry ?? '')).trim() || null
  const street = unescapeHtml(String(address.streetAddress ?? '')).trim() || null
  if (!venueName && !city) return null

  const whereSummary =
    [venueName || null, [city, country].filter(Boolean).join(', ') || null].filter(Boolean).join(' · ') || 'Venue TBA'
  const cityRegionCountry = Array.from(new Set([city, region, country].filter((x): x is string => !!x))).join(', ')
  const fullAddress = [street, cityRegionCountry].filter(Boolean).join(', ') || whereSummary

  const geo = (location.geo ?? {}) as Record<string, any>
  const lat = Number(geo.latitude)
  const lon = Number(geo.longitude)

  const rawStatus = String(obj.eventStatus ?? '').toLowerCase()
  if (rawStatus.includes('cancelled')) return null
  if (!dateInfo.isUpcoming) return null
  const isPostponed = rawStatus.includes('postponed') || rawStatus.includes('rescheduled')
  const statusLabel = rawStatus.includes('postponed') ? 'Postponed' : rawStatus.includes('rescheduled') ? 'Rescheduled' : 'Upcoming'

  const eventUrl = normalizeWebUrl(String(obj.url ?? ''))
  const offersArr = Array.isArray(obj.offers) ? obj.offers : obj.offers && typeof obj.offers === 'object' ? [obj.offers] : []
  const firstOfferUrl = offersArr[0]?.url
  const ticketUrl = normalizeWebUrl(firstOfferUrl != null ? String(firstOfferUrl) : null) ?? eventUrl
  const imageUrl = normalizeWebUrl(String(obj.image ?? ''))
  const desc = unescapeHtml(String(obj.description ?? '')).replace(/\s+/g, ' ').trim() || null
  const stableId = stampId(eventUrl ?? `${rawName}_${startDateRaw}_${venueName}`)

  return {
    id: stableId,
    title: rawName || whereSummary,
    startDateIso: startDateRaw,
    endDateIso: endDateRaw,
    badgeMonth: dateInfo.badgeMonth,
    badgeDay: dateInfo.badgeDay,
    formattedShortDate: dateInfo.formattedShortDate,
    formattedFullDateTime: dateInfo.formattedFullDateTime,
    formattedTime: dateInfo.formattedTime,
    venueName: venueName || city || 'Venue TBA',
    city,
    region,
    country,
    streetAddress: street,
    whereSummary,
    fullAddress,
    latitude: Number.isFinite(lat) && lat !== 0 ? lat : null,
    longitude: Number.isFinite(lon) && lon !== 0 ? lon : null,
    imageUrl: imageUrl ? stripTrackingParams(imageUrl) : null,
    eventUrl: eventUrl ? stripTrackingParams(eventUrl) : null,
    ticketUrl: ticketUrl ? stripTrackingParams(ticketUrl) : null,
    lineup: Array.from(new Set(performers)),
    description: desc,
    statusLabel,
    isCancelledOrPostponed: isPostponed,
    isUpcoming: true
  }
}

function stampId(input: string): string {
  let h = 0
  for (let i = 0; i < input.length; i++) {
    h = (Math.imul(31, h) + input.charCodeAt(i)) | 0
  }
  return String(h)
}

/** Port of ArtistShowsRepository.parseMusicEventsFromHtml. */
export function parseMusicEventsFromHtml(html: string, targetArtistName: string, artistUrl: string | null = null, today: Date = new Date()): ArtistShowsResult {
  const targetClean = cleanArtistName(targetArtistName)
  const targetNorm = normalizedName(targetClean)
  const targetTokens = targetClean
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2)

  const parsed: ArtistShow[] = []
  const seenKeys = new Set<string>()
  const ldRe = new RegExp(LD_JSON_REGEX.source, 'gi')
  let blockMatch: RegExpExecArray | null
  while ((blockMatch = ldRe.exec(html)) !== null) {
    const rawJson = (blockMatch[1] ?? '').trim()
    if (!rawJson) continue
    for (const obj of extractJsonObjects(rawJson)) {
      const type = String(obj['@type'] ?? '')
      if (type.toLowerCase() !== 'musicevent') continue
      const performers = extractPerformers(obj.performer)
      const rawName = unescapeHtml(String(obj.name ?? '')).trim()
      if (!matchesArtist(targetNorm, targetTokens, performers, rawName)) continue
      const show = mapJsonEventToShow(obj, rawName, performers, today)
      if (!show) continue
      const dedupeKey = `${normalizedName(show.venueName)}|${show.startDateIso}|${normalizedName(show.title)}`
      if (seenKeys.has(dedupeKey)) continue
      seenKeys.add(dedupeKey)
      parsed.push(show)
    }
  }
  const upcoming = parsed
    .filter((s) => s.isUpcoming)
    .sort((a, b) => a.startDateIso.localeCompare(b.startDateIso))
    .slice(0, MAX_UPCOMING_SHOWS)
  return { artistUrl, shows: upcoming, hasUpcoming: upcoming.length > 0 }
}

async function fetchHtml(url: string, timeoutMs: number = 15_000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': SONGKICK_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

/** Fetches upcoming shows for an artist from Songkick (with an in-memory LRU cache). */
export async function showsForArtist(artistName: string): Promise<ArtistShowsResult | null> {
  const clean = cleanArtistName(artistName)
  const key = normalizedName(clean)
  if (!key) return null
  if (cache.has(key)) {
    const cached = cache.get(key) ?? null
    // refresh LRU order
    cache.delete(key)
    cache.set(key, cached)
    return cached
  }

  const encoded = encodeURIComponent(clean)
  const searchHtml = await fetchHtml(`${SONGKICK_BASE_URL}/search?utf8=%E2%9C%93&type=artists&query=${encoded}`)
  let result: ArtistShowsResult | null = null
  if (searchHtml) {
    const artistPath = selectBestArtistPath(searchHtml, clean)
    if (!artistPath) {
      result = { artistUrl: null, shows: [], hasUpcoming: false }
    } else {
      const artistUrl = `${SONGKICK_BASE_URL}${artistPath}`
      const artistHtml = await fetchHtml(artistUrl)
      if (artistHtml) {
        result = parseMusicEventsFromHtml(artistHtml, clean, artistUrl)
        if (result.shows.length === 0) {
          const calHtml = await fetchHtml(`${artistUrl}/calendar`)
          if (calHtml) {
            const calResult = parseMusicEventsFromHtml(calHtml, clean, `${artistUrl}/calendar`)
            if (calResult.shows.length > 0) result = calResult
          }
        }
      }
    }
  }
  cache.set(key, result)
  while (cache.size > MAX_SHOWS_CACHE) {
    const first = cache.keys().next().value
    if (first === undefined) break
    cache.delete(first)
  }
  return result
}

export function clearArtistShowsCache(): void {
  cache.clear()
}

export { MAX_TOKENS }
