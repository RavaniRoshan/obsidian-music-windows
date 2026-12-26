import { create } from 'zustand'
import type { ResolvedStream, Track } from '@shared/types'
import { buildShuffledQueue, canContinueWithRadio, sessionSeed, type QueueSourceType } from '@shared/queue'
import { planAutomixTransition } from '@shared/automix'
import { api } from '../api/obsidian'
import { PlayerEngine } from '../audio/PlayerEngine'
import { useAppStore } from './appStore'

const engine = new PlayerEngine()

const HISTORY_THRESHOLD_MS = 20_000
const STORAGE_KEY = 'obsidian.playerCheckpoint.v2'
const VOLUME_KEY = 'obsidian.volume.v1'
const CROSSFADE_PREPARE_LEAD_MS = 15_000

export type RepeatMode = 'off' | 'all' | 'one'

export interface SetQueueOptions {
  sourceType?: QueueSourceType
  sourceId?: string | null
}

interface PlayerStore {
  queue: Track[]
  originalQueue: Track[]
  index: number
  sourceType: QueueSourceType
  sourceId: string | null
  cycle: number
  sessionNonce: number
  currentTrack: Track | null
  stream: ResolvedStream | null
  isPlaying: boolean
  isLoading: boolean
  positionMs: number
  durationMs: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  error: string | null
  fullPlayerOpen: boolean
  queueOpen: boolean
  lyricsOpen: boolean
  playbackSpeed: number
  historyRecorded: boolean
  crossfadeActive: boolean
  canvasUrl: string | null
  sleepTimerActive: boolean
  sleepTimerRemainingMs: number
  sleepTimerEndOfTrack: boolean

  setQueue: (tracks: Track[], startIndex?: number, options?: SetQueueOptions) => Promise<void>
  jumpTo: (index: number) => Promise<void>
  playTrack: (track: Track) => Promise<void>
  togglePlay: () => Promise<void>
  next: (auto?: boolean) => Promise<void>
  previous: () => Promise<void>
  seek: (ms: number) => void
  setPlaybackSpeed: (speed: number) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  addToQueue: (track: Track) => void
  playNext: (track: Track) => void
  removeFromQueue: (index: number) => void
  moveQueueItem: (from: number, to: number) => void
  toggleFullPlayer: (open?: boolean) => void
  toggleQueue: (open?: boolean) => void
  toggleLyrics: (open?: boolean) => void
  clearError: () => void
  refreshCanvas: () => Promise<void>
  startSleepTimer: (durationMs: number) => void
  startSleepTimerEndOfTrack: () => void
  cancelSleepTimer: () => void
  restore: () => Promise<void>
}

let loadSeq = 0
let playedMs = 0
let lastTickAt = 0
let pendingResumeMs = 0
let lastPersistAt = 0
let preparedNext: { index: number; stream: ResolvedStream; track: Track } | null = null
let preparingNextIndex: number | null = null
let crossfadeInProgress = false
let radioFetching = false
let sleepTimerHandle: ReturnType<typeof setInterval> | null = null
let sleepTimerEndsAt = 0

function releasePreparedNext(): void {
  if (preparedNext) {
    const token = preparedNext.stream.token
    preparedNext = null
    void api.stream.release(token).catch(() => undefined)
  }
  preparingNextIndex = null
}

function loadCheckpoint(): {
  queue: Track[]
  originalQueue?: Track[]
  index: number
  positionMs: number
  shuffle: boolean
  repeat: RepeatMode
  sourceType?: QueueSourceType
  sourceId?: string | null
  cycle?: number
  sessionNonce?: number
} | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem('obsidian.playerCheckpoint.v1')
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!Array.isArray(data.queue) || data.queue.length === 0) return null
    return {
      queue: data.queue as Track[],
      originalQueue: Array.isArray(data.originalQueue) ? (data.originalQueue as Track[]) : undefined,
      index: typeof data.index === 'number' ? Math.min(Math.max(0, data.index), data.queue.length - 1) : 0,
      positionMs: typeof data.positionMs === 'number' ? data.positionMs : 0,
      shuffle: data.shuffle === true,
      repeat: data.repeat === 'all' || data.repeat === 'one' ? data.repeat : 'off',
      sourceType: typeof data.sourceType === 'string' ? (data.sourceType as QueueSourceType) : 'PLAYLIST',
      sourceId: typeof data.sourceId === 'string' ? data.sourceId : null,
      cycle: typeof data.cycle === 'number' ? data.cycle : 0,
      sessionNonce: typeof data.sessionNonce === 'number' ? data.sessionNonce : 0
    }
  } catch {
    return null
  }
}

