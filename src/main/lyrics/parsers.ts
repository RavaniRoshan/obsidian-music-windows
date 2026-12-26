/* eslint-disable no-useless-escape */
/**
 * Lyrics parsers ported from the Android app:
 * - core/data/lyrics/LrcLib.kt (parseLrc, word stamps)
 * - core/data/lyrics/EnhancedLrc.kt
 * - core/data/lyrics/TtmlLyrics.kt
 * - core/data/lyrics/ProviderLyrics.kt (ProviderLyrics + KaraokeLrc)
 * - core/data/lyrics/LyricsQuery.kt (forLyricsSearch / artistForLyricsSearch)
 */
import type { LyricsLine, LyricsWord } from '../../shared/types'
import { MIN_GAP_MS, withInstrumentalGaps, wordsFromRuns, type TimedRun } from './models'

// ── Timestamp helpers ─────────────────────────────────────────────────────

export function stampToMs(minutes: string | number, seconds: string | number, fraction: string): number {
  const min = Number(minutes) || 0
  const sec = Number(seconds) || 0
  const fracStr = String(fraction ?? '')
  let fracMs = 0
  if (fracStr.length === 3) fracMs = Number(fracStr)
  else if (fracStr.length === 2) fracMs = Number(fracStr) * 10
  else if (fracStr.length === 1) fracMs = Number(fracStr) * 100
  return min * 60_000 + sec * 1_000 + fracMs
}

const WORD_STAMP = /<(\d{1,3}):(\d{2})[.:](\d{2,3})>/g
const STAMP_FROM_START = /^\[(\d{1,3}):(\d{2})[.:](\d{2,3})\]/

export function parseWordsFromBody(body: string): LyricsWord[] {
  const marks: { startMs: number; index: number; end: number }[] = []
  const re = new RegExp(WORD_STAMP.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    marks.push({ startMs: stampToMs(m[1], m[2], m[3]), index: m.index, end: m.index + m[0].length })
  }
  if (marks.length === 0) return []
  const runs: TimedRun[] = marks.map((mark, i) => {
    const next = marks[i + 1]
    const until = next ? next.index : body.length
    return { startMs: mark.startMs, endMs: next ? next.startMs : mark.startMs, raw: body.slice(mark.end, until) }
  })
  return wordsFromRuns(runs)
}

/** Port of LrcLib.parseLrc: parses [mm:ss.xx] LRC with optional word stamps. */
export function parseLrc(lrc: string): LyricsLine[] {
  if (!lrc) return []
  const all: LyricsLine[] = []
  for (const rawLine of lrc.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    // Collect all leading timestamps (multi-stamp LRC lines are expanded)
    const stamps: number[] = []
    let rest = line
    let m: RegExpExecArray | null
    const leading = new RegExp(STAMP_FROM_START.source)
    while ((m = leading.exec(rest)) !== null) {
      stamps.push(stampToMs(m[1], m[2], m[3]))
      rest = rest.slice(m[0].length)
    }
    if (stamps.length === 0) continue
    let body = rest
    let alignment: 'start' | 'end' = 'start'
    if (body.startsWith('<R>')) {
      alignment = 'end'
      body = body.slice(3)
    }
    const words = parseWordsFromBody(body)
    const text = body.replace(WORD_STAMP, '').trim()
    for (const timeMs of stamps) {
      all.push({ timeMs, text, words, ...(alignment === 'end' ? { isBackground: false } : {}) })
    }
  }
  all.sort((a, b) => a.timeMs - b.timeMs)

  const kept = all.filter((line, index) => {
    if (line.text.length > 0) return true
    const next = all[index + 1]
    if (!next) return true
    return next.timeMs - line.timeMs >= MIN_GAP_MS
  })
  const first = kept[0]
  if (first && first.text.length > 0 && first.timeMs >= MIN_GAP_MS) {
    return [{ timeMs: 0, text: '' }, ...kept]
  }
  return kept
}

// ── Enhanced LRC (A2) ────────────────────────────────────────────────────

