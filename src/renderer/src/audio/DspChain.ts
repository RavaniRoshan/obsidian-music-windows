/**
 * Web Audio DSP graph for the Windows port.
 *
 * source(s) -> preamp -> 15x peaking EQ -> low-shelf bass -> stereo panner (8D LFO)
 *   -> L/R splitter -> [L direct | R delayed (spatial)] -> merger
 *   -> surround matrix (M/S width) -> crossfeed matrix (low-passed opposite channel)
 *   -> loudness shelves -> dry/wet convolver reverb -> tube warmth -> harmonic exciter
 *   -> HDR dynamics -> limiter -> master -> analyser -> destination
 *
 * Ported behaviour from Android's JadooDspManager / Spatial8dReverbProcessor / EqBands /
 * SpatialAudioProcessor / DspEngine.
 */
import type { SettingsMap } from '@shared/settings'
import type { PlayerEngine } from './PlayerEngine'
import {
  EQ_BAND_FREQUENCIES,
  EQ_BAND_Q,
  HI_RES_HIGH_SHELF_DB,
  PEQ_BAND_COUNT,
  dbToGain,
  dspConfigFromSettings,
  generateExciterCurve,
  generateImpulseResponse,
  generateTubeWarmthCurve,
  type DspConfig
} from './dspPresets'
import { PEQ_DEFAULT_FREQUENCIES, SBC, SBC_CONDITIONING_CURVE_DB, sbcCrestBandCutoffHz } from '@shared/dsp'

export interface DspGraph {
  context: AudioContext
  sources: Map<HTMLAudioElement, MediaElementAudioSourceNode>
  preamp: GainNode
  bands: BiquadFilterNode[]
  bass: BiquadFilterNode
  bassCut: BiquadFilterNode
  dbfbShelf: BiquadFilterNode
  peqBands: BiquadFilterNode[]
  panner: StereoPannerNode
  splitter: ChannelSplitterNode
  merger: ChannelMergerNode
  rightDelay: DelayNode
  surroundSplitter: ChannelSplitterNode
  sLL: GainNode
  sLR: GainNode
  sRL: GainNode
  sRR: GainNode
  surroundMerger: ChannelMergerNode
  crossfeedSplitter: ChannelSplitterNode
  cfLL: GainNode
  cfRR: GainNode
  cfLRFilter: BiquadFilterNode
  cfRLFilter: BiquadFilterNode
  cfLRGain: GainNode
  cfRLGain: GainNode
  crossfeedMerger: ChannelMergerNode
  loudnessLow: BiquadFilterNode
  loudnessHigh: BiquadFilterNode
  hiResShelf: BiquadFilterNode
  sbcBands: BiquadFilterNode[]
  sbcLow: BiquadFilterNode
  sbcHigh: BiquadFilterNode
  sbcComp: DynamicsCompressorNode
  sbcSum: GainNode
  sbcActive: boolean | null
  dry: GainNode
  convolver: ConvolverNode
  wet: GainNode
  mixBus: GainNode
  tubeWarmth: WaveShaperNode
  exciter: WaveShaperNode
  hdrDynamics: DynamicsCompressorNode
  limiter: DynamicsCompressorNode
  master: GainNode
  analyser: AnalyserNode
  lfo: OscillatorNode
  lfoGain: GainNode
  lastReverbKey: string
}

export const CROSSFEED_LOWPASS_HZ = 700
export const CROSSFEED_MAX_GAIN = 0.5
export const SPATIAL_DELAY_MS = 11

let graph: DspGraph | null = null
let attachedEngine: PlayerEngine | null = null
let currentConfig: DspConfig | null = null
let skipSilenceTimer: ReturnType<typeof setInterval> | null = null
let skipSilenceState = { silentMs: 0, lastAt: 0, skippedMs: 0 }

export function getDspGraph(): DspGraph | null {
  return graph
}

export function getCurrentDspConfig(): DspConfig | null {
  return currentConfig
}

