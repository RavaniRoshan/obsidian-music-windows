/**
 * AutoMix: a port of Android's TrackAnalyzer (heuristic analysis), AutomixPlanner constants and
 * gain curves (Core/playback/AutomixPlanner.kt, TrackAnalysis.kt, TransitionPolicy.kt).
 *
 * Pure (no DOM) so it can be unit-tested and shared with the renderer.
 */

export const AUTOMIX = {
  MIN_SMART_DURATION_MS: 45_000,
  MIN_FADE_MS: 4_000,
  MAX_FADE_MS: 12_000,
  MAX_MANUAL_FADE_MS: 30_000,
  INCOMING_CUE_MS: 450,
  MIN_BEATMATCH_CONFIDENCE: 0.55,
  MIN_DJ_CONFIDENCE: 0.2,
  MIN_BPM: 40,
  MAX_BPM: 220,
  MAX_STRETCH_DEVIATION: 0.04,
  MAX_SPEED_UP: 0.1,
  DEFAULT_FADE_SECONDS: 8,
  FILTER_RISE_SHAPE: 0.8,
  FILTER_FALL_SHAPE: 1.6,
  VOCAL_SAFE_RISE_SHAPE: 1.65,
  VOCAL_SAFE_FALL_SHAPE: 0.65
} as const

export interface EnergySample {
  time: number
  energy: number
}

export interface MixCandidate {
  time: number
  score: number
  type: string
}

/** Subset of Android TrackAnalysis used by the planner. */
export interface TrackAnalysis {
  status: string
  trackId: string
  duration: number
  bpm: number
  beatInterval: number
  beatConfidence: number
  downbeats: number[]
  phraseBoundaries: number[]
  firstBeat: number
  key: string
  audibleStartTime: number | null
  pickupTime: number | null
  introEndTime: number
  contentEndTime: number
  outroStartTime: number
  mixInTime: number
  mixOutTime: number
  mixInCandidates: MixCandidate[]
  mixOutCandidates: MixCandidate[]
  energyCurve: EnergySample[]
  lowEnergyCurve: EnergySample[]
  vocalProbability: number
}

export const ANALYSIS_STATUS_READY = 'ready'

/** Java/Kotlin String.hashCode() (signed 32-bit). */
export function javaStringHashCode(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) {
    h = (Math.imul(31, h) + text.charCodeAt(i)) | 0
  }
  return h
}

/**
 * Port of TrackAnalyzer.synthesizeAnalysis: derives a plausible analysis from the track id
 * hash and duration. The 0.45 beat confidence is deliberately below MIN_BEATMATCH_CONFIDENCE so
 * no fake tempo-warping happens.
 */
export function synthesizeTrackAnalysis(trackId: string, durationMs: number): TrackAnalysis {
  const durationSec = Math.max(0, durationMs / 1000)
  const hash = Math.abs(javaStringHashCode(trackId))
  const bpm = 85 + (hash % 61)
  const beatInterval = 60 / bpm
  const downbeats: number[] = []
  for (let t = 0.5; t < durationSec - 1.0; t += 4 * beatInterval) downbeats.push(t)
  const phraseBoundaries = downbeats.filter((_, idx) => idx % 8 === 0)

  const pickup = 0.45
  const contentEnd = Math.max(0, durationSec - 1.5)
  const mixIn = pickup
  const mixOut = downbeats.length > 8 ? downbeats[downbeats.length - 4] : contentEnd

  const keys = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
  const key = keys[Math.floor(hash / 61) % keys.length] + (hash % 2 === 0 ? ' m' : '')

  const energyCurve: EnergySample[] = []
  const lowEnergyCurve: EnergySample[] = []
  const step = 0.5
  for (let t = 0; t <= durationSec; t += step) {
    const introFade = Math.min(1, Math.max(0.1, t / 12))
    const outroFade = Math.min(1, Math.max(0.1, (durationSec - t) / 12))
    const sinTerm = Math.sin((2 * Math.PI * t) / 16)
    const cosTerm = Math.cos((2 * Math.PI * t) / 8)
    const baseEnergy = introFade * outroFade * (0.4 + 0.6 * (sinTerm * sinTerm))
    const lowEnergy = baseEnergy * (0.5 + 0.5 * (cosTerm * cosTerm))
    energyCurve.push({ time: t, energy: baseEnergy })
    lowEnergyCurve.push({ time: t, energy: lowEnergy })
  }

  return {
    status: ANALYSIS_STATUS_READY,
    trackId,
    duration: durationSec,
    bpm,
    beatInterval,
    beatConfidence: 0.45,
    downbeats,
    phraseBoundaries,
    firstBeat: 0.5,
    key,
    audibleStartTime: pickup,
    pickupTime: pickup,
    introEndTime: 12,
    contentEndTime: contentEnd,
    outroStartTime: Math.max(0, contentEnd - 12),
    mixInTime: mixIn,
    mixOutTime: mixOut,
    mixInCandidates: [{ time: pickup, score: 0.85, type: 'pickup' }],
    mixOutCandidates: [
      { time: mixOut, score: 0.9, type: 'outro_start' },
      { time: contentEnd, score: 0.75, type: 'content_end' }
    ],
    energyCurve,
    lowEnergyCurve,
    vocalProbability: 0.7
  }
}