const ENHANCED_LINE = /^\[(\d{1,3}):(\d{2})[.:](\d{2,3})](.*)$/
const ENHANCED_WORD = /<(\d{1,3}):(\d{2})[.:](\d{2,3})>([^<]*)/g
export const ENHANCED_TAIL_MS = 800

export function decodeEntities(text: string): string {
  if (!text || !text.includes('&')) return text
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** Port of EnhancedLrc.parse: LRC where each word has a `<mm:ss.xx>` stamp. */
export function parseEnhancedLrc(lrc: string): LyricsLine[] {
  if (!lrc) return []
  const rows: { timeMs: number; words: { startMs: number; text: string }[]; plain: string }[] = []
  for (const rawLine of lrc.split(/\r?\n/)) {
    const m = ENHANCED_LINE.exec(rawLine.trim())
    if (!m) continue
    const timeMs = stampToMs(m[1], m[2], m[3])
    const body = m[4]
    const words: { startMs: number; text: string }[] = []
    const wre = new RegExp(ENHANCED_WORD.source, 'g')
    let wm: RegExpExecArray | null
    while ((wm = wre.exec(body)) !== null) {
      words.push({ startMs: stampToMs(wm[1], wm[2], wm[3]), text: wm[4] })
    }
    rows.push({ timeMs, words, plain: body.trim() })
  }
  rows.sort((a, b) => a.timeMs - b.timeMs)
  if (!rows.some((r) => r.words.length > 0)) return []

  const out: LyricsLine[] = []
  rows.forEach((row, index) => {
    if (row.words.length === 0) {
      const text = decodeEntities(row.plain)
      if (text.length > 0) out.push({ timeMs: row.timeMs, text })
      return
    }
    const lastWordStart = row.words[row.words.length - 1].startMs
    const lineEnd = rows[index + 1]?.timeMs ?? lastWordStart + ENHANCED_TAIL_MS
    const runs: TimedRun[] = row.words.map((w, i) => ({
      startMs: w.startMs,
      endMs: row.words[i + 1]?.startMs ?? lineEnd,
      raw: decodeEntities(w.text)
    }))
    const words = wordsFromRuns(runs)
    if (words.length === 0) return
    out.push({
      timeMs: Math.min(row.timeMs, words[0].startMs),
      text: words.map((w) => w.text).join(' '),
      words
    })
  })
  return withInstrumentalGaps(out)
}

// ── TTML ──────────────────────────────────────────────────────────────────

export function ttmlTime(value: string | null | undefined): number | null {
  const raw = (value ?? '').trim()
  if (!raw) return null
  if (raw.endsWith('ms')) {
    const n = Number(raw.slice(0, -2))
    return Number.isFinite(n) ? n : null
  }
  const stripped = raw.endsWith('s') ? raw.slice(0, -1) : raw
  const parts = stripped.split(':')
  let seconds: number | null = null
  if (parts.length === 1) {
    seconds = Number(parts[0])
  } else if (parts.length === 2) {
    const m = Number(parts[0])
    const s = Number(parts[1])
    seconds = Number.isFinite(m) && Number.isFinite(s) ? m * 60 + s : null
  } else if (parts.length === 3) {
    const h = Number(parts[0])
    const m = Number(parts[1])
    const s = Number(parts[2])
    seconds = Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s) ? h * 3600 + m * 60 + s : null
  }
  if (seconds == null || !Number.isFinite(seconds)) return null
  return Math.round(seconds * 1000)
}

function parseAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1].toLowerCase()] = m[3] !== undefined ? m[3] : (m[4] ?? '')
  }
  return attrs
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ''))
}

interface TtmlPiece {
  kind: 'text' | 'timed'
  text: string
  startMs?: number
  endMs?: number
}

const SKIPPED_ROLES = new Set(['x-translation', 'x-roman'])

function attr(attrs: Record<string, string>, ...names: string[]): string {
  for (const n of names) {
    const v = attrs[n.toLowerCase()]
    if (v !== undefined && v !== '') return v
  }
  return ''
}