function buildGraph(context: AudioContext): DspGraph {
  const preamp = context.createGain()
  const bands = EQ_BAND_FREQUENCIES.map((freq) => {
    const f = context.createBiquadFilter()
    f.type = 'peaking'
    f.frequency.value = freq
    f.Q.value = EQ_BAND_Q
    f.gain.value = 0
    return f
  })
  const bass = context.createBiquadFilter()
  bass.type = 'lowshelf'
  bass.frequency.value = 100
  bass.gain.value = 0

  // Pultec-style cut (peaking) + DBFB low shelf + 16-band parametric EQ (all transparent at 0 dB)
  const bassCut = context.createBiquadFilter()
  bassCut.type = 'peaking'
  bassCut.frequency.value = 75
  bassCut.Q.value = 0.9
  bassCut.gain.value = 0
  const dbfbShelf = context.createBiquadFilter()
  dbfbShelf.type = 'lowshelf'
  dbfbShelf.frequency.value = 70
  dbfbShelf.gain.value = 0
  const peqBands = Array.from({ length: PEQ_BAND_COUNT }, (_, i) => {
    const f = context.createBiquadFilter()
    f.type = 'peaking'
    f.frequency.value = PEQ_DEFAULT_FREQUENCIES[i] ?? 1000
    f.Q.value = 1
    f.gain.value = 0
    return f
  })

  const panner = context.createStereoPanner()
  panner.pan.value = 0
  const splitter = context.createChannelSplitter(2)
  const merger = context.createChannelMerger(2)
  const rightDelay = context.createDelay(0.05)
  rightDelay.delayTime.value = 0

  // Surround (mid/side width matrix): L' = a*L + b*R, R' = b*L + a*R with a = (1+w)/2, b = (1-w)/2
  const surroundSplitter = context.createChannelSplitter(2)
  const sLL = context.createGain()
  const sLR = context.createGain()
  const sRL = context.createGain()
  const sRR = context.createGain()
  sLL.gain.value = 1
  sRR.gain.value = 1
  sLR.gain.value = 0
  sRL.gain.value = 0
  const surroundMerger = context.createChannelMerger(2)

  // Crossfeed matrix: own channel at unity + low-passed opposite channel
  const crossfeedSplitter = context.createChannelSplitter(2)
  const cfLL = context.createGain()
  const cfRR = context.createGain()
  cfLL.gain.value = 1
  cfRR.gain.value = 1
  const cfLRFilter = context.createBiquadFilter()
  const cfRLFilter = context.createBiquadFilter()
  for (const f of [cfLRFilter, cfRLFilter]) {
    f.type = 'lowpass'
    f.frequency.value = CROSSFEED_LOWPASS_HZ
    f.Q.value = 0.7
  }
  const cfLRGain = context.createGain()
  const cfRLGain = context.createGain()
  cfLRGain.gain.value = 0
  cfRLGain.gain.value = 0
  const crossfeedMerger = context.createChannelMerger(2)

  // Loudness contour shelves (transparent at 0 dB)
  const loudnessLow = context.createBiquadFilter()
  loudnessLow.type = 'lowshelf'
  loudnessLow.frequency.value = 120
  loudnessLow.gain.value = 0
  const loudnessHigh = context.createBiquadFilter()
  loudnessHigh.type = 'highshelf'
  loudnessHigh.frequency.value = 8000
  loudnessHigh.gain.value = 0
  const hiResShelf = context.createBiquadFilter()
  hiResShelf.type = 'highshelf'
  hiResShelf.frequency.value = 12_000
  hiResShelf.gain.value = 0

  // SBC conditioning: 15-band pre-EQ + HF crest-control compressor (band-split) + headroom trim
  const sbcBands = Array.from({ length: EQ_BAND_FREQUENCIES.length }, (_, i) => {
    const f = context.createBiquadFilter()
    f.type = 'peaking'
    f.frequency.value = EQ_BAND_FREQUENCIES[i]
    f.Q.value = 1.2
    f.gain.value = 0
    return f
  })
  const sbcLow = context.createBiquadFilter()
  sbcLow.type = 'lowpass'
  sbcLow.frequency.value = 11025
  sbcLow.Q.value = 0.5
  const sbcHigh = context.createBiquadFilter()
  sbcHigh.type = 'highpass'
  sbcHigh.frequency.value = 11025
  sbcHigh.Q.value = 0.5
  const sbcComp = context.createDynamicsCompressor()
  sbcComp.threshold.value = SBC.CREST_THRESHOLD_DB
  sbcComp.knee.value = SBC.CREST_KNEE_DB
  sbcComp.ratio.value = SBC.CREST_RATIO
  sbcComp.attack.value = SBC.CREST_ATTACK_MS / 1000
  sbcComp.release.value = SBC.CREST_RELEASE_MS / 1000
  const sbcSum = context.createGain()
  sbcSum.gain.value = 1

  const dry = context.createGain()
  dry.gain.value = 1
  const convolver = context.createConvolver()
  convolver.normalize = true
  const wet = context.createGain()
  wet.gain.value = 0
  const mixBus = context.createGain()
  mixBus.gain.value = 1

  const tubeWarmth = context.createWaveShaper()
  tubeWarmth.curve = generateTubeWarmthCurve(0)
  tubeWarmth.oversample = '2x'
  const exciter = context.createWaveShaper()
  exciter.curve = generateExciterCurve(0)
  exciter.oversample = '2x'

  const hdrDynamics = context.createDynamicsCompressor()
  hdrDynamics.threshold.value = 0
  hdrDynamics.knee.value = 0
  hdrDynamics.ratio.value = 1
  hdrDynamics.attack.value = 0.003
  hdrDynamics.release.value = 0.25

  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = -2
  limiter.knee.value = 0
  limiter.ratio.value = 12
  limiter.attack.value = 0.003
  limiter.release.value = 0.25

  const master = context.createGain()
  master.gain.value = 1
  const analyser = context.createAnalyser()
  analyser.fftSize = 2048
  analyser.smoothingTimeConstant = 0.6

  // preamp -> bands -> bass -> bassCut -> dbfb -> PEQ -> panner
  preamp.connect(bands[0])
  for (let i = 0; i < bands.length - 1; i++) bands[i].connect(bands[i + 1])
  bands[bands.length - 1].connect(bass)
  bass.connect(bassCut)
  bassCut.connect(dbfbShelf)
  dbfbShelf.connect(peqBands[0])
  for (let i = 0; i < peqBands.length - 1; i++) peqBands[i].connect(peqBands[i + 1])
  peqBands[peqBands.length - 1].connect(panner)

  // spatial Haas delay
  panner.connect(splitter)
  splitter.connect(merger, 0, 0)
  splitter.connect(rightDelay, 1)
  rightDelay.connect(merger, 0, 1)

  // surround matrix
  merger.connect(surroundSplitter)
  surroundSplitter.connect(sLL, 0)
  surroundSplitter.connect(sLR, 0)
  surroundSplitter.connect(sRL, 1)
  surroundSplitter.connect(sRR, 1)
  sLL.connect(surroundMerger, 0, 0)
  sLR.connect(surroundMerger, 0, 1)
  sRL.connect(surroundMerger, 0, 0)
  sRR.connect(surroundMerger, 0, 1)

  // crossfeed matrix
  surroundMerger.connect(crossfeedSplitter)
  crossfeedSplitter.connect(cfLL, 0)
  crossfeedSplitter.connect(cfLRFilter, 0)
  crossfeedSplitter.connect(cfRLFilter, 1)
  crossfeedSplitter.connect(cfRR, 1)
  cfLL.connect(crossfeedMerger, 0, 0)
  cfLRFilter.connect(cfLRGain)
  cfLRGain.connect(crossfeedMerger, 0, 1)
  cfRLFilter.connect(cfRLGain)
  cfRLGain.connect(crossfeedMerger, 0, 0)
  cfRR.connect(crossfeedMerger, 0, 1)

  // loudness -> hi-res shelf -> dry/wet reverb
  crossfeedMerger.connect(loudnessLow)
  loudnessLow.connect(loudnessHigh)
  loudnessHigh.connect(hiResShelf)
  sbcBands[sbcBands.length - 1].connect(dry)
  sbcBands[sbcBands.length - 1].connect(convolver)
  convolver.connect(wet)
  dry.connect(mixBus)
  wet.connect(mixBus)

  // Hi-Res shelf -> SBC conditioning bands -> dry/wet reverb
  hiResShelf.connect(sbcBands[0])
  for (let i = 0; i < sbcBands.length - 1; i++) sbcBands[i].connect(sbcBands[i + 1])

  // post chain: mixBus -> (SBC band-split or direct) -> tubeWarmth -> exciter ...
  // SBC routing is installed by applySbcRouting() below.
  tubeWarmth.connect(exciter)
  exciter.connect(hdrDynamics)
  hdrDynamics.connect(limiter)
  limiter.connect(master)
  master.connect(analyser)
  analyser.connect(context.destination)

  // LFO for 8D panning
  const lfo = context.createOscillator()
  lfo.type = 'sine'
  lfo.frequency.value = 0.125
  const lfoGain = context.createGain()
  lfoGain.gain.value = 0
  lfo.connect(lfoGain)
  lfoGain.connect(panner.pan)
  lfo.start()

  return {
    context,
    sources: new Map(),
    preamp,
    bands,
    bass,
    bassCut,
    dbfbShelf,
    peqBands,
    panner,
    splitter,
    merger,
    rightDelay,
    surroundSplitter,
    sLL,
    sLR,
    sRL,
    sRR,
    surroundMerger,
    crossfeedSplitter,
    cfLL,
    cfRR,
    cfLRFilter,
    cfRLFilter,
    cfLRGain,
    cfRLGain,
    crossfeedMerger,
    loudnessLow,
    loudnessHigh,
    hiResShelf,
    sbcBands,
    sbcLow,
    sbcHigh,
    sbcComp,
    sbcSum,
    sbcActive: null,
    dry,
    convolver,
    wet,
    mixBus,
    tubeWarmth,
    exciter,
    hdrDynamics,
    limiter,
    master,
    analyser,
    lfo,
    lfoGain,
    lastReverbKey: ''
  }
}