export function isUsableAnalysis(analysis: TrackAnalysis | null | undefined): boolean {
  if (!analysis) return false
  return (analysis.status === '' || analysis.status === ANALYSIS_STATUS_READY) && analysis.bpm > 0
}

// ── Gain curves (AutomixPlanner companion) ────────────────────────────────

export function calculateOutgoingGain(progress: number): number {
  const p = Math.min(1, Math.max(0, progress))
  if (p <= 0) return 1
  if (p >= 1) return 0
  return Math.min(1, Math.max(0, Math.cos((p * Math.PI) / 2)))
}

export function calculateIncomingGain(progress: number): number {
  const p = Math.min(1, Math.max(0, progress))
  if (p <= 0) return 0
  if (p >= 1) return 1
  return Math.min(1, Math.max(0, Math.sin((p * Math.PI) / 2)))
}

/** Headroom trim: prevents digital clipping when both faders sum above 1.0. */
export function headroomFor(incomingGain: number, outgoingGain: number): number {
  const sum = incomingGain + outgoingGain
  return sum <= 1 ? 1 : 1 / Math.sqrt(sum)
}

export type TransitionStyle = 'EQUAL_POWER' | 'DJ_BLEND' | 'DJ_FILTER'

function held(plain: number, dj: number, holdFaders: number): number {
  const h = Math.min(1, Math.max(0, holdFaders))
  return plain + (dj - plain) * h
}

/** Port of AutomixPlanner.mixRise. */
export function mixRise(progress: number, style: TransitionStyle = 'EQUAL_POWER', bassSwap: boolean = false, swapAt: number = 0.7, vocalOverlap: number = 0, advanced: boolean = true): number {
  const p = Math.min(1, Math.max(0, progress))
  if (!advanced) return calculateIncomingGain(p)
  let styled: number
  if (style === 'DJ_BLEND') {
    styled = bassSwap && swapAt > 0.001 ? held(calculateIncomingGain(p), calculateIncomingGain(Math.min(1, p / swapAt)), 1 - vocalOverlap) : calculateIncomingGain(p)
  } else if (style === 'DJ_FILTER') {
    styled = calculateIncomingGain(Math.pow(p, AUTOMIX.FILTER_RISE_SHAPE))
  } else {
    styled = calculateIncomingGain(p)
  }
  const vocalSafe = calculateIncomingGain(Math.pow(p, AUTOMIX.VOCAL_SAFE_RISE_SHAPE))
  const clash = Math.min(1, Math.max(0, vocalOverlap))
  return styled + (vocalSafe - styled) * clash
}

/** Port of AutomixPlanner.mixFall. */
export function mixFall(progress: number, style: TransitionStyle = 'EQUAL_POWER', bassSwap: boolean = false, swapAt: number = 0.7, vocalOverlap: number = 0, advanced: boolean = true): number {
  const p = Math.min(1, Math.max(0, progress))
  if (!advanced) return calculateOutgoingGain(p)
  let styled: number
  if (style === 'DJ_BLEND') {
    if (!bassSwap) {
      styled = calculateOutgoingGain(p)
    } else {
      const dj = p <= swapAt ? 1 : calculateOutgoingGain(Math.min(1, (p - swapAt) / Math.max(0.001, 1 - swapAt)))
      styled = held(calculateOutgoingGain(p), dj, 1 - vocalOverlap)
    }
  } else if (style === 'DJ_FILTER') {
    styled = p <= 0.5 ? 1 : calculateOutgoingGain(Math.min(1, (p - 0.5) / 0.5))
  } else {
    styled = calculateOutgoingGain(p)
  }
  const vocalSafe = calculateOutgoingGain(Math.pow(p, AUTOMIX.VOCAL_SAFE_FALL_SHAPE))
  const clash = Math.min(1, Math.max(0, vocalOverlap))
  return styled + (vocalSafe - styled) * clash
}

// ── Planner ────────────────────────────────────────────────────────────────

