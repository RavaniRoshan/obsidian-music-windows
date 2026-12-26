/**
 * DSP constants and pure mapping helpers, ported from the Android app's
 * JadooDspManager.kt / Spatial8dReverbProcessor.kt / EqBands.kt.
 * Pure (no DOM) so it is unit-testable in Node.
 */
import type { SettingsMap } from '@shared/settings'
import {
  DBFB_MODES,
  DEVICE_PROFILES,
  deviceExtensions,
  HI_RES_HIGH_SHELF_DB,
  LOUDNESS,
  normalizeDbfbMode,
  normalizeDeviceType,
  normalizePeqBands,
  PEQ_BAND_COUNT,
  PEQ_DEFAULT_FREQUENCIES,
  PULTEC_FREQUENCIES,
  PULTEC_MAX_BOOST_DB,
  PULTEC_MAX_CUT_DB,
  defaultPeqBands,
  type DbfbModeKey,
  type PeqBand
} from '@shared/dsp'

export {
  DBFB_MODES,
  DEVICE_PROFILES,
  deviceExtensions,
  LOUDNESS,
  PEQ_BAND_COUNT,
  PEQ_DEFAULT_FREQUENCIES,
  PULTEC_FREQUENCIES,
  PULTEC_MAX_BOOST_DB,
  PULTEC_MAX_CUT_DB,
  HI_RES_HIGH_SHELF_DB,
  normalizeDbfbMode,
  normalizeDeviceType,
  normalizePeqBands,
  defaultPeqBands
}
export type { DbfbModeKey, PeqBand }

export const EQ_BAND_FREQUENCIES = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000]
export const EQ_BAND_LABELS = ['25', '40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k']
export const EQ_BAND_COUNT = 15
export const EQ_MIN_DB = -12
export const EQ_MAX_DB = 12
export const EQ_BAND_Q = 1.4

export interface EqPreset {
  name: string
  gains: number[]
}

export const BUILT_IN_EQ_PRESETS: EqPreset[] = [
  { name: 'Flat', gains: new Array(EQ_BAND_COUNT).fill(0) },
  { name: 'Bass Boost', gains: [5.5, 5.0, 4.0, 3.0, 1.5, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: 'Treble Boost', gains: [0, 0, 0, 0, 0, 0, 0, 0.5, 1.0, 2.0, 3.0, 4.0, 4.5, 5.0, 5.5] },
  { name: 'Rock', gains: [4.5, 3.5, 2.5, 1.0, -0.5, -1.0, 0.5, 1.5, 2.5, 3.0, 3.5, 4.0, 4.0, 4.5, 5.0] },
  { name: 'Electronic', gains: [5.0, 4.5, 3.5, 1.5, 0, -1.0, 0.5, 1.0, 1.5, 2.5, 3.5, 4.0, 4.5, 5.0, 5.0] },
  { name: 'Vocal', gains: [-1.5, -1.0, -0.5, 0, 1.0, 2.0, 2.5, 3.0, 2.5, 1.5, 1.0, 0, -0.5, -1.0, -1.5] },
  { name: 'Classical', gains: [3.0, 2.5, 2.0, 1.5, 1.0, 0.5, 0, 0, 0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0] },
  { name: 'Pop', gains: [1.5, 2.0, 3.0, 3.5, 2.0, 0.5, 0, 0.5, 1.0, 2.0, 3.0, 3.5, 3.0, 2.5, 2.0] }
]

export type ReverbPresetKey = 'STUDIO' | 'ROOM' | 'HALL' | 'ARENA' | 'CHURCH' | 'CUSTOM'

export interface ReverbPresetDef {
  key: ReverbPresetKey
  label: string
  roomSize: number
  damping: number
  mix: number
}

export const REVERB_PRESETS: Record<ReverbPresetKey, ReverbPresetDef> = {
  STUDIO: { key: 'STUDIO', label: 'Studio', roomSize: 0.34, damping: 0.62, mix: 0.16 },
  ROOM: { key: 'ROOM', label: 'Room', roomSize: 0.56, damping: 0.48, mix: 0.25 },
  HALL: { key: 'HALL', label: 'Hall', roomSize: 0.78, damping: 0.38, mix: 0.36 },
  ARENA: { key: 'ARENA', label: 'Arena', roomSize: 0.90, damping: 0.30, mix: 0.44 },
  CHURCH: { key: 'CHURCH', label: 'Church', roomSize: 0.95, damping: 0.24, mix: 0.50 },
  CUSTOM: { key: 'CUSTOM', label: 'Custom', roomSize: 0.62, damping: 0.45, mix: 0.28 }
}

export const REVERB_PRESET_ORDER: ReverbPresetKey[] = ['STUDIO', 'ROOM', 'HALL', 'ARENA', 'CHURCH', 'CUSTOM']

export const SPATIAL8D = {
  MIN_SPEED_HZ: 0.05,
  MAX_SPEED_HZ: 0.35,
  DEFAULT_SPEED_HZ: 0.125,
  MIN_DEPTH: 0.2,
  MAX_DEPTH: 1.0,
  DEFAULT_DEPTH: 0.88,
  MIN_ROOM: 0.1,
  MAX_ROOM: 0.98,
  MIN_DAMPING: 0.05,
  MAX_DAMPING: 0.95,
  MIN_MIX: 0.0,
  MAX_MIX: 0.75
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20)
}

