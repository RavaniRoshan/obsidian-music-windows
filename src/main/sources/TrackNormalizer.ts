/* eslint-disable no-useless-escape */
/**
 * Port of Android core/utils/TrackNormalizer.kt.
 * Keeps MV/audio tag stripping and artist cleanup identical so matching behaviour is the same.
 */

const VIDEO_TAG_REGEX = /\s*[\(\[\{]\s*(?:official\s+(?:music\s+)?video|official\s+audio|audio|visualizer|lyric\s+video|lyrics|4k|hd|remastered|video\s+clip)\s*[\)\]\}]/gi
const FEAT_BRACKET_REGEX = /\s*[\(\[\{]\s*(?:feat|ft|featuring)\.?\s+[^)\]\}]+[\)\]\}]/gi
const FEAT_INLINE_REGEX = /\s+(?:feat|ft|featuring)\.?\s+.*$/gi
const TOPIC_SUFFIX_REGEX = /\s*-\s*topic\b/gi
const VEVO_SUFFIX_REGEX = /\bvevo\b/gi
const CLEAN_PUNCTUATION_REGEX = /[^\p{L}\p{N}\s]/gu
const WHITESPACE_REGEX = /\s+/g

const TYPE_KEYWORDS = new Set(['song', 'video', 'artist', 'album', 'single', 'ep', 'playlist', 'live'])
const SUBTITLE_SPLIT_REGEX = /\s*[•·・|]\s*|\s+[\.\-\u2013\u2014]\s*|(?<=\w)\s*\.\s+/
const DURATION_REGEX = /^\d{1,2}:\d{2}(?::\d{2})?$/
const YEAR_REGEX = /^(?:19|20)\d{2}$/

export function normalizeTitle(title: string): string {
  if (!title || !title.trim()) return ''
  let cleaned = title
  cleaned = cleaned.replace(VIDEO_TAG_REGEX, '')
  cleaned = cleaned.replace(FEAT_BRACKET_REGEX, '')
  cleaned = cleaned.replace(FEAT_INLINE_REGEX, '')
  cleaned = cleaned.replace(CLEAN_PUNCTUATION_REGEX, ' ')
  cleaned = cleaned.replace(WHITESPACE_REGEX, ' ').trim()
  return cleaned.toLowerCase()
}

export function normalizeArtist(artist: string): string {
  if (!artist || !artist.trim()) return ''
  let cleaned = artist
  cleaned = cleaned.replace(TOPIC_SUFFIX_REGEX, '')
  cleaned = cleaned.replace(VEVO_SUFFIX_REGEX, '')
  cleaned = cleaned.replace(FEAT_BRACKET_REGEX, '')
  cleaned = cleaned.replace(FEAT_INLINE_REGEX, '')
  cleaned = cleaned.replace(CLEAN_PUNCTUATION_REGEX, ' ')
  cleaned = cleaned.replace(WHITESPACE_REGEX, ' ').trim()
  return cleaned.toLowerCase()
}

export function createTrackKey(title: string, artist: string): string {
  const normTitle = normalizeTitle(title) || title.toLowerCase().trim()
  const normArtist = normalizeArtist(artist) || artist.toLowerCase().trim()
  return `${normTitle}::${normArtist}`
}

export function isMetadataNoiseToken(token: string): boolean {
  const lower = token.trim().toLowerCase()
  if (!lower) return true
  if (TYPE_KEYWORDS.has(lower)) return true
  if (lower.includes('view') || lower.includes('play') || lower.includes('subscriber') || lower.includes('audience') || lower.includes('listener')) return true
  if (lower.endsWith('ago') || lower.includes(' ago')) return true
  if (DURATION_REGEX.test(lower) || YEAR_REGEX.test(lower)) return true
  if (/^[\d,.]+\s*[kmb]?$/.test(lower)) return true
  return false
}

/**
 * Extracts a clean artist name and view count from a subtitle such as
 * "Song • 1.2M views • The Weeknd".
 */
export function parseSubtitleArtistAndViews(subtitle: string): { artist: string; views: number } {
  if (!subtitle || !subtitle.trim()) return { artist: '', views: 0 }
  const parts = subtitle
    .split(SUBTITLE_SPLIT_REGEX)
    .map((p) => p.trim().replace(/\.+$/, ''))
    .filter((p) => p.length > 0)
  let cleanArtist = ''
  let parsedViews = 0
  for (const part of parts) {
    const lower = part.toLowerCase()
    if (TYPE_KEYWORDS.has(lower)) continue
    if (lower.includes('view') || lower.includes('play') || lower.includes('subscriber') || /^[\d,.]+\s*[kmb]?$/i.test(lower)) {
      const digits = /([\d,.]+)\s*([kmb])?/i.exec(part)
      if (digits && !YEAR_REGEX.test(part.trim())) {
        const numStr = digits[1].replace(/,/g, '')
        const multiplier = digits[2]?.toLowerCase()
        const base = Number(numStr)
        let value = 0
        if (Number.isFinite(base)) {
          if (multiplier === 'k') value = base * 1_000
          else if (multiplier === 'm') value = base * 1_000_000
          else if (multiplier === 'b') value = base * 1_000_000_000
          else value = base
        }
        if (value > parsedViews && (lower.includes('view') || lower.includes('play') || !!multiplier)) {
          parsedViews = value
        }
      }
      continue
    }
    if (isMetadataNoiseToken(part)) continue
    if (!cleanArtist) cleanArtist = part
  }
  if (!cleanArtist && !isMetadataNoiseToken(subtitle) && !subtitle.includes('•') && !subtitle.includes('·')) {
    cleanArtist = subtitle
  }
  return { artist: cleanArtist, views: parsedViews }
}

export function formatViews(views: number): string {
  if (!views || views <= 0) return ''
  if (views >= 1_000_000_000) return `${(views / 1e9).toFixed(1)}B views`
  if (views >= 1_000_000) return `${(views / 1e6).toFixed(1)}M views`
  if (views >= 1_000) return `${(views / 1e3).toFixed(1)}K views`
  return `${views} views`
}
