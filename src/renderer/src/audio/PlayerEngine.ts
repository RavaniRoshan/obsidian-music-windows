/**
 * Audio engine: two HTMLAudioElements (active + standby) so tracks can crossfade.
 * The Web Audio DSP graph (M7) attaches a MediaElementSourceNode to both elements.
 */

export type EngineEvent = 'timeupdate' | 'durationchange' | 'ended' | 'playing' | 'pause' | 'waiting' | 'error' | 'volumechange' | 'loadedmetadata'

type Listener = () => void

const FORWARDED_EVENTS: EngineEvent[] = ['timeupdate', 'durationchange', 'ended', 'playing', 'pause', 'waiting', 'error', 'volumechange', 'loadedmetadata']

export class PlayerEngine {
  readonly elements: [HTMLAudioElement, HTMLAudioElement]
  private activeIndex = 0
  private listeners: Map<EngineEvent, Set<Listener>> = new Map()
  private volumeLevel = 1
  private mutedFlag = false
  private fading = false

  constructor() {
    this.elements = [this.createAudio('obsidian-audio', 'obsidian-audio'), this.createAudio('obsidian-audio-standby', 'obsidian-audio-standby')]
    this.elements.forEach((el) => {
      for (const evt of FORWARDED_EVENTS) {
        el.addEventListener(evt, () => {
          if (el !== this.audio) return
          this.emit(evt)
        })
      }
    })
  }

  private createAudio(id: string, role: string): HTMLAudioElement {
    const a = new Audio()
    a.id = id
    a.dataset.role = role
    a.style.display = 'none'
    if (typeof document !== 'undefined' && document.body) document.body.appendChild(a)
    a.preload = 'auto'
    a.crossOrigin = 'anonymous'
    a.preservesPitch = true
    a.volume = 1
    return a
  }

  /** The element currently producing sound. */
  get audio(): HTMLAudioElement {
    return this.elements[this.activeIndex]
  }

  /** The other element, used to preload and fade in the next track. */
  get standbyAudio(): HTMLAudioElement {
    return this.elements[1 - this.activeIndex]
  }

  get isCrossfading(): boolean {
    return this.fading
  }

  get activeElementIndex(): number {
    return this.activeIndex
  }

  on(event: EngineEvent, listener: Listener): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
    }
  }

  private emit(event: EngineEvent): void {
    this.listeners.get(event)?.forEach((listener) => {
      try {
        listener()
      } catch {
        // listeners must not break playback
      }
    })
  }

  load(url: string): void {
    const standby = this.standbyAudio
    standby.pause()
    standby.removeAttribute('src')
    standby.load()
    const a = this.audio
    a.src = url
    a.volume = this.volumeLevel
    a.muted = this.mutedFlag
    a.load()
  }

  unload(): void {
    for (const el of this.elements) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
  }

  /** Loads the next track into the standby element (volume 0) so it can be faded in. */
  prepareStandby(url: string): void {
    const standby = this.standbyAudio
    standby.src = url
    standby.volume = 0
    standby.muted = this.mutedFlag
    standby.load()
  }

  cancelStandby(): void {
    if (this.fading) return
    const standby = this.standbyAudio
    standby.pause()
    standby.removeAttribute('src')
    standby.load()
  }

  /**
   * Crossfades from the active element to the prepared standby element over `fadeMs`,
   * then makes the standby the active element and releases the old one.
   */
  async fadeToStandby(
    fadeMs: number,
    options: { equalPower?: boolean; incomingRate?: number; cueMs?: number } = {}
  ): Promise<boolean> {
    if (this.fading) return false
    const from = this.audio
    const to = this.standbyAudio
    if (!to.src) return false
    this.fading = true
    try {
      to.volume = 0
      if (options.incomingRate && Number.isFinite(options.incomingRate)) {
        to.playbackRate = Math.min(2, Math.max(0.5, options.incomingRate))
      }
      await to.play()
      if (options.cueMs && options.cueMs > 0 && Number.isFinite(to.duration) && to.duration > options.cueMs / 1000) {
        try {
          to.currentTime = options.cueMs / 1000
        } catch {
          // ignore: cue is best effort
        }
      }
      const steps = Math.max(1, Math.round(fadeMs / 50))
      const stepMs = Math.max(10, fadeMs / steps)
      const target = this.volumeLevel
      const fromStart = from.volume
      for (let i = 1; i <= steps; i++) {
        await new Promise((resolve) => setTimeout(resolve, stepMs))
        const t = i / steps
        if (options.equalPower) {
          from.volume = Math.max(0, fromStart * Math.cos((t * Math.PI) / 2))
          to.volume = Math.min(target, target * Math.sin((t * Math.PI) / 2))
        } else {
          from.volume = Math.max(0, fromStart * (1 - t))
          to.volume = Math.min(target, target * t)
        }
      }
      from.pause()
      from.removeAttribute('src')
      from.load()
      from.volume = target
      this.activeIndex = 1 - this.activeIndex
      to.volume = target
      to.playbackRate = 1
      return true
    } catch {
      return false
    } finally {
      this.fading = false
    }
  }

  async play(): Promise<void> {
    await this.audio.play()
  }

  pause(): void {
    this.audio.pause()
  }

  seekMs(ms: number): void {
    const sec = Math.max(0, ms / 1000)
    if (Number.isFinite(sec)) this.audio.currentTime = sec
  }

  get positionMs(): number {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime * 1000 : 0
  }

  get durationMs(): number {
    return Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : 0
  }

  get paused(): boolean {
    return this.audio.paused
  }

  setVolume(volume: number): void {
    const v = Math.min(1, Math.max(0, volume))
    this.volumeLevel = v
    if (!this.fading) {
      this.audio.volume = v
      this.standbyAudio.volume = 0
    }
  }

  setMuted(muted: boolean): void {
    this.mutedFlag = muted
    this.audio.muted = muted
    this.standbyAudio.muted = muted
  }

  setRate(rate: number): void {
    for (const el of this.elements) el.playbackRate = rate
  }

  get errorCode(): number | null {
    return this.audio.error ? this.audio.error.code : null
  }

  getErrorCodeOf(element: HTMLAudioElement): number | null {
    return element.error ? element.error.code : null
  }
}