export function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(gain, 1e-9))
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export function presetGainsByName(name: string, customPresets: EqPreset[] = []): number[] | null {
  const found = BUILT_IN_EQ_PRESETS.find((p) => p.name === name) ?? customPresets.find((p) => p.name === name)
  if (!found) return null
  return Array.from({ length: EQ_BAND_COUNT }, (_, i) => clamp(found.gains[i] ?? 0, EQ_MIN_DB, EQ_MAX_DB))
}

export type SurroundModeKey = 'OFF' | 'Traditional' | 'Front' | 'Wide'

export const SURROUND_MODES: { key: SurroundModeKey; label: string; tagline: string; width: number }[] = [
  { key: 'OFF', label: 'Off', tagline: 'No spatial processing', width: 1.0 },
  { key: 'Traditional', label: 'Traditional', tagline: 'Natural stereo width', width: 1.3 },
  { key: 'Front', label: 'Front Stage', tagline: 'Front projection', width: 1.5 },
  { key: 'Wide', label: 'Ultra Wide', tagline: 'Immersive 180° sound', width: 1.8 }
]

export function surroundWidthForMode(mode: string | null | undefined): number {
  const key = (mode ?? 'OFF').toLowerCase()
  if (key === 'traditional') return 1.3
  if (key === 'front') return 1.5
  if (key === 'wide') return 1.8
  return 1.0
}

export interface DspConfig {
  bitPerfect: boolean
  pcmMode: 'PCM_16' | 'FLOAT_32'
  sbc: { enabled: boolean; headroomTrimDb: number }
  eqEnabled: boolean
  bandGains: number[]
  preampDb: number
  masterDb: number
  bass: { enabled: boolean; gainDb: number; cutDb: number; frequencyHz: number }
  dbfb: { mode: DbfbModeKey; gainDb: number }
  hiRes: boolean
  peq: { enabled: boolean; bands: PeqBand[] }
  device: { type: string; qualityTier: number; bassExtension: number; trebleExtension: number }
  spatialDelayMs: number
  panning8d: { enabled: boolean; speedHz: number; depth: number }
  reverb: { enabled: boolean; preset: ReverbPresetKey; roomSize: number; damping: number; mix: number }
  exciter: { enabled: boolean; intensity: number }
  skipSilence: boolean
  crossfeedEnabled: boolean
  crossfeedStrength: number
  surround: { mode: SurroundModeKey; width: number }
  tubeWarmth: { enabled: boolean; intensity: number }
  hdrDynamics: { enabled: boolean; mode: 'Pure' | 'Restoration' }
  loudness: { enabled: boolean; amount: number; referencePhon: number; lowDb: number; highDb: number }
}

