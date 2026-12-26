import { describe, expect, it } from 'vitest'
import {
  PEQ_BAND_COUNT,
  PEQ_DEFAULT_FREQUENCIES,
  defaultPeqBands,
  normalizeDbfbMode,
  normalizeDeviceType,
  normalizePeqBands,
  deviceExtensions,
  DEVICE_PROFILES,
  DBFB_MODES,
  BUILT_IN_EQ_PRESETS,
  EQ_BAND_COUNT,
  EQ_BAND_FREQUENCIES,
  EQ_BAND_LABELS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  REVERB_PRESETS,
  REVERB_PRESET_ORDER,
  SPATIAL8D,
  clamp,
  dbToGain,
  dspConfigFromSettings,
  gainToDb,
  generateExciterCurve,
  generateImpulseResponse,
  generateTubeWarmthCurve,
  normalizeSurroundMode,
  presetGainsByName,
  surroundWidthForMode
} from '../../src/renderer/src/audio/dspPresets'
import { DEFAULT_SETTINGS } from '../../src/main/settings/defaults'
import type { SettingsMap } from '../../src/shared/settings'

function settings(overrides: Partial<SettingsMap>): SettingsMap {
  return { ...DEFAULT_SETTINGS, ...overrides }
}

describe('DSP constants mirror the Android app', () => {
  it('has the 15 EQ band frequencies and labels from EqBands.kt', () => {
    expect(EQ_BAND_COUNT).toBe(15)
    expect(EQ_BAND_FREQUENCIES).toEqual([25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000])
    expect(EQ_BAND_LABELS).toEqual(['25', '40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k'])
  })

  it('has the 8 built-in EQ presets from JadooDspManager.kt', () => {
    expect(BUILT_IN_EQ_PRESETS.map((p) => p.name)).toEqual(['Flat', 'Bass Boost', 'Treble Boost', 'Rock', 'Electronic', 'Vocal', 'Classical', 'Pop'])
    for (const preset of BUILT_IN_EQ_PRESETS) expect(preset.gains).toHaveLength(15)
    expect(BUILT_IN_EQ_PRESETS[1].gains).toEqual([5.5, 5.0, 4.0, 3.0, 1.5, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(BUILT_IN_EQ_PRESETS[2].gains[14]).toBe(5.5)
    expect(BUILT_IN_EQ_PRESETS[5].gains).toEqual([-1.5, -1.0, -0.5, 0, 1.0, 2.0, 2.5, 3.0, 2.5, 1.5, 1.0, 0, -0.5, -1.0, -1.5])
  })

  it('has the reverb presets from Spatial8dReverbProcessor.kt', () => {
    expect(REVERB_PRESET_ORDER).toEqual(['STUDIO', 'ROOM', 'HALL', 'ARENA', 'CHURCH', 'CUSTOM'])
    expect(REVERB_PRESETS.STUDIO).toMatchObject({ roomSize: 0.34, damping: 0.62, mix: 0.16 })
    expect(REVERB_PRESETS.ROOM).toMatchObject({ roomSize: 0.56, damping: 0.48, mix: 0.25 })
    expect(REVERB_PRESETS.HALL).toMatchObject({ roomSize: 0.78, damping: 0.38, mix: 0.36 })
    expect(REVERB_PRESETS.ARENA).toMatchObject({ roomSize: 0.9, damping: 0.3, mix: 0.44 })
    expect(REVERB_PRESETS.CHURCH).toMatchObject({ roomSize: 0.95, damping: 0.24, mix: 0.5 })
    expect(REVERB_PRESETS.CUSTOM).toMatchObject({ roomSize: 0.62, damping: 0.45, mix: 0.28 })
  })

  it('has the 8D constants from Spatial8dReverbProcessor.kt', () => {
    expect(SPATIAL8D.MIN_SPEED_HZ).toBe(0.05)
    expect(SPATIAL8D.MAX_SPEED_HZ).toBe(0.35)
    expect(SPATIAL8D.DEFAULT_SPEED_HZ).toBe(0.125)
    expect(SPATIAL8D.DEFAULT_DEPTH).toBe(0.88)
    expect(SPATIAL8D.MIN_DEPTH).toBe(0.2)
  })
})

describe('gain helpers', () => {
  it('converts dB to gain and back', () => {
    expect(dbToGain(0)).toBe(1)
    expect(dbToGain(6)).toBeCloseTo(1.9953, 3)
    expect(dbToGain(-6)).toBeCloseTo(0.5012, 3)
    expect(gainToDb(1)).toBe(0)
    expect(gainToDb(dbToGain(3.5))).toBeCloseTo(3.5, 6)
    expect(clamp(5, 0, 1)).toBe(1)
    expect(clamp(Number.NaN, -12, 12)).toBe(-12)
  })
})

describe('presetGainsByName', () => {
  it('finds built-in and custom presets', () => {
    expect(presetGainsByName('Flat')).toEqual(new Array(15).fill(0))
    expect(presetGainsByName('Rock')?.[0]).toBe(4.5)
    expect(presetGainsByName('MyPreset', [{ name: 'MyPreset', gains: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] }])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 12, 12])
    expect(presetGainsByName('Nope')).toBeNull()
  })
})

