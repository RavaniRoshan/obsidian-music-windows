/* eslint-disable no-useless-escape */
/**
 * Port of Android core/sources/TrackMatcher.kt.
 * Decides whether one music source's track is the same recording as another's,
 * and what to put into search queries.
 */
import type { SourceCandidate } from './types'

export interface TrackTarget {
  title: string
  artist?: string
  durationSec?: number | null
  album?: string | null
  isExplicit?: boolean | null
  isVideo?: boolean
  isDirectYouTube?: boolean
  isrc?: string | null
}

const DISTRIBUTOR_LABELS = [
  't-series', 'tseries', 'zee music', 'zeemusic', 'sony music', 'sonymusic',
  'yrf', 'yash raj', 'yashraj', 'tips official', 'tips music', 'tipsofficial', 'tipsmusic',
  'speed records', 'speedrecords', 'saregama', 'aditya music', 'adityamusic',
  'lahari music', 'laharimusic', 'geet mp3', 'geetmp3', 'desire music', 'white hill',
  'whitehill', 'eros now', 'erosnow', 'shemaroo', 'venus', 'ishtar', 'pen movies',
  'pen music', 'think music', 'thinkmusic', 'anand audio', 'anandaudio', 'muzik247',
  'manorama music', 'sathyam videos', 'divo', 'times music', 'timesmusic',
  'universal music', 'universalmusic', 'warner music', 'warnermusic', 'svf',
  'junglee music', 'jungleemusic', 'desi music factory', 'vyrl', 'jjust music',
  'filmi gaane', 'filmigaane', 'bollywood classics', 'bollywoodclassics',
  'goldmines', 'ultra bollywood', 'ultramusic', 'rajshri', 'worldwide records', 'wave music'
]

const CJK_REGEX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const CYRILLIC_REGEX = /\p{Script=Cyrillic}/u
const DIACRITICS_REGEX = /\p{M}/gu
const VIDEO_TAG_REGEX = /[\(\[\{]\s*(?:official\s*(?:music\s*)?video|video|official\s*audio|audio|lyric(?:s)?(?:\s*video)?|full\s*(?:video\s*)?song|hd|4k|hq|visualizer|remastered?|extended|deluxe(?:\s+edition|\s+version)?|bonus\s+track|radio\s+edit|single\s+version|original\s+mix|(?:with|feat\.?|ft\.?)\s+[^)\]\}]+|from\s+[^)\]\}]+)\s*[\)\]\}]/gi
const TRAILING_DASH_TAG_REGEX = /\s*[-–—]\s*(?:\d{4}\s*)?remaster(?:ed)?(?:\s*\d{4})?|\s*[-–—]\s*(?:radio\s+edit|single\s+version|original\s+mix|\d{4}\s+mix)/gi
const ARTIST_SEPARATORS = /[,;&/•|]|\b(?:feat|ft|featuring|with|and|x)\b/gi
const INITIALS_PREFIX_REGEX = /^(?:[A-Za-z]\s*\.\s*){1,4}[A-Za-z]?$/
const TOKEN_REGEX = /[\p{L}\p{N}]+/gu

export const DURATION_LIMIT_SEC = 40
export const VIDEO_DURATION_LIMIT_SEC = 75
export const MIN_FULL_TRACK_SEC = 45

const PREVIEW_MARKERS = ['preview', 'sample', 'snippet', 'teaser', 'ringtone', '30s', '30sec']

export const VERSION_KEYWORDS = new Set([
  'remix', 'mix', 'live', 'acoustic', 'instrumental', 'karaoke',
  'slowed', 'reverb', 'speed', 'sped', 'edit', 'unplugged',
  'orchestral', 'extended', 'clean', 'radio', 'cover', 'covers',
  'tribute', 'parody', 'remake', 'mashup', 'lofi', 'lo-fi',
  'flip', 'rework', 'session', 'dance', 'club', 'bass boosted', '8d'
])

export const ALTERED_RECORDING_KEYWORDS = new Set([
  'remix', 'mix', 'live', 'acoustic', 'instrumental', 'karaoke',
  'slowed', 'reverb', 'speed', 'sped', 'unplugged',
  'orchestral', 'cover', 'covers', 'tribute', 'parody',
  'remake', 'mashup', 'lofi', 'lo-fi', 'flip', 'rework',
  'session', 'dance', 'club', 'bass boosted', '8d'
])

const STRIP_KEYWORDS = new Set(['official', 'audio', 'video', 'music', 'lyric', 'lyrics', 'hd', '4k', 'hq', 'full'])