/** Maps persisted settings (Android preference names) into the DSP graph configuration. */
export function dspConfigFromSettings(settings: SettingsMap): DspConfig {
  const bitPerfect = settings.bit_perfect_mode === true
  const sbcEnabled = !bitPerfect && settings.sbc_mode_enabled === true
  const eqEnabled = !bitPerfect && settings.master_enabled === true
  const rawGains = Array.isArray(settings.band_gains) ? settings.band_gains : []
  const bandGains = Array.from({ length: EQ_BAND_COUNT }, (_, i) => clamp(Number(rawGains[i] ?? 0), EQ_MIN_DB, EQ_MAX_DB))

  const deviceType = String(settings.device_type ?? 'General')
  const qualityTier = clamp(Number(settings.device_quality_tier ?? 0.6), 0, 1)
  const ext = deviceExtensions(deviceType, qualityTier)
  const device = { type: deviceType, qualityTier, bassExtension: ext.bass, trebleExtension: ext.treble }

  const analogBass = settings.analog_bass_enabled === true
  const mobileBass = settings.mobile_bass_enabled === true
  const bassEnabled = !bitPerfect && (analogBass || mobileBass)
  let bassGainDb = 0
  let bassCutDb = 0
  if (bassEnabled) {
    const drive = clamp(Number(analogBass ? settings.analog_bass_drive : settings.mobile_bass_intensity), 0, 1)
    if (analogBass) {
      // Pultec-style boost (0–8 dB) + harmonic drive (0–4 dB), scaled by the device bass extension
      const pultecBoost = clamp(Number(settings.analog_bass_pultec_boost ?? 0.5), 0, 1)
      const pultecCut = clamp(Number(settings.analog_bass_pultec_cut ?? 0.3), 0, 1)
      bassGainDb = (pultecBoost * PULTEC_MAX_BOOST_DB + drive * 4) * ext.bass
      bassCutDb = pultecCut * PULTEC_MAX_CUT_DB * ext.bass
    } else {
      bassGainDb = (3 + drive * 9) * ext.bass
    }
  }
  const pultecIndex = clamp(Math.round(Number(settings.analog_bass_pultec_freq ?? 2)), 0, PULTEC_FREQUENCIES.length - 1)
  const bassFrequencyHz = analogBass ? PULTEC_FREQUENCIES[pultecIndex] : 100

  const dbfbMode = normalizeDbfbMode(settings.dbfb_mode)
  const dbfbGainDb = bitPerfect || dbfbMode === 'OFF' ? 0 : (DBFB_MODES.find((m) => m.key === dbfbMode)?.gainDb ?? 0) * ext.bass

  const peqEnabled = !bitPerfect && settings.peq_enabled === true
  const peq = {
    enabled: peqEnabled,
    bands: peqEnabled ? normalizePeqBands(settings.peq_bands) : defaultPeqBands()
  }

  const spatialEnabled = !bitPerfect && settings.spatial_audio_enabled === true
  const pan8dEnabled = !bitPerfect && settings.audio_8d_enabled === true
  const reverbEnabled = !bitPerfect && settings.audio_reverb_enabled === true
  const preset = (settings.audio_reverb_preset ?? 'ROOM') as ReverbPresetKey
  const presetDef = REVERB_PRESETS[preset] ?? REVERB_PRESETS.ROOM
  // Sliders only apply to the CUSTOM preset; the Equalizer UI switches to CUSTOM when a slider moves.
  const roomSize = clamp(preset === 'CUSTOM' ? (settings.audio_reverb_room ?? presetDef.roomSize) : presetDef.roomSize, SPATIAL8D.MIN_ROOM, SPATIAL8D.MAX_ROOM)
  const damping = clamp(preset === 'CUSTOM' ? (settings.audio_reverb_damping ?? presetDef.damping) : presetDef.damping, SPATIAL8D.MIN_DAMPING, SPATIAL8D.MAX_DAMPING)
  const mix = clamp(preset === 'CUSTOM' ? (settings.audio_reverb_mix ?? presetDef.mix) : presetDef.mix, SPATIAL8D.MIN_MIX, SPATIAL8D.MAX_MIX)

  const exciterEnabled = !bitPerfect && settings.harmonic_exciter_enabled === true
  const exciterIntensity = clamp(Number(settings.harmonic_exciter_intensity ?? 0.5), 0, 1)

  const preampDb = bitPerfect ? 0 : clamp(Number(settings.pre_gain ?? 0), -12, 12)
  const masterDb = bitPerfect ? 0 : clamp(Number(settings.post_gain ?? 0), -12, 12)

  return {
    bitPerfect,
    pcmMode: settings.output_pcm_mode === 'FLOAT_32' ? 'FLOAT_32' : 'PCM_16',
    sbc: { enabled: sbcEnabled, headroomTrimDb: sbcEnabled ? -1.0 : 0 },
    eqEnabled,
    bandGains: bitPerfect ? new Array(EQ_BAND_COUNT).fill(0) : bandGains,
    preampDb,
    masterDb,
    bass: { enabled: bassEnabled, gainDb: bassGainDb, cutDb: bassCutDb, frequencyHz: bassFrequencyHz },
    dbfb: { mode: dbfbMode, gainDb: dbfbGainDb },
    hiRes: !bitPerfect && settings.hi_res_enabled === true,
    peq,
    device,
    spatialDelayMs: spatialEnabled ? 11 : 0,
    panning8d: {
      enabled: pan8dEnabled,
      speedHz: clamp(Number(settings.audio_8d_speed_hz ?? SPATIAL8D.DEFAULT_SPEED_HZ), SPATIAL8D.MIN_SPEED_HZ, SPATIAL8D.MAX_SPEED_HZ),
      depth: clamp(Number(settings.audio_8d_depth ?? SPATIAL8D.DEFAULT_DEPTH), SPATIAL8D.MIN_DEPTH, SPATIAL8D.MAX_DEPTH)
    },
    reverb: {
      enabled: reverbEnabled,
      preset,
      roomSize,
      damping,
      mix
    },
    exciter: { enabled: exciterEnabled, intensity: exciterIntensity },
    skipSilence: !bitPerfect && settings.skip_silence_enabled === true,
    crossfeedEnabled: !bitPerfect && settings.crossfeed_enabled === true,
    crossfeedStrength: clamp(Number(settings.crossfeed_strength ?? 0.5), 0, 1),
    surround: {
      mode: normalizeSurroundMode(settings.surround_mode),
      width: bitPerfect ? 1.0 : surroundWidthForMode(settings.surround_mode)
    },
    tubeWarmth: {
      enabled: !bitPerfect && settings.tube_warmth_enabled === true,
      intensity: clamp(Number(settings.tube_warmth_intensity ?? 0.5), 0, 1)
    },
    hdrDynamics: {
      enabled: !bitPerfect && settings.hdr_dynamics_enabled === true,
      mode: String(settings.hdr_mode ?? '').toLowerCase() === 'pure' ? 'Pure' : 'Restoration'
    },
    loudness: (() => {
      const enabled = !bitPerfect && settings.loudness_enabled === true
      const amount = clamp(Number(settings.loudness_amount ?? 0.7), 0, 1)
      const referencePhon = clamp(Number(settings.loudness_reference_phon ?? LOUDNESS.DEFAULT_REFERENCE_PHON), LOUDNESS.MIN_PHON, LOUDNESS.MAX_PHON)
      const scale = ((referencePhon - LOUDNESS.MIN_PHON) / (LOUDNESS.MAX_PHON - LOUDNESS.MIN_PHON)) * amount
      return {
        enabled,
        amount,
        referencePhon,
        lowDb: enabled ? scale * 8 * ext.bass : 0,
        highDb: enabled ? scale * 4 * ext.treble : 0
      }
    })()
  }
}

