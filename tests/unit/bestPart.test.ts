import { describe, expect, it } from 'vitest'
import {
  BEST_PART,
  chorusMs,
  fallbackMs,
  peakMs,
  pickBestPart,
  parseHeatmap,
  snapToLyricLine,
  type BestPartLyricLine,
  type Heatmap,
  type RawHeatMarker
} from '../../src/shared/bestPart'

function makeMarkers(count: number, seg: number, intensity: (i: number) => number): RawHeatMarker[] {
  return Array.from({ length: count }, (_, i) => ({ startMillis: i * seg, durationMillis: seg, intensity: intensity(i) }))
}

describe('parseHeatmap', () => {
  it('accepts a valid marker list and normalizes the curve', () => {
    const markers = makeMarkers(20, 4000, (i) => (i === 10 ? 2 : 0.2))
    const heat = parseHeatmap(markers)
    expect(heat).not.toBeNull()
    expect(heat?.segmentMs).toBe(4000)
    expect(heat?.intensity.length).toBe(20)
    expect(heat?.intensity[10]).toBe(1) // clamped to 0..1
    expect(heat?.intensity[0]).toBe(0.2)
  })
  it('rejects too few / too many / malformed / non-uniform markers', () => {
    expect(parseHeatmap(makeMarkers(5, 1000, () => 0.5))).toBeNull()
    expect(parseHeatmap(makeMarkers(1001, 100, () => 0.5))).toBeNull()
    expect(parseHeatmap(null)).toBeNull()
    expect(parseHeatmap([{ startMillis: 0, durationMillis: 1000, intensity: Number.NaN }])).toBeNull()
    const shifted = makeMarkers(10, 1000, () => 0.5)
    shifted[5] = { startMillis: 50_000, durationMillis: 1000, intensity: 0.5 }
    expect(parseHeatmap(shifted)).toBeNull() // non-uniform spacing
  })
})

describe('peakMs', () => {
  const seg = 2000
  const duration = 200_000
  // Declining baseline (people drift off) with a clear bump in the chorus
  const intensity = (i: number): number => {
    const base = 1.0 - (i / 100) * 0.6
    const bump = Math.exp(-Math.pow((i - 60) / 5, 2)) * 0.3
    return Math.min(1, base + bump)
  }
  const heat: Heatmap = parseHeatmap(makeMarkers(100, seg, intensity))!

  it('finds the bump above the trend, not the loudest raw point (which is at the start)', () => {
    const peak = peakMs(heat, duration)
    expect(peak).not.toBeNull()
    // The raw maximum is at the very start ("everyone pressing play")
    expect(heat.intensity[0]).toBeGreaterThan(heat.intensity[60])
    // The found peak is near the bump (index 60 = 120 s) but not in the first 5 s
    expect(peak!).toBeGreaterThan(60_000)
    expect(peak!).toBeLessThan(160_000)
  })

  it('returns null for short songs, invalid heat, or flat curves', () => {
    expect(peakMs(heat, 30_000)).toBeNull()
    expect(peakMs({ segmentMs: 0, intensity: heat.intensity }, duration)).toBeNull()
    const flat: Heatmap = { segmentMs: seg, intensity: new Array(100).fill(0.5) }
    expect(peakMs(flat, duration)).toBeNull()
  })
})

describe('chorusMs', () => {
  const line = (timeMs: number, text: string): BestPartLyricLine => ({ timeMs, text })
  const lines: BestPartLyricLine[] = [
    line(0, 'Intro words here'),
    line(10_000, 'Verse one line'),
    line(20_000, 'Verse two line'),
    line(40_000, 'We are the champions'),
    line(45_000, 'We will keep on fighting'),
    line(50_000, 'Verse three line'),
    line(70_000, 'We are the champions'),
    line(75_000, 'We will keep on fighting'),
    line(80_000, 'Verse four line'),
    line(90_000, 'We are the champions'),
    line(95_000, 'We will keep on fighting')
  ]

  it('finds the first repeated chorus block and walks back to its first line', () => {
    expect(chorusMs(lines, 200_000)).toBe(40_000)
  })

  it('returns null when nothing repeats or the song is too short', () => {
    expect(chorusMs(lines.slice(0, 6), 200_000)).toBeNull()
    expect(chorusMs(lines, 30_000)).toBeNull()
    expect(chorusMs([line(1, 'a'), line(2, 'b'), line(3, 'c')], 200_000)).toBeNull()
  })

  it('ignores lines in the first 5 s and the last 30 s', () => {
    const edgeLines: BestPartLyricLine[] = [
      line(2000, 'Repeated hook line'),
      line(2000, 'Repeated hook line'),
      line(10_000, 'Other line'),
      line(20_000, 'Another line'),
      line(30_000, 'Some line here'),
      line(40_000, 'Last words')
    ]
    expect(chorusMs(edgeLines, 200_000)).toBeNull()
  })
})

describe('snapToLyricLine', () => {
  it('snaps to the nearest lyric line within ±4s / +1.5s, minus 250 ms', () => {
    expect(snapToLyricLine(50_000, [0, 10_000, 48_500, 60_000])).toBe(48_250)
    expect(snapToLyricLine(50_000, [0, 49_000, 51_000])).toBe(48_750) // 49_000 is closer
    expect(snapToLyricLine(50_000, [51_000, 52_000])).toBe(50_750) // first after target wins
    expect(snapToLyricLine(50_000, [10_000])).toBe(49_000) // no nearby start → 1 s before
    expect(snapToLyricLine(500, [])).toBe(0) // never negative
  })
})

describe('fallbackMs', () => {
  it('matches the Android table', () => {
    expect(fallbackMs(0)).toBe(BEST_PART.FALLBACK_UNKNOWN_MS)
    expect(fallbackMs(30_000)).toBe(0)
    expect(fallbackMs(100_000)).toBe(30_000)
    expect(fallbackMs(200_000)).toBe(60_000)
    expect(fallbackMs(1_000_000)).toBe(300_000)
  })
})

describe('pickBestPart', () => {
  const lines: BestPartLyricLine[] = [
    { timeMs: 0, text: '[Verse]' },
    { timeMs: 40_000, text: 'Chorus line one' },
    { timeMs: 43_000, text: 'Chorus line two' },
    { timeMs: 90_000, text: 'Chorus line one' },
    { timeMs: 93_000, text: 'Chorus line two' }
  ]

  it('prefers the heatmap peak and snaps it to a lyric line', () => {
    const heat: Heatmap = { segmentMs: 2000, intensity: makeMarkers(100, 2000, (i) => (i === 25 ? 1 : 0.4)).map((m) => m.intensity as number) }
    const heat2 = parseHeatmap(makeMarkers(100, 2000, (i) => (i === 25 ? 1 : 0.4)))!
    const res = pickBestPart(heat2, lines, 200_000)
    expect(res.source).toBe('HEATMAP')
    expect(res.startMs).toBeGreaterThanOrEqual(0)
    expect(heat.segmentMs).toBe(2000)
  })

  it('uses the lyrics chorus when there is no heatmap', () => {
    const res = pickBestPart(null, lines, 200_000)
    expect(res.source).toBe('LYRICS')
    expect(res.startMs).toBeGreaterThan(35_000)
    expect(res.startMs).toBeLessThanOrEqual(40_000)
  })

  it('falls back to a fixed point when nothing is known', () => {
    expect(pickBestPart(null, [], 200_000)).toEqual({ startMs: 60_000, source: 'FALLBACK' })
    expect(pickBestPart(null, [], 0)).toEqual({ startMs: 45_000, source: 'FALLBACK' })
  })
})