function collectTtmlPieces(inner: string, out: TtmlPiece[], backing: TtmlPiece[]): void {
  const re = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi
  let lastIndex = 0
  let m: RegExpExecArray | null
  const pushText = (raw: string): void => {
    const text = decodeEntities(raw)
    if (text.length > 0) out.push({ kind: 'text', text })
  }
  while ((m = re.exec(inner)) !== null) {
    if (m.index > lastIndex) pushText(inner.slice(lastIndex, m.index))
    const attrs = parseAttrs(m[1])
    const role = attr(attrs, 'ttm:role', 'role')
    const begin = ttmlTime(attr(attrs, 'begin'))
    const end = ttmlTime(attr(attrs, 'end'))
    const content = m[2]
    const sink = role === 'x-bg' ? backing : out
    const hasNestedSpan = /<span\b/i.test(content)
    if (begin != null && end != null && !hasNestedSpan) {
      sink.push({ kind: 'timed', text: decodeEntities(stripTags(content)), startMs: begin, endMs: end })
    } else {
      collectTtmlPieces(content, sink, backing)
    }
    lastIndex = m.index + m[0].length
    if (role !== 'x-bg' && SKIPPED_ROLES.has(role)) {
      // skipped entirely
    }
  }
  if (lastIndex < inner.length) pushText(inner.slice(lastIndex))
}

function mergeTtmlWords(pieces: TtmlPiece[]): LyricsWord[] {
  const words: LyricsWord[] = []
  let current = ''
  let start = 0
  let end = 0
  let timed = false
  const flush = (): void => {
    const text = current.trim()
    current = ''
    if (text.length > 0 && timed) words.push({ startMs: start, endMs: end, text })
    timed = false
  }
  for (const piece of pieces) {
    if (piece.kind === 'text') {
      if (piece.text.trim().length === 0) flush()
      else if (timed) current += piece.text
    } else {
      if (piece.text.trim().length === 0) continue
      if (/^\s/.test(piece.text)) flush()
      if (current.length === 0) start = piece.startMs ?? 0
      current += piece.text.trim()
      end = piece.endMs ?? piece.startMs ?? 0
      timed = true
      if (/\s$/.test(piece.text)) flush()
    }
  }
  flush()
  return words
}

/** Port of TtmlLyrics.parse: word-timed TTML (Apple Music style). */
export function parseTtml(ttml: string): LyricsLine[] {
  if (!ttml) return []
  try {
    const paragraphs: { attrs: Record<string, string>; inner: string }[] = []
    const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi
    let m: RegExpExecArray | null
    while ((m = pRe.exec(ttml)) !== null) {
      paragraphs.push({ attrs: parseAttrs(m[1]), inner: m[2] })
    }
    if (paragraphs.length === 0) return []

    const sung: { line: LyricsLine; role: string }[] = []
    for (const para of paragraphs) {
      const role = attr(para.attrs, 'ttm:role', 'role').toLowerCase()
      if (SKIPPED_ROLES.has(role)) continue
      const pieces: TtmlPiece[] = []
      const backing: TtmlPiece[] = []
      collectTtmlPieces(para.inner, pieces, backing)
      const words = mergeTtmlWords(pieces)
      const backgroundWords = mergeTtmlWords(backing)

      const begin = ttmlTime(attr(para.attrs, 'begin'))
      const end = ttmlTime(attr(para.attrs, 'end'))

      if (words.length === 0) {
        const text = stripTags(para.inner).trim()
        if (!text || begin == null) continue
        const sungUntil = end != null && end > begin ? end : null
        sung.push({ line: { timeMs: begin, text, sungUntilMs: sungUntil, ...(role === 'x-bg' ? { isBackground: true } : {}) }, role })
        continue
      }
      const lineTime = begin != null ? Math.min(begin, words[0].startMs) : words[0].startMs
      const line: LyricsLine = {
        timeMs: lineTime,
        text: words.map((w) => w.text).join(' '),
        words,
        ...(role === 'x-bg' ? { isBackground: true } : {})
      }
      sung.push({ line, role })
      if (backgroundWords.length > 0) {
        sung.push({
          line: {
            timeMs: backgroundWords[0].startMs,
            text: backgroundWords.map((w) => w.text).join(' '),
            words: backgroundWords,
            isBackground: true
          },
          role: 'x-bg'
        })
      }
    }
    const sorted = sung.map((s) => s.line).sort((a, b) => a.timeMs - b.timeMs)
    return withInstrumentalGaps(sorted)
  } catch {
    return []
  }
}

