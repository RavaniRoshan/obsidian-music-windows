/**
 * Port of Android features/discovery/BestPart.kt.
 * Finds where a song's best part starts from YouTube's "Most replayed" heatmap, else the first
 * chorus in the synced lyrics, else a fixed point a way into the song. Never listens to audio.
 */

export const BEST_PART = {
  SKIP_HEAD_MS: 5000,
  SKIP_TAIL_MS: 30000,
  MIN_SONG_MS: 60000,
  MIN_MARKERS: 10,
  MIN_RISE: 0.08,
  MIN_LIFT: 0.03,
  SMOOTH_HALF_MS: 4500,
  TREND_HALF_MS: 45000,
  TREND_FLOOR: 0.05,
  FALLBACK_SHARE: 0.3,
  FALLBACK_MIN_MS: 20000,
  FALLBACK_UNKNOWN_MS: 45000
} as const

export type BestPartSource = 'HEATMAP' | 'LYRICS' | 'FALLBACK'

export interface BestPartLyricLine {
  timeMs: number
  text: string
  isGap?: boolean
}

/** YouTube's "Most replayed" curve: how much each `segmentMs` stretch is replayed, 0..1. */
export interface Heatmap {
  segmentMs: number
  intensity: number[]
}

export interface BestPartStart {
  startMs: number
  source: BestPartSource
}

export interface RawHeatMarker {
  startMillis?: number
  durationMillis?: number
  intensity?: number
}

/** Port of BestPart.curve / parseHeatmap marker validation. */
export function parseHeatmap(markers: RawHeatMarker[] | null | undefined): Heatmap | null {
  if (!Array.isArray(markers)) return null
  if (markers.length < BEST_PART.MIN_MARKERS || markers.length > 1000) return null
  const points: { start: number; length: number; heat: number }[] = []
  for (const marker of markers) {
    const start = Number(marker?.startMillis)
    const length = Number(marker?.durationMillis)
    const heat = Number(marker?.intensity)
    if (!Number.isFinite(start) || !Number.isFinite(length) || !Number.isFinite(heat)) return null
    if (start < 0 || length < 1 || length > 86_400_000) return null
    points.push({ start, length, heat: Math.min(1, Math.max(0, heat)) })
  }
  points.sort((a, b) => a.start - b.start)
  const sortedLengths = points.map((p) => p.length).sort((a, b) => a - b)
  const segment = sortedLengths[Math.floor(points.length / 2)]
  // Never shift a peak to a different verse by compressing missing markers.
  for (let i = 0; i < points.length; i++) {
    if (Math.abs(points[i].start - i * segment) > Math.max(250, segment / 2)) return null
  }
  return { segmentMs: segment, intensity: points.map((p) => p.heat) }
}

/** Port of BestPart.peakMs: the biggest rise above the falling trend. */
export function peakMs(heat: Heatmap, durationMs: number = 0): number | null {
  const duration = durationMs > 0 ? durationMs : heat.segmentMs * heat.intensity.length
  const n = heat.intensity.length
  if (duration < BEST_PART.MIN_SONG_MS || n < BEST_PART.MIN_MARKERS || n > 1000 || heat.segmentMs <= 0) return null
  const seg = heat.segmentMs

  const half = Math.max(1, Math.round(BEST_PART.SMOOTH_HALF_MS / seg))
  const smooth = new Array<number>(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    let count = 0
    const from = Math.max(0, i - half)
    const to = Math.min(n - 1, i + half)
    for (let j = from; j <= to; j++) {
      sum += heat.intensity[j]
      count++
    }
    smooth[i] = sum / count
  }
  const wide = Math.max(3, Math.round(BEST_PART.TREND_HALF_MS / seg))
  const trend = new Array<number>(n)
  for (let i = 0; i < n; i++) {
    const from = Math.max(1, i - wide)
    const to = Math.min(n - 1, i + wide)
    const window: number[] = []
    for (let j = from; j <= to; j++) window.push(smooth[j])
    window.sort((a, b) => a - b)
    trend[i] = window[Math.floor(window.length / 2)]
  }
  const rise = (i: number): number => smooth[i] / Math.max(trend[i], BEST_PART.TREND_FLOOR) - 1

  const head = Math.max(BEST_PART.SKIP_HEAD_MS, 2 * seg)
  const candidates: number[] = []
  for (let i = 0; i < n; i++) {
    const t = i * seg
    if (t >= head && t <= duration - BEST_PART.SKIP_TAIL_MS) candidates.push(i)
  }
  if (candidates.length === 0) return null
  let peak = candidates[0]
  for (const i of candidates) {
    if (rise(i) > rise(peak)) peak = i
  }
  if (rise(peak) < BEST_PART.MIN_RISE || smooth[peak] - trend[peak] < BEST_PART.MIN_LIFT) return null

  const floor = rise(peak) * 0.5
  let start = peak
  const candidateSet = new Set(candidates)
  while (candidateSet.has(start - 1) && rise(start - 1) >= floor) start--
  let jump = start
  for (let i = start; i <= peak; i++) {
    if (heat.intensity[i] / Math.max(trend[i], BEST_PART.TREND_FLOOR) - 1 >= floor) {
      jump = i
      break
    }
  }
  return jump * seg
}