function attachElement(g: DspGraph, element: HTMLAudioElement): void {
  if (g.sources.has(element)) return
  try {
    const source = g.context.createMediaElementSource(element)
    g.sources.set(element, source)
    source.connect(g.preamp)
  } catch (error) {
    console.warn('[DspChain] Could not attach element to Web Audio graph:', error)
  }
}

/**
 * Creates (once) the DSP graph and attaches both audio elements of the engine.
 * Must be called after the engine exists and before playback starts.
 */
export function initDspGraph(engine: PlayerEngine, settings: SettingsMap | null): DspGraph {
  if (graph && attachedEngine === engine) {
    for (const el of engine.elements) attachElement(graph, el)
    if (settings) applyDspSettings(settings)
    return graph
  }
  const context = new AudioContext({ latencyHint: 'interactive' })
  graph = buildGraph(context)
  attachedEngine = engine
  for (const el of engine.elements) attachElement(graph, el)
  if (settings) applyDspSettings(settings)
  else applyDspSettings({} as SettingsMap)
  startSkipSilenceMonitor(engine)
  return graph
}

function applyPanning(g: DspGraph, cfg: DspConfig): void {
  const now = g.context.currentTime
  if (cfg.panning8d.enabled) {
    g.lfo.frequency.setTargetAtTime(cfg.panning8d.speedHz, now, 0.05)
    g.lfoGain.gain.setTargetAtTime(cfg.panning8d.depth, now, 0.05)
  } else {
    g.lfoGain.gain.setTargetAtTime(0, now, 0.05)
    g.panner.pan.setTargetAtTime(0, now, 0.05)
  }
}