// ── Karaoke LRC (QQ/QRC / NetEase YRC) ──────────────────────────────────

const KARAOKE_LINE = /^\[(\d{1,8}),(\d{1,8})](.*)$/
const PREFIX_WORD = /\((\d{1,8}),(\d{1,8})(?:,\d{1,8})?\)([^()]*)/g
const SUFFIX_WORD = /([^()]*)\((\d{1,8}),(\d{1,8})(?:,\d{1,8})?\)/g
const WORD_TIME = /\(\d{1,8},\d{1,8}(?:,\d{1,8})?\)/g
const LYRIC_CONTENT = /LyricContent\s*=\s*"([^"]*)"/i

export function lyricContentOf(raw: string): string {
  const m = LYRIC_CONTENT.exec(raw ?? '')
  if (!m) return raw
  return decodeEntities(m[1])
}

export function looksLikeKaraoke(raw: string): boolean {
  return lyricContentOf(raw)
    .split(/\r?\n/)
    .some((line) => {
      const m = KARAOKE_LINE.exec(line.trim())
      if (!m) return false
      const body = m[3]
      const hasPrefix = /\((\d{1,8}),(\d{1,8})(?:,\d{1,8})?\)([^()]*)/.test(body)
      const hasSuffix = /([^()]*)\((\d{1,8}),(\d{1,8})(?:,\d{1,8})?\)/.test(body)
      return hasPrefix || hasSuffix
    })
}

export function parseKaraoke(raw: string): LyricsLine[] {
  const rows: LyricsLine[] = []
  for (const source of lyricContentOf(raw).split(/\r?\n/)) {
    const m = KARAOKE_LINE.exec(source.trim())
    if (!m) continue
    const lineStart = Number(m[1])
    const lineDuration = Number(m[2])
    const body = m[3]

    const timedFrom = (re: RegExp, textIndex: number, startIndex: number, durIndex: number): LyricsWord[] => {
      const runs: TimedRun[] = []
      const r = new RegExp(re.source, re.flags)
      let wm: RegExpExecArray | null
      while ((wm = r.exec(body)) !== null) {
        const startMs = Number(wm[startIndex])
        runs.push({ startMs, endMs: startMs + Number(wm[durIndex]), raw: decodeEntities(wm[textIndex]) })
      }
      return wordsFromRuns(runs)
    }
    const prefixed = timedFrom(PREFIX_WORD, 3, 1, 2)
    const suffixed = timedFrom(SUFFIX_WORD, 1, 2, 3)
    const lenOf = (ws: LyricsWord[]): number => ws.reduce((a, w) => a + w.text.length, 0)
    const words = lenOf(prefixed) >= lenOf(suffixed) ? prefixed : suffixed
    if (words.length === 0) continue
    const text = decodeEntities(body.replace(WORD_TIME, '')).trim()
    if (!text) continue
    rows.push({
      timeMs: Math.min(lineStart, words[0].startMs),
      text,
      words,
      sungUntilMs: lineDuration > 0 ? lineStart + lineDuration : null
    })
  }
  rows.sort((a, b) => a.timeMs - b.timeMs)
  return withInstrumentalGaps(rows)
}

// ── Provider payload wrapper ─────────────────────────────────────────────

const CONTENT_KEYS = [
  'ttml', 'ttmlContent', 'lyrics', 'lrc', 'content', 'text',
  'plainLyrics', 'syncedLyrics', 'line', 'lines', 'lyric',
  'data', 'result', 'response'
]