export interface AutomixPlanInput {
  durationMs: number
  positionMs: number
  currentTrackId?: string | null
  nextTrackId?: string | null
  /** False = manual transition using customTransitionSec (the "Dynamic analysis" toggle). */
  analysisEnabled?: boolean
  /** The "Fallback Transition Time" / manual transition length in seconds. */
  customTransitionSec?: number
  currentAnalysis?: TrackAnalysis | null
  nextAnalysis?: TrackAnalysis | null
  albumSequential?: boolean
  advanced?: boolean
}

export interface AutomixPlan {
  blocked: boolean
  shouldStart: boolean
  reason: string
  fadeDurationMs: number
  transitionStartMs: number
  transitionEndMs: number
  incomingCueTimeMs: number
  transitionStyle: TransitionStyle
  bassSwap: boolean
  bassSwapFraction: number
  filterSweep: number
  incomingPlaybackRate: number
  outgoingPlaybackRate: number
  beatSeconds: number
  isRealMix: boolean
  tier: 'BEATMATCHED' | 'DJ_ASSISTED' | 'PLAIN_CROSSFADE' | 'MANUAL'
}

/**
 * Port of AutomixPlanner.planTransition: picks the transition window, length, style and tempo
 * adjustment for the outgoing track and the prepared next track.
 */
