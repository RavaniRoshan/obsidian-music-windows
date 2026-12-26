import { create } from 'zustand'
import type { LyricsLine, LyricsResult, Track } from '@shared/types'
import type { LyricsSourceState } from '@shared/lyrics'
import { api } from '../api/obsidian'
import { useAppStore } from './appStore'

interface LyricsStore {
  trackId: string | null
  lyrics: LyricsResult | null
  loading: boolean
  error: string | null
  providerStates: LyricsSourceState[]
  translatedLines: LyricsLine[] | null
  translating: boolean
  translationError: string | null
  loadForTrack: (track: Track | null, force?: boolean) => Promise<void>
  reloadFromSource: (track: Track, source: string) => Promise<void>
  translate: (language: string) => Promise<void>
  clearTranslation: () => void
}

function cleanError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export const useLyricsStore = create<LyricsStore>((set, get) => ({
  trackId: null,
  lyrics: null,
  loading: false,
  error: null,
  providerStates: [],
  translatedLines: null,
  translating: false,
  translationError: null,

  loadForTrack: async (track, force = false): Promise<void> => {
    if (!track) {
      set({ trackId: null, lyrics: null, loading: false, error: null, providerStates: [], translatedLines: null, translationError: null })
      return
    }
    const state = get()
    if (!force && state.trackId === track.videoId && (state.loading || state.lyrics)) return
    set({ trackId: track.videoId, loading: true, error: null, lyrics: null, providerStates: [], translatedLines: null, translationError: null })
    try {
      const res = await api.lyrics.fetch(track)
      if (get().trackId !== track.videoId) return
      set({ loading: false, lyrics: res.result, providerStates: res.providerStates, error: res.result ? null : (res.error ?? null) })
      const lang = useAppStore.getState().settings?.translation_language ?? ''
      if (lang && res.result) {
        void get().translate(lang)
      }
    } catch (e) {
      if (get().trackId !== track.videoId) return
      set({ loading: false, error: cleanError(e) })
    }
  },

  reloadFromSource: async (track, source): Promise<void> => {
    set({ trackId: track.videoId, loading: true, error: null, providerStates: [], translatedLines: null, translationError: null })
    try {
      const res = await api.lyrics.fetch(track, source)
      if (get().trackId !== track.videoId) return
      set({
        loading: false,
        lyrics: res.result,
        providerStates: res.providerStates,
        error: res.result ? null : 'No lyrics found from this provider'
      })
      const lang = useAppStore.getState().settings?.translation_language ?? ''
      if (lang && res.result) void get().translate(lang)
    } catch (e) {
      set({ loading: false, error: cleanError(e) })
    }
  },

  translate: async (language): Promise<void> => {
    const lines = get().lyrics?.lines
    if (!lines || lines.length === 0) return
    if (!language) {
      set({ translatedLines: null, translating: false, translationError: null })
      return
    }
    set({ translating: true, translationError: null })
    try {
      const res = await api.lyrics.translate(lines, language)
      set({ translating: false, translatedLines: res.error ? null : res.lines, translationError: res.error ?? null })
    } catch (e) {
      set({ translating: false, translationError: cleanError(e) })
    }
  },

  clearTranslation: (): void => {
    set({ translatedLines: null, translationError: null, translating: false })
  }
}))