function persistCheckpoint(state: PlayerStore): void {
  const now = Date.now()
  if (now - lastPersistAt < 400 && state.isPlaying) return
  lastPersistAt = now
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        queue: state.queue,
        originalQueue: state.originalQueue,
        index: state.index,
        positionMs: state.positionMs,
        shuffle: state.shuffle,
        repeat: state.repeat,
        sourceType: state.sourceType,
        sourceId: state.sourceId,
        cycle: state.cycle,
        sessionNonce: state.sessionNonce
      })
    )
  } catch {
    // ignore quota errors
  }
}

function crossfadeEnabled(): boolean {
  const settings = useAppStore.getState().settings
  if (!settings) return true
  if (settings.reduced_effects) return false
  return settings.crossfade_enabled !== false || settings.automix_enabled === true
}

function crossfadeDurationMs(): number {
  const settings = useAppStore.getState().settings
  const sec = Math.min(12, Math.max(1, settings?.crossfade_duration ?? 5))
  return sec * 1000
}

interface CrossfadePlan {
  fadeMs: number
  equalPower: boolean
  incomingRate: number
  cueMs: number
}

/**
 * Transition plan for the crossfade:
 * - AutoMix on  → AutoMix transition plan (equal-power curve, cue, tempo match when beat grids allow)
 * - AutoMix off → the plain crossfade setting (linear curve)
 */
function crossfadePlanFor(state: PlayerStore): CrossfadePlan {
  const settings = useAppStore.getState().settings
  if (settings?.automix_enabled === true) {
    const plan = planAutomixTransition({
      durationMs: state.durationMs,
      positionMs: state.positionMs,
      currentTrackId: state.currentTrack?.videoId ?? null,
      nextTrackId: preparedNext?.track.videoId ?? null,
      analysisEnabled: settings.automix_analysis_enabled !== false,
      customTransitionSec: settings.automix_transition_time ?? 8
    })
    return {
      fadeMs: plan.fadeDurationMs,
      equalPower: true,
      incomingRate: plan.incomingPlaybackRate,
      cueMs: plan.incomingCueTimeMs
    }
  }
  return { fadeMs: crossfadeDurationMs(), equalPower: false, incomingRate: 1, cueMs: 0 }
}