export function normalizeBestPartText(text: string): string {
  return (text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

/** Port of BestPart.chorusMs: first line of the most repeated lyric block. */
export function chorusMs(lines: BestPartLyricLine[], durationMs: number): number | null {
  if (durationMs > 0 && durationMs < BEST_PART.MIN_SONG_MS) return null
  const timed = (lines ?? []).filter((l) => l.timeMs >= 0 && !l.isGap && l.text.trim().length > 0)
  if (timed.length < 4) return null
  const keys = timed.map((l) => normalizeBestPartText(l.text))
  const counts = new Map<string, number>()
  for (const k of keys) {
    if (k.length < 4) continue
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let most = 0
  for (const c of counts.values()) if (c > most) most = c
  if (most < 2) return null
  const limit = durationMs > 0 ? durationMs - BEST_PART.SKIP_TAIL_MS : Number.MAX_SAFE_INTEGER
  let first = -1
  for (let i = 0; i < keys.length; i++) {
    if (counts.get(keys[i]) === most && timed[i].timeMs >= BEST_PART.SKIP_HEAD_MS && timed[i].timeMs <= limit) {
      first = i
      break
    }
  }
  if (first < 0) return null
  let start = first
  while (start - 1 >= 0) {
    const count = counts.get(keys[start - 1]) ?? 0
    if (count < 2 || count < most - 1) break
    if (timed[start - 1].timeMs < BEST_PART.SKIP_HEAD_MS || first - start >= 4) break
    start--
  }
  return timed[start].timeMs
}

/** Port of BestPart.snap: pulls a target back to a lyric line start, else a second before it. */
export function snapToLyricLine(targetMs: number, lineStarts: number[]): number {
  const candidates = lineStarts.filter((t) => t >= targetMs - 4000 && t <= targetMs + 1500)
  if (candidates.length > 0) {
    let best = candidates[0]
    let bestCost = Math.abs(best - targetMs) + (best > targetMs ? 1500 : 0)
    for (const c of candidates) {
      const cost = Math.abs(c - targetMs) + (c > targetMs ? 1500 : 0)
      if (cost < bestCost) {
        best = c
        bestCost = cost
      }
    }
    return Math.max(0, best - 250)
  }
  return Math.max(0, targetMs - 1000)
}

/** Port of BestPart.fallbackMs. */
export function fallbackMs(durationMs: number): number {
  if (durationMs <= 0) return BEST_PART.FALLBACK_UNKNOWN_MS
  if (durationMs < BEST_PART.MIN_SONG_MS) return 0
  return Math.min(
    Math.max(BEST_PART.FALLBACK_MIN_MS, Math.floor(durationMs * BEST_PART.FALLBACK_SHARE)),
    durationMs - BEST_PART.SKIP_TAIL_MS
  )
}

/** Port of BestPart.pick: heatmap peak → lyrics chorus → fallback, snapped to a lyric line. */
export function pickBestPart(heat: Heatmap | null, lines: BestPartLyricLine[], durationMs: number): BestPartStart {
  const lineStarts = (lines ?? []).filter((l) => l.timeMs >= 0 && !l.isGap).map((l) => l.timeMs)
  if (heat) {
    const peak = peakMs(heat, durationMs)
    if (peak != null) return { startMs: snapToLyricLine(peak, lineStarts), source: 'HEATMAP' }
  }
  const chorus = chorusMs(lines, durationMs)
  if (chorus != null) return { startMs: snapToLyricLine(chorus, lineStarts), source: 'LYRICS' }
  return { startMs: fallbackMs(durationMs), source: 'FALLBACK' }
}
