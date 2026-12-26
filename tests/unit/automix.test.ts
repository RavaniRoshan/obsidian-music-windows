import { describe, expect, it } from 'vitest'
import {
  AUTOMIX,
  ANALYSIS_STATUS_READY,
  calculateIncomingGain,
  calculateOutgoingGain,
  headroomFor,
  isUsableAnalysis,
  javaStringHashCode,
  mixFall,
  mixRise,
  planAutomixTransition,
  synthesizeTrackAnalysis,
  type TrackAnalysis
} from '../../src/shared/automix'

function analysis(overrides: Partial<TrackAnalysis>): TrackAnalysis {
  return {
    status: ANALYSIS_STATUS_READY,
    trackId: 't',
    duration: 200,
    bpm: 120,
    beatInterval: 0.5,
    beatConfidence: 0.45,
    downbeats: [],
    phraseBoundaries: [],
    firstBeat: 0.5,
    key: 'C',
    audibleStartTime: 0.45,
    pickupTime: 0.45,
    introEndTime: 12,
    contentEndTime: 198.5,
    outroStartTime: 186.5,
    mixInTime: 0.45,
    mixOutTime: 190,
    mixInCandidates: [],
    mixOutCandidates: [],
    energyCurve: [],
    lowEnergyCurve: [],
    vocalProbability: 0.7,
    ...overrides
  }
}

describe('synthesizeTrackAnalysis (port of TrackAnalyzer.synthesizeAnalysis)', () => {
  it('computes the Java string hash code', () => {
    expect(javaStringHashCode('abc')).toBe(96354)
    expect(javaStringHashCode('')).toBe(0)
    // Signed 32-bit overflow like Java
    expect(javaStringHashCode('a very long string to overflow int')).toBe(
      javaStringHashCode('a very long string to overflow int') | 0
    )
  })

  it('derives a deterministic analysis from the track id and duration', () => {
    const a = synthesizeTrackAnalysis('JCf7lKL1UQ4', 191_000)
    const b = synthesizeTrackAnalysis('JCf7lKL1UQ4', 191_000)
    expect(a).toEqual(b)
    expect(a.status).toBe('ready')
    expect(a.trackId).toBe('JCf7lKL1UQ4')
    expect(a.duration).toBe(191)
    const hash = Math.abs(javaStringHashCode('JCf7lKL1UQ4'))
    expect(a.bpm).toBe(85 + (hash % 61))
    expect(a.bpm).toBeGreaterThanOrEqual(85)
    expect(a.bpm).toBeLessThanOrEqual(145)
    expect(a.beatConfidence).toBe(0.45)
    expect(a.beatInterval).toBeCloseTo(60 / a.bpm, 10)
    expect(a.downbeats[0]).toBe(0.5)
    expect(a.downbeats[1]).toBeCloseTo(0.5 + 4 * a.beatInterval, 10)
    expect(a.phraseBoundaries.length).toBeGreaterThan(0)
    expect(a.phraseBoundaries[0]).toBe(0.5)
    expect(a.phraseBoundaries[1]).toBeCloseTo(a.downbeats[8], 10)
    expect(a.mixInTime).toBe(0.45)
    expect(a.contentEndTime).toBe(189.5)
    expect(a.energyCurve.length).toBe(Math.floor(191 / 0.5) + 1)
    expect(a.lowEnergyCurve.length).toBe(a.energyCurve.length)
    expect(a.energyCurve[0].time).toBe(0)
    expect(a.energyCurve[0].energy).toBeCloseTo(0.1 * 1.0 * 0.4, 6)
    expect(a.mixOutTime).toBe(a.downbeats[a.downbeats.length - 4])
    expect(a.key).toMatch(/^[A-G][♯♭]?( m)?$/)
    expect(isUsableAnalysis(a)).toBe(true)
    expect(isUsableAnalysis(null)).toBe(false)
    expect(isUsableAnalysis({ ...a, status: 'failed' })).toBe(false)
    expect(isUsableAnalysis({ ...a, bpm: 0 })).toBe(false)
  })

  it('differs between track ids', () => {
    const a = synthesizeTrackAnalysis('track-one', 180_000)
    const b = synthesizeTrackAnalysis('track-two', 180_000)
    expect(a.bpm).not.toBe(b.bpm)
  })
})