function applyReverb(g: DspGraph, cfg: DspConfig): void {
  const now = g.context.currentTime
  if (!cfg.reverb.enabled) {
    g.wet.gain.setTargetAtTime(0, now, 0.05)
    g.dry.gain.setTargetAtTime(1, now, 0.05)
    return
  }
  const key = `${cfg.reverb.roomSize.toFixed(3)}:${cfg.reverb.damping.toFixed(3)}`
  if (g.lastReverbKey !== key) {
    const ir = generateImpulseResponse(g.context.sampleRate, cfg.reverb.roomSize, cfg.reverb.damping)
    const buffer = g.context.createBuffer(2, ir.length, g.context.sampleRate)
    buffer.copyToChannel(ir.left, 0)
    buffer.copyToChannel(ir.right, 1)
    g.convolver.buffer = buffer
    g.lastReverbKey = key
  }
  g.dry.gain.setTargetAtTime(1 - cfg.reverb.mix * 0.4, now, 0.05)
  g.wet.gain.setTargetAtTime(cfg.reverb.mix, now, 0.05)
}

function applySurround(g: DspGraph, cfg: DspConfig): void {
  const now = g.context.currentTime
  const w = cfg.surround.width
  const a = Math.min(1.5, Math.max(0, 0.5 * (1 + w)))
  const b = Math.max(-0.5, Math.min(0.5, 0.5 * (1 - w)))
  g.sLL.gain.setTargetAtTime(a, now, 0.03)
  g.sRR.gain.setTargetAtTime(a, now, 0.03)
  g.sLR.gain.setTargetAtTime(b, now, 0.03)
  g.sRL.gain.setTargetAtTime(b, now, 0.03)
}