export const usePlayerStore = create<PlayerStore>((set, get) => {
  const persist = (): void => persistCheckpoint(get())

  const loadIndex = async (index: number, startAtMs: number = 0): Promise<void> => {
    const state = get()
    const track = state.queue[index]
    if (!track) {
      set({ isPlaying: false, isLoading: false, currentTrack: null, stream: null })
      return
    }
    releasePreparedNext()
    const seq = ++loadSeq
    const previousToken = state.stream?.token ?? null
    set({
      index,
      currentTrack: track,
      isLoading: true,
      isPlaying: false,
      error: null,
      stream: null,
      positionMs: startAtMs,
      durationMs: (track.durationSec ?? 0) * 1000,
      historyRecorded: false,
      crossfadeActive: false
    })
    void refreshCanvasForTrack(track)
    playedMs = 0
    lastTickAt = 0
    pendingResumeMs = startAtMs
    try {
      const resolved = await api.stream.resolve(track)
      if (seq !== loadSeq) {
        void api.stream.release(resolved.token).catch(() => undefined)
        return
      }
      engine.load(resolved.proxyUrl)
      engine.setVolume(get().volume)
      engine.setMuted(get().muted)
      engine.setRate(get().playbackSpeed)
      set({ stream: resolved })
      if (previousToken) void api.stream.release(previousToken).catch(() => undefined)
    } catch (error) {
      if (seq !== loadSeq) return
      const message = error instanceof Error ? error.message : String(error)
      set({ isLoading: false, isPlaying: false, error: message })
      return
    }
    try {
      await engine.play()
      if (seq === loadSeq) set({ isPlaying: true, isLoading: false })
    } catch (error) {
      if (seq !== loadSeq) return
      const message = error instanceof Error ? error.message : String(error)
      if (!/interrupted by a new load request|AbortError/i.test(message)) {
        set({ isPlaying: false, isLoading: false, error: message })
      }
    }
    persist()
  }

  const regenerateShuffleCycle = (sourceType: QueueSourceType, sourceId: string | null, nonce: number, cycle: number, originalQueue: Track[]): { queue: Track[]; index: number } => {
    const baseSeed = sessionSeed(sourceType, sourceId, originalQueue.map((t) => t.videoId), nonce)
    const seed = (baseSeed + Math.imul(cycle, 2654435761)) >>> 0
    return buildShuffledQueue(originalQueue, 0, seed, (t) => `${t.videoId}`)
  }

  return {
    queue: [],
    originalQueue: [],
    index: -1,
    sourceType: 'PLAYLIST',
    sourceId: null,
    cycle: 0,
    sessionNonce: 0,
    currentTrack: null,
    stream: null,
    isPlaying: false,
    isLoading: false,
    positionMs: 0,
    durationMs: 0,
    volume: 1,
    muted: false,
    shuffle: false,
    repeat: 'off',
    error: null,
    fullPlayerOpen: false,
    queueOpen: false,
    lyricsOpen: false,
    playbackSpeed: 1,
    historyRecorded: false,
    crossfadeActive: false,
    canvasUrl: null,
    sleepTimerActive: false,
    sleepTimerRemainingMs: 0,
    sleepTimerEndOfTrack: false,

    setQueue: async (tracks: Track[], startIndex: number = 0, options: SetQueueOptions = {}): Promise<void> => {
      if (tracks.length === 0) return
      const clamped = Math.min(Math.max(0, startIndex), tracks.length - 1)
      const state = get()
      const shuffle = state.shuffle
      const sourceType: QueueSourceType = options.sourceType ?? 'PLAYLIST'
      const sourceId = options.sourceId ?? null
      const nonce = Math.floor(Math.random() * 0x7fffffff)
      let queue = tracks.slice()
      let playIndex = clamped
      if (shuffle) {
        const seed = sessionSeed(sourceType, sourceId, tracks.map((t) => t.videoId), nonce)
        const built = buildShuffledQueue(tracks, clamped, seed, (t) => `${t.videoId}`)
        queue = built.queue
        playIndex = built.index
      }
      set({
        queue,
        originalQueue: tracks.slice(),
        index: playIndex,
        sourceType,
        sourceId,
        cycle: 0,
        sessionNonce: nonce
      })
      await loadIndex(playIndex, 0)
    },

    jumpTo: async (index: number): Promise<void> => {
      if (index < 0 || index >= get().queue.length) return
      await loadIndex(index, 0)
    },

    playTrack: async (track: Track): Promise<void> => {
      await get().setQueue([track], 0, { sourceType: 'SINGLE_TRACK', sourceId: track.videoId })
    },

    togglePlay: async (): Promise<void> => {
      const state = get()
      if (!state.currentTrack) return
      if (!state.stream) {
        if (state.index >= 0) await loadIndex(state.index, state.positionMs)
        return
      }
      if (state.isPlaying) {
        engine.pause()
        set({ isPlaying: false })
      } else {
        try {
          await engine.play()
          set({ isPlaying: true, error: null })
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) })
        }
      }
      persist()
    },

    next: async (auto: boolean = false): Promise<void> => {
      const state = get()
      if (state.queue.length === 0) return
      if (auto && state.repeat === 'one') {
        engine.seekMs(0)
        try {
          await engine.play()
          set({ isPlaying: true, positionMs: 0 })
        } catch {
          // ignore
        }
        return
      }

      const atEnd = state.index >= state.queue.length - 1
      if (!atEnd) {
        await loadIndex(state.index + 1, 0)
        return
      }

      if (state.repeat === 'all') {
        if (state.shuffle && state.queue.length > 1) {
          const cycle = state.cycle + 1
          const built = regenerateShuffleCycle(state.sourceType, state.sourceId, state.sessionNonce, cycle, state.originalQueue)
          set({ cycle, queue: built.queue })
          await loadIndex(built.index, 0)
        } else {
          await loadIndex(0, 0)
        }
        return
      }

      // Continuous sessions (search results, home feed, single track) keep going by appending
      // YouTube Music's "up next" radio tracks, like the Android app does.
      if (canContinueWithRadio(state.sourceType) && !radioFetching) {
        const last = state.queue[state.queue.length - 1]
        if (last) {
          radioFetching = true
          try {
            const more = await api.yt.upNext(last.videoId, 20)
            const known = new Set(state.queue.map((t) => t.videoId))
            const fresh = more.filter((t) => !known.has(t.videoId))
            if (fresh.length > 0) {
              const startIndex = state.queue.length
              set({ queue: [...state.queue, ...fresh], originalQueue: [...state.originalQueue, ...fresh] })
              await loadIndex(startIndex, 0)
              return
            }
          } catch {
            // fall through to stop when radio is unavailable
          } finally {
            radioFetching = false
          }
        }
      }

      engine.pause()
      engine.seekMs(0)
      set({ isPlaying: false, positionMs: 0 })
      persist()
    },

    previous: async (): Promise<void> => {
      const state = get()
      if (state.queue.length === 0) return
      if (state.positionMs > 3000) {
        engine.seekMs(0)
        set({ positionMs: 0 })
        return
      }
      if (state.index > 0) {
        await loadIndex(state.index - 1, 0)
      } else {
        engine.seekMs(0)
        set({ positionMs: 0 })
      }
    },

    seek: (ms: number): void => {
      const state = get()
      const clamped = Math.min(Math.max(0, ms), state.durationMs || ms)
      engine.seekMs(clamped)
      set({ positionMs: clamped })
    },

    setPlaybackSpeed: (speed: number): void => {
      const clamped = Math.min(2, Math.max(0.5, speed))
      engine.setRate(clamped)
      set({ playbackSpeed: clamped })
    },

    setVolume: (v: number): void => {
      const volume = Math.min(1, Math.max(0, v))
      engine.setVolume(volume)
      set({ volume, muted: false })
      try {
        localStorage.setItem(VOLUME_KEY, String(volume))
      } catch {
        // ignore
      }
    },

    toggleMute: (): void => {
      const muted = !get().muted
      engine.setMuted(muted)
      set({ muted })
    },

    toggleShuffle: (): void => {
      const state = get()
      const shuffle = !state.shuffle
      if (state.queue.length === 0) {
        set({ shuffle })
        persist()
        return
      }
      const currentId = state.currentTrack?.videoId ?? null
      let queue: Track[]
      let index = state.index
      if (shuffle) {
        const seed = sessionSeed(state.sourceType, state.sourceId, state.originalQueue.map((t) => t.videoId), state.sessionNonce || Math.floor(Math.random() * 0x7fffffff))
        const startIdx = Math.max(0, state.originalQueue.findIndex((t) => t.videoId === currentId))
        const built = buildShuffledQueue(state.originalQueue, startIdx, seed, (t) => t.videoId)
        queue = built.queue
        index = built.index
      } else {
        queue = state.originalQueue.length > 0 ? state.originalQueue.slice() : state.queue.slice()
        const found = queue.findIndex((t) => t.videoId === currentId)
        index = found >= 0 ? found : Math.min(state.index, queue.length - 1)
      }
      set({ shuffle, queue, index })
      persist()
    },

    cycleRepeat: (): void => {
      const current = get().repeat
      const next: RepeatMode = current === 'off' ? 'all' : current === 'all' ? 'one' : 'off'
      set({ repeat: next })
      persist()
    },

    addToQueue: (track: Track): void => {
      const state = get()
      const queue = [...state.queue, track]
      set({ queue, originalQueue: [...state.originalQueue, track], index: state.index < 0 ? 0 : state.index })
      persist()
    },

    playNext: (track: Track): void => {
      const state = get()
      const insertAt = state.index >= 0 ? state.index + 1 : 0
      const queue = [...state.queue]
      queue.splice(insertAt, 0, track)
      set({ queue, originalQueue: [...state.originalQueue, track] })
      persist()
    },

    removeFromQueue: (index: number): void => {
      const state = get()
      if (index < 0 || index >= state.queue.length) return
      const removed = state.queue[index]
      const wasCurrent = index === state.index
      const queue = state.queue.filter((_, i) => i !== index)
      const originalQueue = state.originalQueue.filter((t, i) => !(t.videoId === removed.videoId && state.originalQueue.findIndex((x) => x.videoId === removed.videoId) === i))
      if (queue.length === 0) {
        releasePreparedNext()
        engine.pause()
        engine.unload()
        set({ queue, originalQueue, index: -1, currentTrack: null, stream: null, isPlaying: false, positionMs: 0, durationMs: 0 })
        persist()
        return
      }
      let newIndex = state.index
      if (index < state.index) newIndex = state.index - 1
      else if (wasCurrent) newIndex = Math.min(index, queue.length - 1)
      set({ queue, originalQueue, index: newIndex })
      if (wasCurrent) {
        void loadIndex(newIndex, 0)
      } else {
        persist()
      }
    },

    moveQueueItem: (from: number, to: number): void => {
      const state = get()
      if (from === to || from < 0 || from >= state.queue.length || to < 0 || to >= state.queue.length) return
      const current = state.currentTrack
      const queue = state.queue.slice()
      const [item] = queue.splice(from, 1)
      queue.splice(to, 0, item)
      const index = current ? queue.findIndex((t) => t.videoId === current.videoId) : state.index
      set({ queue, index: index < 0 ? state.index : index })
      persist()
    },

    toggleFullPlayer: (open?: boolean): void => {
      set({ fullPlayerOpen: open ?? !get().fullPlayerOpen })
    },

    toggleQueue: (open?: boolean): void => {
      set({ queueOpen: open ?? !get().queueOpen })
    },

    toggleLyrics: (open?: boolean): void => {
      set({ lyricsOpen: open ?? !get().lyricsOpen })
    },

    clearError: (): void => {
      set({ error: null })
    },

    refreshCanvas: async (): Promise<void> => {
      await refreshCanvasForTrack(get().currentTrack)
    },

    startSleepTimer: (durationMs: number): void => {
      if (sleepTimerHandle) clearInterval(sleepTimerHandle)
      sleepTimerEndsAt = Date.now() + durationMs
      set({ sleepTimerActive: true, sleepTimerEndOfTrack: false, sleepTimerRemainingMs: durationMs })
      sleepTimerHandle = setInterval(() => {
        const remaining = sleepTimerEndsAt - Date.now()
        if (remaining <= 0) {
          if (sleepTimerHandle) clearInterval(sleepTimerHandle)
          sleepTimerHandle = null
          engine.pause()
          set({ isPlaying: false, sleepTimerActive: false, sleepTimerRemainingMs: 0 })
        } else {
          set({ sleepTimerRemainingMs: remaining })
        }
      }, 250)
    },

    startSleepTimerEndOfTrack: (): void => {
      if (sleepTimerHandle) clearInterval(sleepTimerHandle)
      sleepTimerHandle = null
      sleepTimerEndsAt = 0
      set({ sleepTimerActive: true, sleepTimerEndOfTrack: true, sleepTimerRemainingMs: 0 })
    },

    cancelSleepTimer: (): void => {
      if (sleepTimerHandle) clearInterval(sleepTimerHandle)
      sleepTimerHandle = null
      sleepTimerEndsAt = 0
      set({ sleepTimerActive: false, sleepTimerEndOfTrack: false, sleepTimerRemainingMs: 0 })
    },

    restore: async (): Promise<void> => {
      try {
        const savedVol = localStorage.getItem(VOLUME_KEY)
        if (savedVol != null) {
          const v = Number(savedVol)
          if (Number.isFinite(v)) {
            set({ volume: Math.min(1, Math.max(0, v)) })
            engine.setVolume(v)
          }
        }
      } catch {
        // ignore
      }
      const checkpoint = loadCheckpoint()
      if (!checkpoint) return
      set({
        queue: checkpoint.queue,
        originalQueue: checkpoint.originalQueue ?? checkpoint.queue.slice(),
        index: checkpoint.index,
        sourceType: checkpoint.sourceType ?? 'PLAYLIST',
        sourceId: checkpoint.sourceId ?? null,
        cycle: checkpoint.cycle ?? 0,
        sessionNonce: checkpoint.sessionNonce ?? 0,
        currentTrack: checkpoint.queue[checkpoint.index] ?? null,
        shuffle: checkpoint.shuffle,
        repeat: checkpoint.repeat,
        durationMs: (checkpoint.queue[checkpoint.index]?.durationSec ?? 0) * 1000,
        positionMs: 0,
        isLoading: false,
        isPlaying: false
      })
      const seq = ++loadSeq
      const track = checkpoint.queue[checkpoint.index]
      if (!track) return
      void refreshCanvasForTrack(track)
      try {
        const resolved = await api.stream.resolve(track)
        if (seq !== loadSeq) {
          void api.stream.release(resolved.token).catch(() => undefined)
          return
        }
        engine.load(resolved.proxyUrl)
        engine.setVolume(get().volume)
        set({ stream: resolved })
        const applyResume = (): void => {
          if (seq === loadSeq && pendingResumeMs > 0) {
            engine.seekMs(pendingResumeMs)
            set({ positionMs: pendingResumeMs })
          }
        }
        pendingResumeMs = checkpoint.positionMs
        if (engine.audio.readyState >= 1) applyResume()
        else engine.audio.addEventListener('loadedmetadata', applyResume, { once: true })
      } catch (error) {
        set({ error: error instanceof Error ? error.message : String(error), isLoading: false })
      }
    }
  }
})