describe('gain curves (port of AutomixPlanner companion)', () => {
  it('equal-power curves sum to constant power', () => {
    expect(calculateOutgoingGain(0)).toBe(1)
    expect(calculateIncomingGain(0)).toBe(0)
    expect(calculateOutgoingGain(1)).toBe(0)
    expect(calculateIncomingGain(1)).toBe(1)
    expect(calculateOutgoingGain(0.5)).toBeCloseTo(Math.SQRT1_2, 6)
    expect(calculateIncomingGain(0.5)).toBeCloseTo(Math.SQRT1_2, 6)
    for (const p of [0.1, 0.25, 0.4, 0.6, 0.9]) {
      const out = calculateOutgoingGain(p)
      const inc = calculateIncomingGain(p)
      expect(out * out + inc * inc).toBeCloseTo(1, 6)
    }
    // clamps outside 0..1
    expect(calculateOutgoingGain(-1)).toBe(1)
    expect(calculateIncomingGain(2)).toBe(1)
  })

  it('computes headroom trim only when the faders sum above 1', () => {
    expect(headroomFor(0.3, 0.4)).toBe(1)
    expect(headroomFor(0.5, 0.5)).toBe(1)
    expect(headroomFor(1, 1)).toBeCloseTo(1 / Math.SQRT2, 6)
    expect(headroomFor(0.8, 0.8)).toBeCloseTo(1 / Math.sqrt(1.6), 6)
  })

  it('mixRise/mixFall behave sanely for each style', () => {
    expect(mixRise(0)).toBe(0)
    expect(mixRise(1)).toBeCloseTo(1, 6)
    expect(mixFall(0)).toBe(1)
    expect(mixFall(1)).toBeCloseTo(0, 6)
    expect(mixRise(0.5, 'EQUAL_POWER', false, 0.7, 0, false)).toBeCloseTo(calculateIncomingGain(0.5), 6)
    expect(mixFall(0.5, 'EQUAL_POWER', false, 0.7, 0, false)).toBeCloseTo(calculateOutgoingGain(0.5), 6)
    // DJ_FILTER holds the outgoing track to 0.5 then falls
    expect(mixFall(0.4, 'DJ_FILTER')).toBe(1)
    expect(mixFall(1, 'DJ_FILTER')).toBeCloseTo(0, 6)
    // DJ_BLEND with bass swap
    expect(mixRise(0.5, 'DJ_BLEND', true)).toBeGreaterThan(0)
    expect(mixFall(0.5, 'DJ_BLEND', true)).toBe(1)
    expect(mixFall(0.9, 'DJ_BLEND', true)).toBeLessThan(1)
  })
})