function applyCrossfeed(g: DspGraph, cfg: DspConfig): void {
  const now = g.context.currentTime
  const amount = cfg.crossfeedEnabled ? Math.min(1, Math.max(0, cfg.crossfeedStrength)) * CROSSFEED_MAX_GAIN : 0
  g.cfLL.gain.setTargetAtTime(1, now, 0.03)
  g.cfRR.gain.setTargetAtTime(1, now, 0.03)
  g.cfLRGain.gain.setTargetAtTime(amount, now, 0.03)
  g.cfRLGain.gain.setTargetAtTime(amount, now, 0.03)
  g.cfLRFilter.frequency.setTargetAtTime(CROSSFEED_LOWPASS_HZ, now, 0.03)
  g.cfRLFilter.frequency.setTargetAtTime(CROSSFEED_LOWPASS_HZ, now, 0.03)
}

function applyLoudness(g: DspGraph, cfg: DspConfig): void {
  const now = g.context.currentTime
  g.loudnessLow.gain.setTargetAtTime(cfg.loudness.enabled ? cfg.loudness.lowDb : 0, now, 0.05)
  g.loudnessHigh.gain.setTargetAtTime(cfg.loudness.enabled ? cfg.loudness.highDb : 0, now, 0.05)
  const airScale = cfg.sbc.enabled ? SBC.AIR_SCALE_SILK : 1
  g.hiResShelf.gain.setTargetAtTime(cfg.hiRes ? HI_RES_HIGH_SHELF_DB * cfg.device.trebleExtension * airScale : 0, now, 0.05)
}