export function planAutomixTransition(input: AutomixPlanInput): AutomixPlan {
  const durationMs = Math.max(0, input.durationMs || 0)
  const positionMs = Math.max(0, input.positionMs || 0)
  const base: AutomixPlan = {
    blocked: false,
    shouldStart: false,
    reason: 'automix',
    fadeDurationMs: AUTOMIX.DEFAULT_FADE_SECONDS * 1000,
    transitionStartMs: 0,
    transitionEndMs: durationMs,
    incomingCueTimeMs: AUTOMIX.INCOMING_CUE_MS,
    transitionStyle: 'EQUAL_POWER',
    bassSwap: false,
    bassSwapFraction: 0.5,
    filterSweep: 0,
    incomingPlaybackRate: 1,
    outgoingPlaybackRate: 1,
    beatSeconds: 0.5,
    isRealMix: false,
    tier: 'PLAIN_CROSSFADE'
  }
  if (durationMs <= 0) {
    return { ...base, blocked: true, reason: 'no-duration' }
  }

  const analysisEnabled = input.analysisEnabled !== false

  // 1) Manual crossfade (Dynamic analysis disabled)
  if (!analysisEnabled) {
    const customSec = input.customTransitionSec ?? AUTOMIX.DEFAULT_FADE_SECONDS
    const capped = Math.min(AUTOMIX.MAX_MANUAL_FADE_MS, Math.max(1000, customSec * 1000))
    const fadeMs = Math.max(1, Math.min(capped, Math.max(1, durationMs / 2)))
    const start = durationMs - fadeMs
    return {
      ...base,
      shouldStart: positionMs >= start && positionMs < durationMs,
      reason: 'manual-crossfade',
      fadeDurationMs: fadeMs,
      transitionStartMs: start,
      transitionEndMs: durationMs,
      incomingCueTimeMs: 0,
      transitionStyle: 'EQUAL_POWER',
      tier: 'MANUAL'
    }
  }

  // 2) Short tracks (<45 s): adaptive blend instead of hard blocking
  if (durationMs < AUTOMIX.MIN_SMART_DURATION_MS) {
    const shortFade = Math.min(3000, Math.max(1000, Math.floor(durationMs / 4)))
    const transitionStart = Math.max(0, durationMs - shortFade)
    return {
      ...base,
      shouldStart: positionMs >= transitionStart && positionMs < durationMs,
      reason: 'short-track-adaptive-blend',
      fadeDurationMs: shortFade,
      transitionStartMs: transitionStart,
      transitionEndMs: durationMs,
      incomingCueTimeMs: 0,
      transitionStyle: 'DJ_FILTER',
      bassSwap: true,
      bassSwapFraction: 0.5,
      filterSweep: 0.8,
      beatSeconds: 0.5,
      isRealMix: true,
      tier: 'DJ_ASSISTED'
    }
  }

  // 3) Analyses: use provided ones or synthesize like TrackAnalyzer.analysisFor
  const cur: TrackAnalysis = input.currentAnalysis ?? synthesizeTrackAnalysis(input.currentTrackId ?? '', durationMs)
  const nxt: TrackAnalysis =
    input.nextAnalysis ??
    (input.nextTrackId ? synthesizeTrackAnalysis(input.nextTrackId, AUTOMIX.DEFAULT_FADE_SECONDS * 1000) : synthesizeTrackAnalysis('', 0))

  const hasRichAnalysis =
    (cur.status === ANALYSIS_STATUS_READY || cur.downbeats.length > 0 || isUsableAnalysis(cur)) &&
    (nxt.status === ANALYSIS_STATUS_READY || nxt.downbeats.length > 0 || isUsableAnalysis(nxt)) &&
    (cur.duration > 0 || cur.bpm > 0) &&
    (nxt.duration > 0 || nxt.bpm > 0)

  if (!hasRichAnalysis) {
    // Heuristic fallback (same durations as AutomixPlanner): >4m: 9s, >2m: 8s, else 6.5s
    const rawFade = durationMs > 240_000 ? 9000 : durationMs > 120_000 ? 8000 : 6500
    const fadeMs = Math.min(AUTOMIX.MAX_FADE_MS, Math.max(AUTOMIX.MIN_FADE_MS, rawFade))
    const transitionStart = Math.max(0, durationMs - fadeMs)
    return {
      ...base,
      shouldStart: positionMs >= transitionStart && positionMs < durationMs,
      reason: 'automix-planned',
      fadeDurationMs: fadeMs,
      transitionStartMs: transitionStart,
      transitionEndMs: durationMs,
      incomingCueTimeMs: AUTOMIX.INCOMING_CUE_MS,
      transitionStyle: 'DJ_FILTER',
      bassSwap: true,
      bassSwapFraction: 0.5,
      filterSweep: 1.0,
      beatSeconds: 0.5,
      isRealMix: true,
      tier: 'DJ_ASSISTED'
    }
  }

  // Policy ladder: BEATMATCHED requires trusting both beat grids; DJ_ASSISTED needs one.
  const curBpm = cur.bpm
  const nxtBpm = nxt.bpm
  const bothBeatMatched =
    cur.beatConfidence >= AUTOMIX.MIN_BEATMATCH_CONFIDENCE &&
    nxt.beatConfidence >= AUTOMIX.MIN_BEATMATCH_CONFIDENCE &&
    curBpm >= AUTOMIX.MIN_BPM && curBpm <= AUTOMIX.MAX_BPM &&
    nxtBpm >= AUTOMIX.MIN_BPM && nxtBpm <= AUTOMIX.MAX_BPM
  const djAssisted = bothBeatMatched || cur.beatConfidence >= AUTOMIX.MIN_DJ_CONFIDENCE || nxt.beatConfidence >= AUTOMIX.MIN_DJ_CONFIDENCE

  let tier: AutomixPlan['tier']
  let style: TransitionStyle
  let incomingPlaybackRate = 1
  let bassSwap = false

  if (bothBeatMatched) {
    const stretchRatio = curBpm / nxtBpm // rate applied to incoming to match outgoing tempo
    const speedUp = nxtBpm / curBpm - 1
    if (Math.abs(stretchRatio - 1) <= AUTOMIX.MAX_STRETCH_DEVIATION + 1e-9 && speedUp <= AUTOMIX.MAX_SPEED_UP + 1e-9) {
      tier = 'BEATMATCHED'
      style = 'DJ_BLEND'
      incomingPlaybackRate = stretchRatio
      bassSwap = true
    } else {
      // Tempo too far apart: DJ-style filter transition without stretching
      tier = 'DJ_ASSISTED'
      style = 'DJ_FILTER'
      bassSwap = true
    }
  } else if (djAssisted) {
    tier = 'DJ_ASSISTED'
    style = 'DJ_BLEND'
    bassSwap = true
  } else {
    tier = 'PLAIN_CROSSFADE'
    style = 'EQUAL_POWER'
    bassSwap = false
  }

  const rawFade = AUTOMIX.DEFAULT_FADE_SECONDS * 1000
  const fadeMs = Math.min(
    Math.max(1000, durationMs - 1000),
    Math.min(AUTOMIX.MAX_FADE_MS, Math.max(AUTOMIX.MIN_FADE_MS, rawFade))
  )
  const transitionStart = Math.max(0, durationMs - fadeMs)
  return {
    ...base,
    shouldStart: positionMs >= transitionStart && positionMs < durationMs,
    reason: `automix-${tier.toLowerCase().replace(/_/g, '-')}`,
    fadeDurationMs: fadeMs,
    transitionStartMs: transitionStart,
    transitionEndMs: durationMs,
    incomingCueTimeMs: AUTOMIX.INCOMING_CUE_MS,
    transitionStyle: style,
    bassSwap,
    bassSwapFraction: 0.5,
    filterSweep: style === 'DJ_FILTER' ? 1.0 : 0.0,
    incomingPlaybackRate,
    outgoingPlaybackRate: 1,
    beatSeconds: nxt.beatInterval > 0 ? nxt.beatInterval : 0.5,
    isRealMix: true,
    tier
  }
}