export function normalize(text: string): string {
  if (!text) return ''
  return text
    .replace(/_/g, ' ')
    .normalize('NFD')
    .replace(DIACRITICS_REGEX, '')
    .trim()
}

export function isDistributorLabel(artist?: string | null): boolean {
  if (!artist || !artist.trim()) return false
  const clean = normalize(artist).toLowerCase().trim()
  const alphanumeric = clean.replace(/[^a-z0-9]/g, '')
  if (!alphanumeric) return false
  const inList = DISTRIBUTOR_LABELS.some((label) => {
    const labelAlpha = label.replace(/[^a-z0-9]/g, '')
    return alphanumeric === labelAlpha || alphanumeric.includes(labelAlpha)
  })
  return (
    inList ||
    alphanumeric.endsWith('vevo') ||
    alphanumeric.endsWith('records') ||
    alphanumeric.endsWith('official') ||
    alphanumeric.endsWith('company')
  )
}

export function cleanTitle(title: string, artist: string = ''): string {
  let t = (title ?? '').replace(/_/g, ' ')
  t = t.replace(VIDEO_TAG_REGEX, ' ')
  t = t.replace(TRAILING_DASH_TAG_REGEX, ' ')

  const firstSection = t.split(/[|•·/]{1,2}/)[0]?.trim() ?? t
  const dashParts = firstSection.split(/\s+[-–—]\s+/)
  let candidateTitle: string
  if (dashParts.length === 2) {
    const p0 = dashParts[0].trim()
    const p1 = dashParts[1].trim()
    const aNorm = normalize(artist).toLowerCase()
    const p0Norm = normalize(p0).toLowerCase()
    const p1Norm = normalize(p1).toLowerCase()
    if (aNorm && (p0Norm === aNorm || p0Norm.includes(aNorm) || aNorm.includes(p0Norm))) candidateTitle = p1
    else if (aNorm && (p1Norm === aNorm || p1Norm.includes(aNorm) || aNorm.includes(p1Norm))) candidateTitle = p0
    else candidateTitle = p0
  } else {
    candidateTitle = firstSection
  }

  const cleaned = candidateTitle
    .replace(/\b(?:subtitulad[oa]s?(?:\s+(?:en|al)\s+espa[nñ]ol)?|traducid[oa]s?(?:\s+(?:en|al)\s+espa[nñ]ol)?|con\s+letras?|sub\.?\s*espa[nñ]ol)\b/gi, ' ')
    .replace(/\b(?:song|lyrical|full song)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return cleaned || (title ?? '').trim()
}

export function extractAlteredVersions(title: string): Set<string> {
  const norm = normalize(title).toLowerCase()
  const tokens = new Set(norm.match(TOKEN_REGEX) ?? [])
  const found = new Set<string>()
  for (const v of ALTERED_RECORDING_KEYWORDS) {
    if (v.includes(' ') || v.includes('-')) {
      if (norm.includes(v)) found.add(v)
    } else if (tokens.has(v)) {
      found.add(v)
    }
  }
  return found
}

export function extractVersions(title: string): Set<string> {
  const norm = normalize(title).toLowerCase()
  const tokens = new Set(norm.match(TOKEN_REGEX) ?? [])
  const found = new Set<string>()
  for (const v of VERSION_KEYWORDS) {
    if (v.includes(' ') || v.includes('-')) {
      if (norm.includes(v)) found.add(v)
    } else if (tokens.has(v)) {
      found.add(v)
    }
  }
  return found
}

export interface TitleParts {
  words: string[]
  versions: Set<string>
  context: string[]
}

export function parseTitle(title: string, _artist: string = ''): TitleParts {
  const norm = normalize(title)
    .toLowerCase()
    .replace(/(?<=[\p{L}\p{N}])['’\u02BC`](?=[\p{L}\p{N}])/gu, '')
  const words: string[] = []
  const versions = new Set<string>()
  const context: string[] = []
  for (const token of norm.match(TOKEN_REGEX) ?? []) {
    if (VERSION_KEYWORDS.has(token)) versions.add(token)
    else if (STRIP_KEYWORDS.has(token)) context.push(token)
    else words.push(token)
  }
  return { words, versions, context }
}

export function coreOf(parts: TitleParts): string {
  return parts.words.join(' ')
}

export function searchableTitle(title: string, artist: string = ''): string {
  const p = parseTitle(title, artist)
  return [...p.words, ...p.versions].join(' ')
}

function tokenizeTitle(title: string): Set<string> {
  const norm = normalize(title).toLowerCase()
  const tokens = (norm.match(TOKEN_REGEX) ?? []).filter((t) => t.length > 0 && !STRIP_KEYWORDS.has(t))
  return new Set(tokens)
}

export function isTitleSimilar(targetTitle: string, candidateTitle: string, minOverlapRatio: number = 0.6): boolean {
  const targetAltered = extractAlteredVersions(targetTitle)
  const candidateAltered = extractAlteredVersions(candidateTitle)
  const unwantedAltered = [...candidateAltered].filter((v) => !targetAltered.has(v))
  if (unwantedAltered.length > 0) return false
  const missingAltered = [...targetAltered].filter((v) => !candidateAltered.has(v))
  if (missingAltered.length > 0) return false

  const tTokens = tokenizeTitle(cleanTitle(targetTitle))
  const cTokens = tokenizeTitle(cleanTitle(candidateTitle))
  if (tTokens.size === 0 || cTokens.size === 0) return false
  let overlap = 0
  for (const t of tTokens) if (cTokens.has(t)) overlap++
  const minSize = Math.min(tTokens.size, cTokens.size)
  return overlap / minSize >= minOverlapRatio
}

export function primaryArtist(artist: string): string {
  const cleaned = normalize((artist ?? '').replace(/_/g, ' ').replace(/\s*-\s*Topic\b/gi, ''))
  const parts = cleaned
    .split(ARTIST_SEPARATORS)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (parts.length === 0) return ''
  const first = parts[0]
  const merged = parts.length > 1 && INITIALS_PREFIX_REGEX.test(first) ? `${first} ${parts[1]}` : first
  return merged.replace(/\s+/g, ' ').trim().replace(/\.+$/, '')
}

export function artistNames(artist: string): Set<string> {
  const cleaned = normalize((artist ?? '').replace(/_/g, ' ').replace(/\s*-\s*Topic\b/gi, ''))
  return new Set(
    cleaned
      .split(ARTIST_SEPARATORS)
      .map((p) => p.trim().toLowerCase())
      .filter((p) => p.length > 0)
  )
}

function sameArtist(a: string, b: string): boolean {
  if (a === b) return true
  const aAlpha = a.replace(/[^a-z0-9]/g, '')
  const bAlpha = b.replace(/[^a-z0-9]/g, '')
  if (!aAlpha || !bAlpha) return false
  if (aAlpha === bAlpha) return true
  if (aAlpha.length > 3 && bAlpha.length > 3 && (aAlpha.includes(bAlpha) || bAlpha.includes(aAlpha))) return true
  return a.length > 3 && b.length > 3 && (a.includes(b) || b.includes(a))
}

function artistScore(wanted: string, got: string): number | null {
  const want = artistNames(wanted)
  const have = artistNames(got)
  if (want.size === 0 || have.size === 0) return 0
  let overlap = 0
  for (const w of want) {
    for (const h of have) {
      if (sameArtist(w, h)) {
        overlap++
        break
      }
    }
  }
  return overlap > 0 ? overlap * 100 : null
}

export function sharesArtist(wanted: string, got: string): boolean {
  const want = artistNames(wanted)
  const have = artistNames(got)
  if (want.size === 0 || have.size === 0) return false
  for (const w of want) {
    for (const h of have) {
      if (sameArtist(w, h)) return true
    }
  }
  return false
}

export function isPreviewSnippet(text?: string | null): boolean {
  if (!text) return false
  const lower = text.toLowerCase()
  return PREVIEW_MARKERS.some((marker) => lower.includes(marker))
}

export function isPreviewUrl(url?: string | null): boolean {
  if (!url) return false
  const lower = url.toLowerCase()
  return (
    lower.includes('p.scdn.co') ||
    lower.includes('audio-preview') ||
    lower.includes('dzcdn.net/preview') ||
    lower.includes('/preview/') ||
    lower.includes('preview.mp3') ||
    lower.includes('preview-')
  )
}

export function secondsOf(duration?: string | null): number | null {
  if (!duration) return null
  const asInt = Number(duration)
  if (Number.isInteger(asInt) && String(asInt) === duration.trim()) return asInt
  const parts = duration.split(':')
  if (parts.length === 2) {
    const m = Number(parts[0].trim())
    const s = Number(parts[1].trim())
    if (!Number.isFinite(m) || !Number.isFinite(s)) return null
    return m * 60 + s
  }
  if (parts.length === 3) {
    const h = Number(parts[0].trim())
    const m = Number(parts[1].trim())
    const s = Number(parts[2].trim())
    if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null
    return h * 3600 + m * 60 + s
  }
  return null
}

export function isSevereMismatch(expectedSec?: number | null, actualSec?: number | null, allowVideoDrift: boolean = false): boolean {
  if (expectedSec == null || actualSec == null) return false
  const limit = allowVideoDrift ? VIDEO_DURATION_LIMIT_SEC : DURATION_LIMIT_SEC
  return Math.abs(actualSec - expectedSec) > limit
}

function durationScore(wantedSec?: number | null, gotSec?: number | null, allowVideoDrift: boolean = false): number | null {
  if (wantedSec == null || gotSec == null) return 0
  if (isSevereMismatch(wantedSec, gotSec, allowVideoDrift)) return null
  const diff = Math.abs(wantedSec - gotSec)
  const maxSlack = allowVideoDrift ? VIDEO_DURATION_LIMIT_SEC : 35
  if (diff > maxSlack) return null
  return (maxSlack - diff) * 10
}

export function queries(target: TrackTarget): string[] {
  const clean = cleanTitle(target.title, target.artist ?? '')
  const cleanParsed = searchableTitle(clean, target.artist ?? '')
  const fullParsed = searchableTitle(target.title, target.artist ?? '')
  const artist = primaryArtist(target.artist ?? '')
  const isLabel = isDistributorLabel(target.artist)
  const out: string[] = []
  const hasSpecificArtist = artist.length > 0 && !isLabel
  if (cleanParsed) out.push(hasSpecificArtist ? `${cleanParsed} ${artist}` : cleanParsed)
  const cleanWordCount = cleanParsed.split(' ').filter((w) => w.length > 0).length
  if (fullParsed && fullParsed !== cleanParsed && cleanWordCount < 2) {
    out.push(hasSpecificArtist ? `${fullParsed} ${artist}` : fullParsed)
  }
  return Array.from(new Set(out))
}

export function scoreCandidate(candidate: SourceCandidate, target: TrackTarget, dolbyPreferred: boolean = false): number | null {
  const hasBothIsrc = !!(target.isrc && candidate.isrc)
  const sameIsrc = hasBothIsrc && String(target.isrc).toLowerCase() === String(candidate.isrc).toLowerCase()
  if (hasBothIsrc && !sameIsrc) return null

  const cleanTargetTitle = cleanTitle(target.title, target.artist ?? '')
  const cleanCandidateTitle = cleanTitle(candidate.title, candidate.artist ?? '')
  const wanted = parseTitle(target.title, target.artist ?? '')
  const wantedClean = parseTitle(cleanTargetTitle, target.artist ?? '')
  const got = parseTitle(candidate.title, candidate.artist ?? '')
  const gotClean = parseTitle(cleanCandidateTitle, candidate.artist ?? '')
  const wantedCore = coreOf(wanted)
  const wantedCleanCore = coreOf(wantedClean)
  const gotCore = coreOf(got)
  const gotCleanCore = coreOf(gotClean)
  if (!gotCore && !gotCleanCore) return null
  if (!wantedCore && !wantedCleanCore) return null

  const isTitleMatch =
    wantedCore === gotCore ||
    wantedCleanCore === gotCore ||
    (gotCleanCore !== '' && (wantedCore === gotCleanCore || wantedCleanCore === gotCleanCore)) ||
    (wantedCore.length > 3 && gotCore.length > 3 &&
      (wantedCleanCore.includes(gotCore) ||
        gotCore.includes(wantedCleanCore) ||
        (gotCleanCore.length > 3 && (wantedCleanCore.includes(gotCleanCore) || gotCleanCore.includes(wantedCleanCore))))) ||
    (wantedCore.length > 3 && gotCore.length > 3 && (wantedCore.includes(gotCore) || gotCore.includes(wantedCore)))
  if (!isTitleMatch) return null

  const setsEqual = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x))
  if (
    !setsEqual(wanted.versions, got.versions) &&
    !setsEqual(wantedClean.versions, got.versions) &&
    !setsEqual(wantedClean.versions, gotClean.versions)
  ) {
    return null
  }

  if (isPreviewSnippet(candidate.title) || isPreviewSnippet(candidate.trackId)) return null

  const candDuration = candidate.durationSec ?? secondsOf(candidate.durationText)
  if (candDuration != null && candDuration <= MIN_FULL_TRACK_SEC) {
    if (target.durationSec == null || (target.durationSec ?? 0) > MIN_FULL_TRACK_SEC) return null
  }

  const targetHasCjk = CJK_REGEX.test(target.title) || CJK_REGEX.test(target.artist ?? '')
  const candHasCjk = CJK_REGEX.test(candidate.title) || CJK_REGEX.test(candidate.artist ?? '')
  if (!targetHasCjk && candHasCjk) return null
  if (targetHasCjk && !candHasCjk) return null

  const targetHasCyrillic = CYRILLIC_REGEX.test(target.title) || CYRILLIC_REGEX.test(target.artist ?? '')
  const candHasCyrillic = CYRILLIC_REGEX.test(candidate.title) || CYRILLIC_REGEX.test(candidate.artist ?? '')
  if (!targetHasCyrillic && candHasCyrillic) return null
  if (targetHasCyrillic && !candHasCyrillic) return null

  const targetArtistBlank = !target.artist || target.artist.trim() === ''
  const candidateArtistBlank = !candidate.artist || candidate.artist.trim() === ''
  const isTargetLabel = isDistributorLabel(target.artist)
  const isCandidateLabel = isDistributorLabel(candidate.artist)
  const candArtistTokens = artistNames(candidate.artist ?? '')
  const targetArtistTokens = artistNames(target.artist ?? '')
  const targetTitleNorm = normalize(target.title).toLowerCase()
  const candidateTitleNorm = normalize(candidate.title).toLowerCase()
  const titleWordsSet = new Set([...wanted.words, ...wantedClean.words].map((w) => w.toLowerCase()))

  const artistInTargetTitle = [...candArtistTokens].some((a) => {
    if (a.length < 3 || titleWordsSet.has(a)) return false
    if (targetTitleNorm.includes(a)) return true
    return a.split(' ').some((part) => part.length >= 4 && !titleWordsSet.has(part) && targetTitleNorm.includes(part))
  })

  const targetArtistInCandTitle = [...targetArtistTokens].some((a) => {
    if (a.length < 3) return false
    if (candidateTitleNorm.includes(a)) return true
    if (candidate.title.toLowerCase().includes(a)) return true
    return a.split(' ').some((part) => part.length >= 4 && (candidateTitleNorm.includes(part) || candidate.title.toLowerCase().includes(part)))
  })

  const creditedArtistScore = artistScore(target.artist ?? '', candidate.artist ?? '')
  const hasArtistMatch = creditedArtistScore != null || (isCandidateLabel && targetArtistInCandTitle)

  const isVideoCand = candidate.title.toLowerCase().includes('video') || (candidate.format ?? '').toLowerCase().includes('video')
  const allowVideoDrift = hasArtistMatch || isVideoCand

  if (target.durationSec != null && candDuration != null && isSevereMismatch(target.durationSec, candDuration, allowVideoDrift)) {
    return null
  }

  const durScore = durationScore(target.durationSec, candDuration, allowVideoDrift)
  if (durScore == null) return null

  let artistScoreVal: number
  if (candidateArtistBlank) {
    if (!targetArtistBlank && !isTargetLabel) return null
    artistScoreVal = 0
  } else if (isTargetLabel) {
    if (!artistInTargetTitle) return null
    artistScoreVal = 100
  } else if (isCandidateLabel) {
    if (creditedArtistScore != null) artistScoreVal = creditedArtistScore
    else if (targetArtistInCandTitle) artistScoreVal = 100
    else return null
  } else if (targetArtistBlank) {
    if (!artistInTargetTitle) return null
    artistScoreVal = 100
  } else {
    const credited = creditedArtistScore != null ? creditedArtistScore : targetArtistInCandTitle ? 100 : null
    if (credited == null) return null
    artistScoreVal = credited
  }

  const isrcBonus = sameIsrc ? 500 : 0
  const atmosBonus = candidate.isDolbyAtmos && dolbyPreferred ? 300 : 0
  const qualityBonus =
    (candidate.sourceQuality ?? '').toUpperCase() === 'HI_RES_LOSSLESS'
      ? 60
      : candidate.isLossless || (candidate.sourceQuality ?? '').toUpperCase() === 'LOSSLESS'
        ? 20
        : 0
  return 1000 + isrcBonus + artistScoreVal + durScore + atmosBonus + qualityBonus
}

export function ranked(candidates: SourceCandidate[], target: TrackTarget, dolbyPreferred: boolean = false): SourceCandidate[] {
  const scored = candidates
    .map((candidate) => ({ candidate, score: scoreCandidate(candidate, target, dolbyPreferred) }))
    .filter((entry): entry is { candidate: SourceCandidate; score: number } => entry.score != null)
  scored.sort((a, b) => b.score - a.score)
  return scored.map((entry) => entry.candidate)
}

export function best(candidates: SourceCandidate[], target: TrackTarget, dolbyPreferred: boolean = false): SourceCandidate | null {
  return ranked(candidates, target, dolbyPreferred)[0] ?? null
}

export function sameRecordingAs(candidateSec?: number | null, expectedSec?: number | null): boolean {
  if (candidateSec == null || expectedSec == null) return true
  return Math.abs(candidateSec - expectedSec) <= 4
}