/** Connects mixBus -> tubeWarmth either directly or through the SBC band-split/compressor. */
function applySbcRouting(g: DspGraph, enabled: boolean): void {
  if (g.sbcActive === enabled) return
  g.sbcActive = enabled
  try {
    g.mixBus.disconnect()
  } catch {
    // ignore
  }
  for (const node of [g.sbcLow, g.sbcHigh, g.sbcComp, g.sbcSum]) {
    try {
      node.disconnect()
    } catch {
      // ignore
    }
  }
  if (enabled) {
    g.mixBus.connect(g.sbcLow)
    g.sbcLow.connect(g.sbcSum)
    g.mixBus.connect(g.sbcHigh)
    g.sbcHigh.connect(g.sbcComp)
    g.sbcComp.connect(g.sbcSum)
    g.sbcSum.connect(g.tubeWarmth)
  } else {
    g.mixBus.connect(g.tubeWarmth)
  }
}

function applyHdrDynamics(g: DspGraph, cfg: DspConfig): void {
  const now = g.context.currentTime
  if (!cfg.hdrDynamics.enabled) {
    g.hdrDynamics.threshold.setTargetAtTime(0, now, 0.02)
    g.hdrDynamics.knee.setTargetAtTime(0, now, 0.02)
    g.hdrDynamics.ratio.setTargetAtTime(1, now, 0.02)
    return
  }
  if (cfg.hdrDynamics.mode === 'Pure') {
    g.hdrDynamics.threshold.setTargetAtTime(-20, now, 0.02)
    g.hdrDynamics.knee.setTargetAtTime(6, now, 0.02)
    g.hdrDynamics.ratio.setTargetAtTime(2.2, now, 0.02)
    g.hdrDynamics.attack.setTargetAtTime(0.01, now, 0.02)
    g.hdrDynamics.release.setTargetAtTime(0.25, now, 0.02)
  } else {
    g.hdrDynamics.threshold.setTargetAtTime(-26, now, 0.02)
    g.hdrDynamics.knee.setTargetAtTime(12, now, 0.02)
    g.hdrDynamics.ratio.setTargetAtTime(3.2, now, 0.02)
    g.hdrDynamics.attack.setTargetAtTime(0.02, now, 0.02)
    g.hdrDynamics.release.setTargetAtTime(0.3, now, 0.02)
  }
}