describe('dspConfigFromSettings', () => {
  it('bit-perfect mode (default) neutralizes everything', () => {
    const cfg = dspConfigFromSettings(settings({ master_enabled: true, band_gains: [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6], audio_8d_enabled: true, audio_reverb_enabled: true, spatial_audio_enabled: true, analog_bass_enabled: true, harmonic_exciter_enabled: true, skip_silence_enabled: true, pre_gain: 5 }))
    expect(cfg.bitPerfect).toBe(true)
    expect(cfg.eqEnabled).toBe(false)
    expect(cfg.bandGains.every((g) => g === 0)).toBe(true)
    expect(cfg.preampDb).toBe(0)
    expect(cfg.masterDb).toBe(0)
    expect(cfg.bass.enabled).toBe(false)
    expect(cfg.bass.gainDb).toBe(0)
    expect(cfg.spatialDelayMs).toBe(0)
    expect(cfg.panning8d.enabled).toBe(false)
    expect(cfg.reverb.enabled).toBe(false)
    expect(cfg.exciter.enabled).toBe(false)
    expect(cfg.skipSilence).toBe(false)
    expect(cfg.surround).toEqual({ mode: 'OFF', width: 1 })
    expect(cfg.tubeWarmth.enabled).toBe(false)
    expect(cfg.hdrDynamics.enabled).toBe(false)
    expect(cfg.loudness.enabled).toBe(false)
  })

  it('maps Surround+, Tube Warmth, HDR Dynamics and Loudness contour', () => {
    const cfg = dspConfigFromSettings(settings({ bit_perfect_mode: false, surround_mode: 'Front', tube_warmth_enabled: true, tube_warmth_intensity: 0.9, hdr_dynamics_enabled: true, hdr_mode: 'pure', loudness_enabled: true, loudness_amount: 0.5 }))
    expect(cfg.surround).toEqual({ mode: 'Front', width: 1.5 })
    expect(cfg.tubeWarmth).toEqual({ enabled: true, intensity: 0.9 })
    expect(cfg.hdrDynamics).toEqual({ enabled: true, mode: 'Pure' })
    expect(cfg.loudness).toMatchObject({ enabled: true, amount: 0.5, referencePhon: 80 })
    expect(cfg.loudness.lowDb).toBeGreaterThan(0)
    expect(cfg.loudness.highDb).toBeGreaterThan(0)
    expect(surroundWidthForMode('Traditional')).toBe(1.3)
    expect(surroundWidthForMode('Wide')).toBe(1.8)
    expect(surroundWidthForMode('off')).toBe(1)
    expect(normalizeSurroundMode('traditional')).toBe('Traditional')
    expect(normalizeSurroundMode(null)).toBe('OFF')
  })

  it('applies EQ bands, clamping to ±12 dB, when bit-perfect is off', () => {
    const cfg = dspConfigFromSettings(settings({ bit_perfect_mode: false, master_enabled: true, band_gains: [20, -20, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5], pre_gain: 4, post_gain: -3 }))
    expect(cfg.bitPerfect).toBe(false)
    expect(cfg.eqEnabled).toBe(true)
    expect(cfg.bandGains[0]).toBe(EQ_MAX_DB)
    expect(cfg.bandGains[1]).toBe(EQ_MIN_DB)
    expect(cfg.bandGains[2]).toBe(3)
    expect(cfg.bandGains[14]).toBe(5)
    expect(cfg.preampDb).toBe(4)
    expect(cfg.masterDb).toBe(-3)
  })

  it('maps 8D speed/depth with clamping', () => {
    const cfg = dspConfigFromSettings(settings({ bit_perfect_mode: false, audio_8d_enabled: true, audio_8d_speed_hz: 9, audio_8d_depth: 0.01 }))
    expect(cfg.panning8d.enabled).toBe(true)
    expect(cfg.panning8d.speedHz).toBe(SPATIAL8D.MAX_SPEED_HZ)
    expect(cfg.panning8d.depth).toBe(SPATIAL8D.MIN_DEPTH)
    const off = dspConfigFromSettings(settings({ bit_perfect_mode: false, audio_8d_enabled: false }))
    expect(off.panning8d.enabled).toBe(false)
  })

  it('uses the reverb preset values unless the user customized them', () => {
    const hallPreset = dspConfigFromSettings(settings({ bit_perfect_mode: false, audio_reverb_enabled: true, audio_reverb_preset: 'HALL', audio_reverb_room: REVERB_PRESETS.HALL.roomSize, audio_reverb_damping: REVERB_PRESETS.HALL.damping, audio_reverb_mix: REVERB_PRESETS.HALL.mix }))
    expect(hallPreset.reverb.enabled).toBe(true)
    expect(hallPreset.reverb.preset).toBe('HALL')
    expect(hallPreset.reverb.roomSize).toBeCloseTo(0.78)
    expect(hallPreset.reverb.damping).toBeCloseTo(0.38)
    expect(hallPreset.reverb.mix).toBeCloseTo(0.36)

    const custom = dspConfigFromSettings(settings({ bit_perfect_mode: false, audio_reverb_enabled: true, audio_reverb_preset: 'CUSTOM', audio_reverb_room: 0.4, audio_reverb_damping: 0.7, audio_reverb_mix: 0.5 }))
    expect(custom.reverb.roomSize).toBeCloseTo(0.4)
    expect(custom.reverb.damping).toBeCloseTo(0.7)
    expect(custom.reverb.mix).toBeCloseTo(0.5)

    // Non-custom presets ignore the slider values (slider changes switch the preset to CUSTOM in the UI)
    const modified = dspConfigFromSettings(settings({ bit_perfect_mode: false, audio_reverb_enabled: true, audio_reverb_preset: 'ROOM', audio_reverb_room: 0.3 }))
    expect(modified.reverb.roomSize).toBeCloseTo(0.56)
    const customWithPresetValues = dspConfigFromSettings(settings({ bit_perfect_mode: false, audio_reverb_enabled: true, audio_reverb_preset: 'CUSTOM', audio_reverb_room: 0.3, audio_reverb_damping: 0.8, audio_reverb_mix: 0.6 }))
    expect(customWithPresetValues.reverb.roomSize).toBeCloseTo(0.3)
    expect(customWithPresetValues.reverb.damping).toBeCloseTo(0.8)
    expect(customWithPresetValues.reverb.mix).toBeCloseTo(0.6)
  })

  it('maps bass boost, spatial delay, exciter and skip silence', () => {
    const cfg = dspConfigFromSettings(settings({ bit_perfect_mode: false, analog_bass_enabled: true, analog_bass_drive: 1, analog_bass_pultec_freq: 0, spatial_audio_enabled: true, harmonic_exciter_enabled: true, harmonic_exciter_intensity: 0.8, skip_silence_enabled: true }))
    expect(cfg.bass.enabled).toBe(true)
    // (pultec boost 0.5 * 8 dB) + (drive 1.0 * 4 dB) = 8 dB with the General device profile
    expect(cfg.bass.gainDb).toBe(8)
    expect(cfg.bass.frequencyHz).toBe(20) // PULTEC_FREQUENCIES[0] = 20 Hz
    expect(cfg.spatialDelayMs).toBe(11)
    expect(cfg.exciter).toEqual({ enabled: true, intensity: 0.8 })
    expect(cfg.skipSilence).toBe(true)
  })
})