function extractContent(element: unknown): string | null {
  if (element === null || element === undefined) return null
  if (typeof element === 'string') {
    const text = element.trim()
    try {
      const nested = JSON.parse(text)
      if (nested !== null && typeof nested !== 'object') return text
      if (nested !== null && typeof nested === 'object') return extractContent(nested)
    } catch {
      // not JSON, plain text
    }
    return text
  }
  if (typeof element === 'number' || typeof element === 'boolean') return null
  if (Array.isArray(element)) {
    const parts = element.map(extractContent).filter((x): x is string => x !== null)
    return parts.length > 0 ? parts.join('\n') : null
  }
  if (typeof element === 'object') {
    const obj = element as Record<string, unknown>
    if (obj.isError === true || obj.ok === false) return null
    if (obj.error !== undefined && obj.error !== null && obj.error !== false && obj.error !== '') return null
    for (const key of CONTENT_KEYS) {
      if (key in obj) {
        const found = extractContent(obj[key])
        if (found !== null && found.trim().length > 0) return found
      }
    }
    if (obj.metadata) {
      const found = extractContent(obj.metadata)
      if (found !== null && found.trim().length > 0) return found
    }
    if (obj.words) return extractContent(obj.words)
  }
  return null
}

export function unwrapProviderPayload(raw: string): string | null {
  let value = (raw ?? '').replace(/\uFEFF/g, '').trim()
  if (value.startsWith('```')) {
    const lines = value.split(/\r?\n/)
    const inner = lines.slice(1)
    if (inner.length > 0 && inner[inner.length - 1].trim() === '```') inner.pop()
    value = inner.join('\n').trim()
  }
  if (!value) return null
  try {
    const json = JSON.parse(value)
    const extracted = extractContent(json)
    return extracted !== null ? extracted.trim() || null : null
  } catch {
    return value
  }
}

function unescapeTtml(value: string): string {
  if (!/&lt;tt/i.test(value)) return value
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function parsePlainLyrics(content: string): LyricsLine[] {
  if (/\b(?:lyrics? (?:not found|unavailable)|error)\b/i.test(content)) return []
  return content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => !/^\[[A-Za-z]+:.*]$/.test(l))
    .map((l) => ({ timeMs: 0, text: l }))
}

/** Port of ProviderLyrics.parse: unwraps JSON envelopes and detects TTML / karaoke / LRC / plain text. */
export function parseProviderLyrics(raw: string): LyricsLine[] | null {
  const unwrapped = unwrapProviderPayload(raw)
  if (unwrapped === null) return null
  const content = unescapeTtml(unwrapped)
  let lines: LyricsLine[]
  if (/<tt(?:\s|>)/i.test(content) || content.toLowerCase().includes('http://www.w3.org/ns/ttml')) {
    lines = parseTtml(content)
  } else if (looksLikeKaraoke(content)) {
    lines = parseKaraoke(content)
  } else if (content.trimStart().startsWith('<')) {
    lines = []
  } else {
    lines = parseEnhancedLrc(content)
    if (lines.length === 0) lines = parseLrc(content)
    if (lines.length === 0) lines = parsePlainLyrics(content)
  }
  return lines.some((l) => l.text.trim().length > 0) ? lines : null
}

// ── Lyrics query cleaning (LyricsQuery.kt) ──────────────────────────────

const CREDIT_PATTERNS: RegExp[] = [
  /\s*[(\[]\s*(feat|ft|featuring|with)\b[^)\]]*[)\]]/gi,
  /\s+(feat|ft|featuring)\.?\s+.*$/gi,
  /\s*[(\[]\s*(official\s*)?(music\s*)?(video|audio|visuali[sz]er|lyrics?\s*video|lyrics?|m\/?v|hd|hq|4k|full\s*song)\s*[)\]]/gi,
  /\s*[(\[]\s*official\s*[)\]]/gi
]

/** A YouTube title, as a lyrics database would have indexed it. */
export function forLyricsSearch(title: string): string {
  let name = title ?? ''
  for (const pattern of CREDIT_PATTERNS) {
    name = name.replace(new RegExp(pattern.source, pattern.flags), ' ')
  }
  const cleaned = name.replace(/\s+/g, ' ').trim().replace(/[,–—-]+$/, '').trim()
  return cleaned || (title ?? '').trim()
}

export function artistForLyricsSearch(artist: string): string {
  const stripped = (artist ?? '').replace(/\s*-\s*Topic$/, '').trim()
  return stripped || (artist ?? '').trim()
}