export function applyDspSettings(settings: SettingsMap): DspConfig | null {
  const cfg = dspConfigFromSettings(settings)
  currentConfig = cfg
  if (!graph) return cfg
  const g = graph
  const now = g.context.currentTime
  if (g.context.state === 'suspended') void g.context.resume().catch(() => undefined)

  g.preamp.gain.setTargetAtTime(dbToGain(cfg.preampDb), now, 0.02)
  g.master.gain.setTargetAtTime(dbToGain(cfg.masterDb), now, 0.02)
  g.bands.forEach((filter, i) => {
    filter.frequency.setTargetAtTime(EQ_BAND_FREQUENCIES[i], now, 0.02)
    filter.Q.setTargetAtTime(EQ_BAND_Q, now, 0.02)
    filter.gain.setTargetAtTime(cfg.eqEnabled ? cfg.bandGains[i] : 0, now, 0.02)
  })
  g.bass.frequency.setTargetAtTime(cfg.bass.frequencyHz, now, 0.03)
  g.bass.gain.setTargetAtTime(cfg.bass.enabled ? cfg.bass.gainDb : 0, now, 0.03)
  g.bassCut.frequency.setTargetAtTime(Math.max(20, cfg.bass.frequencyHz * 0.75), now, 0.03)
  g.bassCut.gain.setTargetAtTime(cfg.bass.enabled ? -cfg.bass.cutDb : 0, now, 0.03)
  g.dbfbShelf.gain.setTargetAtTime(cfg.dbfb.gainDb, now, 0.03)
  g.peqBands.forEach((filter, i) => {
    const band = cfg.peq.bands[i]
    if (!band) return
    filter.frequency.setTargetAtTime(band.frequencyHz, now, 0.02)
    filter.Q.setTargetAtTime(band.q, now, 0.02)
    filter.gain.setTargetAtTime(cfg.peq.enabled && band.enabled ? band.gainDb : 0, now, 0.02)
  })
  g.rightDelay.delayTime.setTargetAtTime(cfg.spatialDelayMs / 1000, now, 0.05)
  g.sbcBands.forEach((filter, i) => {
    filter.frequency.setTargetAtTime(EQ_BAND_FREQUENCIES[i], now, 0.02)
    filter.gain.setTargetAtTime(cfg.sbc.enabled ? (SBC_CONDITIONING_CURVE_DB[i] ?? 0) : 0, now, 0.02)
  })
  const crestCutoff = sbcCrestBandCutoffHz(g.context.sampleRate)
  g.sbcLow.frequency.setTargetAtTime(crestCutoff, now, 0.03)
  g.sbcHigh.frequency.setTargetAtTime(crestCutoff, now, 0.03)
  g.sbcComp.threshold.setTargetAtTime(SBC.CREST_THRESHOLD_DB, now, 0.03)
  g.sbcComp.knee.setTargetAtTime(SBC.CREST_KNEE_DB, now, 0.03)
  g.sbcComp.ratio.setTargetAtTime(SBC.CREST_RATIO, now, 0.03)
  g.sbcComp.attack.setTargetAtTime(SBC.CREST_ATTACK_MS / 1000, now, 0.03)
  g.sbcComp.release.setTargetAtTime(SBC.CREST_RELEASE_MS / 1000, now, 0.03)
  applySbcRouting(g, cfg.sbc.enabled)
  g.mixBus.gain.setTargetAtTime(dbToGain(cfg.sbc.enabled ? cfg.sbc.headroomTrimDb : 0), now, 0.03)
  applyPanning(g, cfg)
  applySurround(g, cfg)
  applyCrossfeed(g, cfg)
  applyLoudness(g, cfg)
  applyReverb(g, cfg)
  g.tubeWarmth.curve = generateTubeWarmthCurve(cfg.tubeWarmth.enabled ? cfg.tubeWarmth.intensity : 0)
  g.exciter.curve = generateExciterCurve(cfg.exciter.enabled ? cfg.exciter.intensity : 0)
  applyHdrDynamics(g, cfg)
  return cfg
}

/** Current RMS level (0..1) from the analyser, or null when no graph exists. */
export function getDspRms(): number | null {
  if (!graph) return null
  const buf = new Float32Array(graph.analyser.fftSize)
  graph.analyser.getFloatTimeDomainData(buf)
  let sum = 0
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
  return Math.sqrt(sum / buf.length)
}

/**
 * Lightweight skip-silence monitor: when the analyser reports near-silence for ~800 ms while
 * playing, jumps ahead by 300 ms. Disabled in bit-perfect mode and when the setting is off.
 */
function startSkipSilenceMonitor(engine: PlayerEngine): void {
  if (skipSilenceTimer) clearInterval(skipSilenceTimer)
  skipSilenceState = { silentMs: 0, lastAt: 0, skippedMs: 0 }
  skipSilenceTimer = setInterval(() => {
    const cfg = currentConfig
    if (!cfg || !cfg.skipSilence) {
      skipSilenceState.silentMs = 0
      return
    }
    if (engine.paused) {
      skipSilenceState.silentMs = 0
      return
    }
    const rms = getDspRms()
    if (rms == null) return
    const now = Date.now()
    const elapsed = skipSilenceState.lastAt > 0 ? Math.min(now - skipSilenceState.lastAt, 500) : 100
    skipSilenceState.lastAt = now
    const duration = engine.durationMs
    const pos = engine.positionMs
    if (duration > 0 && pos > duration - 800) return
    if (rms < 0.0035) {
      skipSilenceState.silentMs += elapsed
      if (skipSilenceState.silentMs >= 800 && skipSilenceState.skippedMs < 60_000) {
        engine.seekMs(pos + 300)
        skipSilenceState.skippedMs += 300
        skipSilenceState.silentMs = 0
      }
    } else {
      skipSilenceState.silentMs = 0
    }
  }, 100)
}