describe('generated DSP tables', () => {
  it('generateImpulseResponse is deterministic with an injected RNG and decays', () => {
    const rng = () => 0.9
    const ir = generateImpulseResponse(48000, 0.5, 0.5, rng)
    expect(ir.length).toBe(Math.floor(48000 * (0.9 + 0.5 * 2.6)))
    expect(ir.left.length).toBe(ir.length)
    expect(ir.right.length).toBe(ir.length)
    expect(Math.abs(ir.left[0])).toBeGreaterThan(Math.abs(ir.left[ir.length - 1]))
    expect(Array.from(ir.left).every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
    const ir2 = generateImpulseResponse(48000, 0.5, 0.5, rng)
    expect(Array.from(ir.left)).toEqual(Array.from(ir2.left))
    const small = generateImpulseResponse(44100, 0.1, 0.5, rng)
    expect(small.length).toBeLessThan(ir.length)
  })

  it('generateTubeWarmthCurve is identity at zero intensity and asymmetric otherwise', () => {
    const zero = generateTubeWarmthCurve(0, 9)
    expect(Array.from(zero)).toEqual([-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1])
    const hot = generateTubeWarmthCurve(0.8, 257)
    expect(hot.length).toBe(257)
    expect(Array.from(hot).every((v) => Number.isFinite(v) && Math.abs(v) <= 1.0001)).toBe(true)
    // asymmetric: the response is not odd-symmetric (even harmonics)
    const mid = 128
    expect(Math.abs(hot[mid + 32] + hot[mid - 32])).toBeGreaterThan(0.001)
  })

  it('generateExciterCurve is identity at zero intensity and bounded otherwise', () => {
    const zero = generateExciterCurve(0, 9)
    expect(Array.from(zero)).toEqual([-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1])
    const hot = generateExciterCurve(1, 33)
    expect(hot.length).toBe(33)
    expect(hot[16]).toBeCloseTo(0, 6)
    expect(Array.from(hot).every((v) => Number.isFinite(v) && Math.abs(v) <= 1.0001)).toBe(true)
    for (let i = 1; i < hot.length; i++) expect(hot[i]).toBeGreaterThanOrEqual(hot[i - 1] - 1e-6)
  })
})

describe('shared DSP extras (port of DigitalFilterEngine / DeviceType / DbfbMode)', () => {
  it('builds and normalizes the 16-band PEQ with Android defaults and clamps', () => {
    const defaults = defaultPeqBands()
    expect(defaults.length).toBe(PEQ_BAND_COUNT)
    expect(defaults.map((b) => b.frequencyHz)).toEqual(PEQ_DEFAULT_FREQUENCIES)
    expect(defaults.every((b) => b.enabled === false && b.gainDb === 0 && b.q === 1)).toBe(true)

    const normalized = normalizePeqBands([
      { enabled: true, frequencyHz: 5, gainDb: 99, q: 100 },
      { enabled: true, frequencyHz: 999999, gainDb: -99, q: 0 },
      'garbage',
      null
    ])
    expect(normalized.length).toBe(16)
    expect(normalized[0]).toEqual({ enabled: true, frequencyHz: 20, gainDb: 15, q: 18 })
    expect(normalized[1]).toEqual({ enabled: true, frequencyHz: 20000, gainDb: -15, q: 0.1 })
    expect(normalized[2]).toEqual(defaults[2])
    expect(normalized[3]).toEqual(defaults[3])
    // non-array → defaults
    expect(normalizePeqBands(null)).toEqual(defaults)
  })

  it('maps device profiles to bass/treble extension ranges', () => {
    expect(deviceExtensions('General', 0)).toEqual({ bass: 1, treble: 1 })
    expect(deviceExtensions('General', 1)).toEqual({ bass: 1, treble: 1 })
    expect(deviceExtensions('Iem', 0)).toEqual({ bass: 0.6, treble: 0.35 })
    expect(deviceExtensions('Iem', 1)).toEqual({ bass: 0.95, treble: 0.9 })
    expect(deviceExtensions('CompactSpeaker', 0)).toEqual({ bass: 0.2, treble: 0.5 })
    expect(deviceExtensions('HomeSpeaker', 1)).toEqual({ bass: 1, treble: 0.95 })
    expect(deviceExtensions('OnEar', 0.5)).toEqual({ bass: 0.55, treble: 0.575 })
    expect(deviceExtensions('OverEar', 0.5)).toEqual({ bass: 0.7, treble: 0.675 })
    expect(deviceExtensions('bogus', 0.5)).toEqual({ bass: 1, treble: 1 })
    expect(normalizeDeviceType('iem')).toBe('Iem')
    expect(normalizeDeviceType(null)).toBe('General')
    expect(DEVICE_PROFILES.map((d) => d.key)).toEqual(['General', 'Iem', 'OnEar', 'OverEar', 'CompactSpeaker', 'HomeSpeaker'])
  })

  it('normalizes DBFB modes', () => {
    expect(normalizeDbfbMode('normal')).toBe('Normal')
    expect(normalizeDbfbMode('HIGH')).toBe('High')
    expect(normalizeDbfbMode('off')).toBe('OFF')
    expect(normalizeDbfbMode(null)).toBe('OFF')
    expect(DBFB_MODES.map((m) => m.gainDb)).toEqual([0, 3, 6])
  })

  it('applies PEQ, DBFB, Hi-Res, Pultec cut and device scaling to the DSP config', () => {
    const peq = defaultPeqBands()
    peq[0] = { enabled: true, frequencyHz: 80, gainDb: 6, q: 4 }
    peq[1] = { enabled: false, frequencyHz: 200, gainDb: 9, q: 2 }
    const cfg = dspConfigFromSettings(
      settings({
        bit_perfect_mode: false,
        peq_enabled: true,
        peq_bands: peq,
        dbfb_mode: 'High',
        hi_res_enabled: true,
        device_type: 'Iem',
        device_quality_tier: 0,
        analog_bass_enabled: true,
        analog_bass_pultec_boost: 1,
        analog_bass_pultec_cut: 1,
        analog_bass_drive: 0,
        analog_bass_pultec_freq: 3,
        loudness_enabled: true,
        loudness_amount: 1,
        loudness_reference_phon: 90
      })
    )
    expect(cfg.peq.enabled).toBe(true)
    expect(cfg.peq.bands[0]).toEqual({ enabled: true, frequencyHz: 80, gainDb: 6, q: 4 })
    expect(cfg.peq.bands[1].enabled).toBe(false)
    expect(cfg.dbfb).toEqual({ mode: 'High', gainDb: 6 * 0.6 }) // Iem budget bass extension = 0.6
    expect(cfg.hiRes).toBe(true)
    expect(cfg.device).toMatchObject({ type: 'Iem', bassExtension: 0.6, trebleExtension: 0.35 })
    expect(cfg.bass.gainDb).toBeCloseTo(8 * 0.6) // pultec boost 1.0 * 8 dB, drive 0
    expect(cfg.bass.cutDb).toBeCloseTo(4 * 0.6) // pultec cut 1.0 * 4 dB
    expect(cfg.bass.frequencyHz).toBe(100) // PULTEC_FREQUENCIES[3]
    // loudness: ((90-20)/(90-20)) * 1 = 1 → low 8 * bassExt, high 4 * trebleExt
    expect(cfg.loudness.lowDb).toBeCloseTo(8 * 0.6)
    expect(cfg.loudness.highDb).toBeCloseTo(4 * 0.35)
    expect(cfg.loudness.referencePhon).toBe(90)

    const off = dspConfigFromSettings(settings({ bit_perfect_mode: false, peq_enabled: false, dbfb_mode: 'OFF', hi_res_enabled: false }))
    expect(off.peq.enabled).toBe(false)
    expect(off.peq.bands.every((b) => !b.enabled)).toBe(true)
    expect(off.dbfb).toEqual({ mode: 'OFF', gainDb: 0 })
    expect(off.hiRes).toBe(false)
  })
})