describe('planAutomixTransition', () => {
  it('blocks when duration is unknown', () => {
    const plan = planAutomixTransition({ durationMs: 0, positionMs: 0 })
    expect(plan.blocked).toBe(true)
    expect(plan.reason).toBe('no-duration')
  })

  it('manual mode uses the fallback transition time', () => {
    const plan = planAutomixTransition({ durationMs: 200_000, positionMs: 196_500, analysisEnabled: false, customTransitionSec: 3 })
    expect(plan.blocked).toBe(false)
    expect(plan.reason).toBe('manual-crossfade')
    expect(plan.fadeDurationMs).toBe(3000)
    expect(plan.transitionStartMs).toBe(197_000)
    expect(plan.transitionEndMs).toBe(200_000)
    expect(plan.transitionStyle).toBe('EQUAL_POWER')
    expect(plan.incomingCueTimeMs).toBe(0)
    expect(plan.shouldStart).toBe(false)
    expect(plan.tier).toBe('MANUAL')
    const starting = planAutomixTransition({ durationMs: 200_000, positionMs: 198_000, analysisEnabled: false, customTransitionSec: 3 })
    expect(starting.shouldStart).toBe(true)
    // manual fade is capped to half of very short tracks
    const tiny = planAutomixTransition({ durationMs: 4000, positionMs: 0, analysisEnabled: false, customTransitionSec: 10 })
    expect(tiny.fadeDurationMs).toBe(2000)
  })

  it('short tracks get an adaptive blend', () => {
    const plan = planAutomixTransition({ durationMs: 20_000, positionMs: 18_000, analysisEnabled: true })
    expect(plan.reason).toBe('short-track-adaptive-blend')
    expect(plan.fadeDurationMs).toBe(3000)
    expect(plan.transitionStartMs).toBe(17_000)
    expect(plan.transitionStyle).toBe('DJ_FILTER')
    expect(plan.bassSwap).toBe(true)
    expect(plan.filterSweep).toBe(0.8)
    expect(plan.shouldStart).toBe(true)
    expect(plan.tier).toBe('DJ_ASSISTED')
  })

  it('synthesized analyses land on DJ_ASSISTED (confidence 0.45 < beatmatch 0.55) with no tempo warp', () => {
    const plan = planAutomixTransition({
      durationMs: 200_000,
      positionMs: 193_000,
      currentTrackId: 'aaaaaaaaaaa',
      nextTrackId: 'bbbbbbbbbbb',
      analysisEnabled: true
    })
    expect(plan.reason).toBe('automix-dj-assisted')
    expect(plan.fadeDurationMs).toBe(AUTOMIX.DEFAULT_FADE_SECONDS * 1000)
    expect(plan.transitionStartMs).toBe(192_000)
    expect(plan.transitionStyle).toBe('DJ_BLEND')
    expect(plan.bassSwap).toBe(true)
    expect(plan.bassSwapFraction).toBe(0.5)
    expect(plan.incomingPlaybackRate).toBe(1)
    expect(plan.incomingCueTimeMs).toBe(450)
    expect(plan.shouldStart).toBe(true)
    expect(plan.isRealMix).toBe(true)
    expect(plan.tier).toBe('DJ_ASSISTED')
  })

  it('beatmatches when both grids are trusted and tempi are close', () => {
    const plan = planAutomixTransition({
      durationMs: 200_000,
      positionMs: 193_000,
      currentAnalysis: analysis({ bpm: 120, beatConfidence: 0.9 }),
      nextAnalysis: analysis({ bpm: 125, beatConfidence: 0.9 }),
      analysisEnabled: true
    })
    expect(plan.tier).toBe('BEATMATCHED')
    expect(plan.transitionStyle).toBe('DJ_BLEND')
    expect(plan.incomingPlaybackRate).toBeCloseTo(0.96, 6)
    expect(plan.outgoingPlaybackRate).toBe(1)
  })

  it('falls back to a filter transition when tempi are too far apart', () => {
    const plan = planAutomixTransition({
      durationMs: 200_000,
      positionMs: 193_000,
      currentAnalysis: analysis({ bpm: 90, beatConfidence: 0.9 }),
      nextAnalysis: analysis({ bpm: 140, beatConfidence: 0.9 }),
      analysisEnabled: true
    })
    expect(plan.tier).toBe('DJ_ASSISTED')
    expect(plan.transitionStyle).toBe('DJ_FILTER')
    expect(plan.incomingPlaybackRate).toBe(1)
    expect(plan.filterSweep).toBe(0.6 * 0 + 1.0)
  })

  it('uses a plain equal-power crossfade when no beat evidence exists', () => {
    const plan = planAutomixTransition({
      durationMs: 200_000,
      positionMs: 193_000,
      currentAnalysis: analysis({ bpm: 0, beatConfidence: 0 }),
      nextAnalysis: analysis({ bpm: 0, beatConfidence: 0 }),
      analysisEnabled: true
    })
    expect(plan.reason).toBe('automix-plain-crossfade')
    expect(plan.transitionStyle).toBe('EQUAL_POWER')
    expect(plan.bassSwap).toBe(false)
    expect(plan.tier).toBe('PLAIN_CROSSFADE')
  })

  it('does not start before the transition window', () => {
    const plan = planAutomixTransition({
      durationMs: 200_000,
      positionMs: 100_000,
      currentTrackId: 'aaaaaaaaaaa',
      nextTrackId: 'bbbbbbbbbbb',
      analysisEnabled: true
    })
    expect(plan.shouldStart).toBe(false)
  })
})