// ── Spotify Canvas artwork ────────────────────────────────────────────────

let canvasSeq = 0

async function refreshCanvasForTrack(track: Track | null): Promise<void> {
  const seq = ++canvasSeq
  const settings = useAppStore.getState().settings
  if (!track || settings?.show_canvas !== true) {
    usePlayerStore.setState({ canvasUrl: null })
    return
  }
  usePlayerStore.setState({ canvasUrl: null })
  try {
    const res = await api.spotify.canvas({
      videoId: track.videoId,
      title: track.title,
      artist: track.artist,
      album: track.album ?? null
    })
    if (seq === canvasSeq) usePlayerStore.setState({ canvasUrl: res?.url ?? null })
  } catch {
    if (seq === canvasSeq) usePlayerStore.setState({ canvasUrl: null })
  }
}

// ── Crossfade orchestration ───────────────────────────────────────────────

async function prepareCrossfadeNext(): Promise<void> {
  const state = usePlayerStore.getState()
  if (!crossfadeEnabled() || state.queue.length < 2 || !state.isPlaying) return
  const nextIdx = state.index + 1 < state.queue.length ? state.index + 1 : state.repeat === 'all' ? 0 : -1
  if (nextIdx < 0) return
  if (preparedNext?.index === nextIdx) return
  if (preparingNextIndex === nextIdx) return
  releasePreparedNext()
  preparingNextIndex = nextIdx
  const track = state.queue[nextIdx]
  if (!track) {
    preparingNextIndex = null
    return
  }
  try {
    const resolved = await api.stream.resolve(track)
    const nowState = usePlayerStore.getState()
    const stillNext = nowState.index + 1 < nowState.queue.length ? nowState.index + 1 : nowState.repeat === 'all' ? 0 : -1
    if (stillNext !== nextIdx || nowState.queue[nextIdx]?.videoId !== track.videoId) {
      void api.stream.release(resolved.token).catch(() => undefined)
      preparingNextIndex = null
      return
    }
    preparedNext = { index: nextIdx, stream: resolved, track }
    preparingNextIndex = null
  } catch {
    preparingNextIndex = null
  }
}

