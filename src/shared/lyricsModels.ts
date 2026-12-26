/**
 * Lyrics model helpers ported from Android core/data/lyrics/LyricLine.kt,
 * SyllableRuns.kt and LyricGaps.kt.
 */
import type { LyricsLine, LyricsWord } from './types'

export const MIN_GAP_MS = 4000

export interface TimedRun {
  startMs: number
  endMs: number
  raw: string
}

function isUnspacedScript(ch: string): boolean {
  if (!ch) return false
  const code = ch.codePointAt(0) ?? 0
  return (
    (code >= 0x3400 && code <= 0x9fff) || // Han
    (code >= 0x3040 && code <= 0x30ff) || // hiragana / katakana
    (code >= 0x3000 && code <= 0x303f) || // CJK punctuation
    (code >= 0xff00 && code <= 0xffef) || // full-width forms
    (code >= 0x0e00 && code <= 0x0e7f) // Thai
  )
}

/**
 * Glues timed runs into words, keeping runs as the parts of each word and using
 * whitespace in the raw run text to decide where one word ends.
 */
export function wordsFromRuns(runs: TimedRun[], spacingIsExplicit: boolean = false): LyricsWord[] {
  const glue = spacingIsExplicit || runs.some((run) => /\s/.test(run.raw))
  const words: LyricsWord[] = []
  let current = ''
  let start = 0
  let end = 0

  const flush = (): void => {
    if (current.length > 0) {
      words.push({ startMs: start, endMs: Math.max(start, end), text: current })
    }
    current = ''
  }

  for (const run of runs) {
    const content = run.raw.trim()
    if (content.length === 0) {
      flush()
      continue
    }
    const first = run.raw[0] ?? ''
    const last = current[current.length - 1] ?? ''
    const joins = glue && current.length > 0 && !/\s/.test(first) && !isUnspacedScript(last) && !isUnspacedScript(content[0] ?? '')
    if (!joins) flush()
    if (current.length === 0) {
      start = run.startMs
      end = run.startMs
    }
    current += content
    const runEnd = Math.max(run.startMs, run.endMs)
    end = Math.max(end, runEnd)
    if (!glue || /\s/.test(run.raw[run.raw.length - 1] ?? '')) flush()
  }
  flush()
  return words
}

export function isGap(line: LyricsLine): boolean {
  return line.text.trim().length === 0 && (line.words?.length ?? 0) === 0
}

export function lineEndMs(line: LyricsLine): number {
  const lastWord = line.words && line.words.length > 0 ? line.words[line.words.length - 1] : null
  const lead = lastWord ? lastWord.endMs : (line.sungUntilMs ?? line.timeMs)
  return Math.max(lead, line.timeMs)
}

export function hasKnownEnd(line: LyricsLine): boolean {
  return (line.words?.length ?? 0) > 0 || line.sungUntilMs != null
}

export function isWordSynced(line: LyricsLine): boolean {
  return (line.words?.length ?? 0) > 0
}

/** Marks instrumental stretches with blank lines (port of withInstrumentalGaps). */
export function withInstrumentalGaps(lines: LyricsLine[]): LyricsLine[] {
  if (lines.length === 0) return lines
  const out: LyricsLine[] = []
  if (lines[0].timeMs >= MIN_GAP_MS) out.push({ timeMs: 0, text: '' })
  lines.forEach((line, index) => {
    out.push(line)
    const next = lines[index + 1]
    if (!next) return
    if (!hasKnownEnd(line)) return
    const end = lineEndMs(line)
    const silence = next.timeMs - end
    if (silence >= MIN_GAP_MS && end > line.timeMs) out.push({ timeMs: end, text: '' })
  })
  return out
}

/** Returns the index of the line active at `positionMs` (last line with timeMs <= positionMs). */
export function activeLineIndex(lines: LyricsLine[], positionMs: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].timeMs <= positionMs) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

/** How many characters of a line/word have been sung at `positionMs`. */
export function revealedChars(line: LyricsLine, positionMs: number): number {
  const words = line.words
  if (!words || words.length === 0) return positionMs >= line.timeMs ? line.text.length : 0
  if (positionMs < line.timeMs) return 0
  let count = 0
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (positionMs <= word.startMs) break
    if (i > 0) count += 1
    if (positionMs >= word.endMs) {
      count += word.text.length
    } else {
      const span = Math.max(1, word.endMs - word.startMs)
      count += ((positionMs - word.startMs) / span) * word.text.length
      break
    }
  }
  return Math.min(line.text.length, Math.max(0, count))
}

// ── Background vocals (port of BackgroundVocals.kt) ─────────────────────

function bracketStart(text: string): number | null {
  if (!text.endsWith(')')) return null
  let depth = 0
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i]
    if (ch === ')') depth++
    else if (ch === '(') {
      depth--
      if (depth === 0) return i > 0 ? i : null
    }
  }
  return null
}

function indexOfWordStartingAt(words: LyricsWord[], offset: number): number | null {
  let at = 0
  for (let i = 0; i < words.length; i++) {
    if (at === offset) return i
    if (at > offset) return null
    at += words[i].text.length + 1
  }
  return null
}

/**
 * Pulls a trailing bracketed answering vocal out of a line and emits it as a following
 * background line (the Windows model uses `isBackground` instead of a nested line).
 */
export function withBackgroundVocals(lines: LyricsLine[]): LyricsLine[] {
  const out: LyricsLine[] = []
  for (const original of lines) {
    if (isGap(original)) {
      out.push(original)
      continue
    }
    const open = bracketStart(original.text)
    if (open == null) {
      out.push(original)
      continue
    }
    const lead = original.text.slice(0, open).trimEnd()
    const backing = original.text.slice(open).trim()
    if (!lead || !/[\p{L}\p{N}]/u.test(backing)) {
      out.push(original)
      continue
    }
    const words = original.words ?? []
    if (words.length === 0) {
      out.push({ ...original, text: lead })
      out.push({ timeMs: original.timeMs, text: backing, isBackground: true, sungUntilMs: original.sungUntilMs ?? null })
      continue
    }
    const split = indexOfWordStartingAt(words, open)
    if (split == null || split <= 0) {
      out.push(original)
      continue
    }
    const backingWords = words.slice(split)
    out.push({ ...original, text: lead, words: words.slice(0, split) })
    out.push({ timeMs: backingWords[0].startMs, text: backing, words: backingWords, isBackground: true })
  }
  return out
}