export function normalizeSurroundMode(mode: string | null | undefined): SurroundModeKey {
  const m = (mode ?? '').trim().toLowerCase()
  if (m === 'traditional') return 'Traditional'
  if (m === 'front') return 'Front'
  if (m === 'wide') return 'Wide'
  return 'OFF'
}

/** Asymmetric soft-clipping curve for the "Tube Warmth" stage (adds even harmonics). */
export function generateTubeWarmthCurve(intensity: number, samples: number = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples)
  const k = clamp(intensity, 0, 1)
  if (k <= 0.0001) {
    for (let i = 0; i < samples; i++) curve[i] = (i * 2) / (samples - 1) - 1
    return curve
  }
  const drive = 1 + k * 2.5
  const bias = 0.15 + k * 0.25
  const low = Math.tanh(-drive + bias) - Math.tanh(bias)
  const high = Math.tanh(drive + bias) - Math.tanh(bias)
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1
    const y = Math.tanh(drive * x + bias) - Math.tanh(bias)
    const normalized = y >= 0 ? y / high : y / Math.abs(low)
    curve[i] = Math.max(-1, Math.min(1, normalized * (1 - k * 0.0)))
  }
  return curve
}

/**
 * Generates a stereo impulse response for the convolver reverb.
 * Longer and brighter with higher roomSize, darker with higher damping.
 */
export function generateImpulseResponse(
  sampleRate: number,
  roomSize: number,
  damping: number,
  random: () => number = Math.random
): { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer>; length: number } {
  const seconds = 0.9 + clamp(roomSize, 0, 1) * 2.6
  const length = Math.max(1, Math.floor(sampleRate * seconds))
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const decayPower = 1.2 + (1 - clamp(damping, 0, 1)) * 2.0 + (1 - clamp(roomSize, 0, 1)) * 1.2
  const dampingFactor = 1 - clamp(damping, 0, 1) * 0.6
  for (let i = 0; i < length; i++) {
    const t = i / length
    const env = Math.pow(1 - t, decayPower)
    left[i] = (random() * 2 - 1) * env * dampingFactor
    right[i] = (random() * 2 - 1) * env * dampingFactor
  }
  return { left, right, length }
}

/** Generates a soft-clipping waveshaper curve for the harmonic exciter. */
export function generateExciterCurve(intensity: number, samples: number = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples)
  const k = clamp(intensity, 0, 1)
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1
    if (k <= 0.0001) curve[i] = x
    else curve[i] = Math.tanh(x * (1 + k * 4)) / Math.tanh(1 + k * 4)
  }
  return curve
}