async function runCrossfadeToNext(): Promise<boolean> {
  if (crossfadeInProgress || !preparedNext) return false
  const state = usePlayerStore.getState()
  const nextIdx = state.index + 1 < state.queue.length ? state.index + 1 : state.repeat === 'all' ? 0 : -1
  if (!preparedNext || preparedNext.index !== nextIdx) return false
  const prepared = preparedNext
  crossfadeInProgress = true
  usePlayerStore.setState({ crossfadeActive: true })
  const previousToken = state.stream?.token ?? null
  try {
    engine.prepareStandby(prepared.stream.proxyUrl)
    const plan = crossfadePlanFor(state)
    const ok = await engine.fadeToStandby(plan.fadeMs, {
      equalPower: plan.equalPower,
      incomingRate: plan.incomingRate,
      cueMs: plan.cueMs
    })
    if (!ok) {
      void api.stream.release(prepared.stream.token).catch(() => undefined)
      preparedNext = null
      crossfadeInProgress = false
      usePlayerStore.setState({ crossfadeActive: false })
      await usePlayerStore.getState().jumpTo(nextIdx)
      return false
    }
    preparedNext = null
    playedMs = 0
    lastTickAt = Date.now()
    usePlayerStore.setState({
      index: prepared.index,
      currentTrack: prepared.track,
      stream: prepared.stream,
      isPlaying: !engine.audio.paused,
      isLoading: false,
      positionMs: 0,
      durationMs: (prepared.track.durationSec ?? 0) * 1000 || engine.durationMs,
      historyRecorded: false,
      crossfadeActive: false,
      error: null
    })
    crossfadeInProgress = false
    if (previousToken) void api.stream.release(previousToken).catch(() => undefined)
    persistCheckpoint(usePlayerStore.getState())
    return true
  } catch {
    crossfadeInProgress = false
    return false
  } finally {
    crossfadeInProgress = false
  }
}

