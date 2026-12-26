/**
 * Shared DSP data types and constants ported from the Android app:
 * - DigitalFilterEngine.kt (PEQ: 16 bands, 20 Hz–20 kHz, ±15 dB, Q 0.1–18)
 * - DeviceType.kt (bass/treble extension ranges per output type)
 * - DbfbMode.kt (Off / Normal / High)
 * Pure (no DOM), usable in main, renderer and tests.
 */

export const PEQ_BAND_COUNT = 16
export const PEQ_MIN_FREQUENCY_HZ = 20
export const PEQ_MAX_FREQUENCY_HZ = 20_000
export const PEQ_MIN_GAIN_DB = -15
export const PEQ_MAX_GAIN_DB = 15
export const PEQ_MIN_Q = 0.1
export const PEQ_MAX_Q = 18
export const PEQ_DEFAULT_Q = 1

/** Same default band frequencies as DigitalFilterEngine.DEFAULT_FREQUENCIES_HZ. */
export const PEQ_DEFAULT_FREQUENCIES = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000, 20000]

export interface PeqBand {
  enabled: boolean
  frequencyHz: number
  gainDb: number
  q: number
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function defaultPeqBands(): PeqBand[] {
  return Array.from({ length: PEQ_BAND_COUNT }, (_, i) => ({
    enabled: false,
    frequencyHz: PEQ_DEFAULT_FREQUENCIES[i] ?? 1000,
    gainDb: 0,
    q: PEQ_DEFAULT_Q
  }))
}

/** Port of DigitalFilterEngine.sanitizeBand applied to the 16-band PEQ list. */
export function normalizePeqBands(raw: unknown): PeqBand[] {
  const defaults = defaultPeqBands()
  if (!Array.isArray(raw)) return defaults
  return defaults.map((def, i) => {
    const src = raw[i] as Partial<PeqBand> | undefined
    if (!src || typeof src !== 'object') return def
    return {
      enabled: src.enabled === true,
      frequencyHz: clampNumber(Number(src.frequencyHz), PEQ_MIN_FREQUENCY_HZ, PEQ_MAX_FREQUENCY_HZ, def.frequencyHz),
      gainDb: clampNumber(Number(src.gainDb), PEQ_MIN_GAIN_DB, PEQ_MAX_GAIN_DB, 0),
      q: clampNumber(Number(src.q), PEQ_MIN_Q, PEQ_MAX_Q, PEQ_DEFAULT_Q)
    }
  })
}

export type DeviceProfileKey = 'General' | 'Iem' | 'OnEar' | 'OverEar' | 'CompactSpeaker' | 'HomeSpeaker'

export interface DeviceProfileDef {
  key: DeviceProfileKey
  label: string
  bassRange: [number, number]
  trebleRange: [number, number]
}

/** Port of core/audio/dsp/DeviceType.kt. */
export const DEVICE_PROFILES: DeviceProfileDef[] = [
  { key: 'General', label: 'General', bassRange: [1, 1], trebleRange: [1, 1] },
  { key: 'Iem', label: 'In-Ear Monitor', bassRange: [0.6, 0.95], trebleRange: [0.35, 0.9] },
  { key: 'OnEar', label: 'On-Ear Headphones', bassRange: [0.4, 0.7], trebleRange: [0.4, 0.75] },
  { key: 'OverEar', label: 'Over-Ear Headphones', bassRange: [0.5, 0.9], trebleRange: [0.45, 0.9] },
  { key: 'CompactSpeaker', label: 'Compact Speaker', bassRange: [0.2, 0.55], trebleRange: [0.5, 0.8] },
  { key: 'HomeSpeaker', label: 'Home Speaker', bassRange: [0.6, 1], trebleRange: [0.6, 0.95] }
]

export function normalizeDeviceType(raw: string | null | undefined): DeviceProfileKey {
  const value = (raw ?? '').trim().toLowerCase()
  const found = DEVICE_PROFILES.find((d) => d.key.toLowerCase() === value || d.label.toLowerCase() === value)
  return found?.key ?? 'General'
}

function lerp(range: [number, number], t: number): number {
  const clamped = clampNumber(t, 0, 1, 0)
  return range[0] + (range[1] - range[0]) * clamped
}

/** Port of DeviceType.bassExtension / trebleExtension. */
export function deviceExtensions(deviceType: string | null | undefined, qualityTier: number): { bass: number; treble: number } {
  const key = normalizeDeviceType(deviceType)
  const def = DEVICE_PROFILES.find((d) => d.key === key) ?? DEVICE_PROFILES[0]
  return { bass: lerp(def.bassRange, qualityTier), treble: lerp(def.trebleRange, qualityTier) }
}

export type DbfbModeKey = 'OFF' | 'Normal' | 'High'

export const DBFB_MODES: { key: DbfbModeKey; label: string; gainDb: number }[] = [
  { key: 'OFF', label: 'Off', gainDb: 0 },
  { key: 'Normal', label: 'Normal', gainDb: 3 },
  { key: 'High', label: 'High', gainDb: 6 }
]

export function normalizeDbfbMode(raw: string | null | undefined): DbfbModeKey {
  const value = (raw ?? '').trim().toLowerCase()
  if (value === 'normal') return 'Normal'
  if (value === 'high') return 'High'
  return 'OFF'
}

/** Pultec-style Analog Bass frequencies from AnalogBassEngine.PULTEC_FREQUENCIES. */
export const PULTEC_FREQUENCIES = [20, 30, 60, 100]
export const PULTEC_MAX_BOOST_DB = 8
export const PULTEC_MAX_CUT_DB = 4

/** ISO 226:2003 loudness contour constants from LoudnessContour.kt. */
export const LOUDNESS = {
  MIN_PHON: 20,
  MAX_PHON: 90,
  DEFAULT_REFERENCE_PHON: 80,
  MAX_BOOST_DB: 12
}

/** Hi-Res mode: additional high shelf (dB at 12 kHz before device extension). */
export const HI_RES_HIGH_SHELF_DB = 2.5

// ── SBC conditioning (port of core/audio/dsp/SbcEngine.kt) ────────────────

export const SBC = {
  SUBBAND_COUNT: 8,
  CREST_ATTACK_MS: 1.5,
  CREST_RELEASE_MS: 60,
  CREST_RATIO: 3.2,
  CREST_THRESHOLD_DB: -26,
  CREST_KNEE_DB: 6,
  AIR_SCALE_SILK: 0.7,
  AIR_SCALE_TOP: 0.4,
  HEADROOM_TRIM_DB: -1.0
} as const

/** PreEQ conditioning curve for SBC encoder input, one entry per 15-band EQ frequency. */
export const SBC_CONDITIONING_CURVE_DB = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.4, -0.8, 0.5, 2.0, -6.5]

/** Width of one SBC subband: fs / (2 * 8). */
export function sbcSubbandWidthHz(sampleRateHz: number): number {
  const rate = Number.isFinite(sampleRateHz) && sampleRateHz > 0 ? sampleRateHz : 44100
  return rate / (2 * SBC.SUBBAND_COUNT)
}

/** HF crest-control band start: fs/4 clamped to 9–16 kHz (stays on a subband edge). */
export function sbcCrestBandCutoffHz(sampleRateHz: number): number {
  const edge = Number.isFinite(sampleRateHz) && sampleRateHz > 0 ? sampleRateHz / 4 : 11025
  return Math.min(16000, Math.max(9000, edge))
}

export type PcmOutputMode = 'PCM_16' | 'FLOAT_32'

export function normalizePcmOutputMode(raw: string | null | undefined): PcmOutputMode {
  return String(raw ?? '').trim().toUpperCase() === 'FLOAT_32' ? 'FLOAT_32' : 'PCM_16'
}