// ── Engine event wiring ────────────────────────────────────────────────────
engine.on('timeupdate', () => {
  const state = usePlayerStore.getState()
  const pos = engine.positionMs
  const now = Date.now()
  if (state.isPlaying) {
    if (lastTickAt > 0) playedMs += Math.min(now - lastTickAt, 1000)
    lastTickAt = now
    if (playedMs >= HISTORY_THRESHOLD_MS && !state.historyRecorded) {
      const track = state.currentTrack
      if (track) {
        usePlayerStore.setState({ historyRecorded: true })
        void api.history
          .record({
            videoId: track.videoId,
            title: track.title,
            uploader: track.artist,
            thumbnailUrl: track.thumbnailUrl ?? '',
            source: 'player'
          })
          .catch(() => undefined)
      }
    }
  }
  usePlayerStore.setState({ positionMs: pos })

  // Crossfade preparation / trigger
  const duration = state.durationMs || engine.durationMs
  const remaining = duration - pos
  if (
    state.isPlaying &&
    !crossfadeInProgress &&
    crossfadeEnabled() &&
    state.repeat !== 'one' &&
    state.queue.length > 1 &&
    duration > 0 &&
    remaining > 0
  ) {
    const plan = crossfadePlanFor(state)
    const fadeMs = plan.fadeMs
    if (remaining <= fadeMs + CROSSFADE_PREPARE_LEAD_MS) {
      void prepareCrossfadeNext()
    }
    const nextIdx = state.index + 1 < state.queue.length ? state.index + 1 : state.repeat === 'all' ? 0 : -1
    // Start the fade early enough that it finishes before the outgoing track ends
    // (timeupdate fires roughly every 250 ms).
    if (remaining <= fadeMs + 600 && preparedNext && preparedNext.index === nextIdx && remaining > 0) {
      void runCrossfadeToNext()
    }
  }
  persistCheckpoint(state)
})

engine.on('durationchange', () => {
  const d = engine.durationMs
  if (d > 0) usePlayerStore.setState({ durationMs: d })
})

engine.on('playing', () => {
  usePlayerStore.setState({ isPlaying: true, isLoading: false, error: null })
})

engine.on('pause', () => {
  usePlayerStore.setState({ isPlaying: false })
})

engine.on('waiting', () => {
  usePlayerStore.setState({ isLoading: true })
})

engine.on('ended', () => {
  const state = usePlayerStore.getState()
  if (crossfadeInProgress || state.crossfadeActive) {
    // The outgoing element ended while/just after crossfading into the next track.
    return
  }
  if (state.sleepTimerEndOfTrack) {
    state.cancelSleepTimer()
    usePlayerStore.setState({ isPlaying: false })
    return
  }
  void state.next(true)
})

engine.on('error', () => {
  const state = usePlayerStore.getState()
  if (!state.stream) return
  const code = engine.errorCode
  usePlayerStore.setState({
    isPlaying: false,
    isLoading: false,
    error: `Playback error${code ? ` (code ${code})` : ''}`
  })
})

export function getEngine(): PlayerEngine {
  return engine
}
