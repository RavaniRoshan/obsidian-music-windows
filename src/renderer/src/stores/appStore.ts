import { create } from 'zustand'
import type { AppInfo } from '@shared/types'
import type { SettingsMap } from '@shared/settings'
import { api } from '../api/obsidian'
import { EVENTS } from '@shared/ipc'
import type { YouTubeAccountPublic, YouTubeSyncResult } from '@shared/account'
import type { UpdateStatus } from '@shared/updater'
import { useLibraryStore } from './libraryStore'
import { usePlayerStore } from './playerStore'

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export type Page =
  | { name: 'home' }
  | { name: 'search' }
  | { name: 'library' }
  | { name: 'history' }
  | { name: 'profile' }
  | { name: 'playlist'; playlistId: number }
  | { name: 'liked' }
  | { name: 'sources' }
  | { name: 'equalizer' }
  | { name: 'about' }
  | { name: 'artist'; browseId: string }
  | { name: 'album'; browseId: string }
  | { name: 'remote_playlist'; browseId: string }
  | { name: 'category'; title: string; browseId?: string; params?: string }
  | { name: 'discover' }

export interface Toast {
  id: number
  message: string
  kind: 'info' | 'error' | 'success'
}

interface AppStore {
  info: AppInfo | null
  settings: SettingsMap | null
  resolvedTheme: 'dark' | 'light'
  page: Page
  toasts: Toast[]
  initialized: boolean
  pendingSearchQuery: string | null
  setPendingSearchQuery: (query: string | null) => void
  youtubeAccount: YouTubeAccountPublic | null
  youtubeSyncing: boolean
  youtubeSyncResult: YouTubeSyncResult | null
  accountDialogOpen: boolean
  openAccountDialog: () => void
  closeAccountDialog: () => void
  updateStatus: UpdateStatus | null
  checkForUpdates: () => Promise<void>
  installUpdate: () => Promise<void>
  refreshYouTubeAccount: () => Promise<void>
  signInYouTube: () => Promise<void>
  signOutYouTube: () => Promise<void>
  syncYouTubeLibrary: (force?: boolean) => Promise<void>
  init: () => Promise<void>
  setSetting: (key: keyof SettingsMap, value: unknown) => Promise<void>
  navigate: (page: Page) => void
  pushToast: (message: string, kind?: Toast['kind']) => void
  dismissToast: (id: number) => void
  applyTheme: () => void
}

let toastCounter = 1

export const useAppStore = create<AppStore>((set, get) => ({
  info: null,
  settings: null,
  resolvedTheme: 'dark',
  page: { name: 'home' },
  toasts: [],
  initialized: false,
  pendingSearchQuery: null,
  setPendingSearchQuery: (query) => set({ pendingSearchQuery: query }),
  youtubeAccount: null,
  youtubeSyncing: false,
  youtubeSyncResult: null,
  accountDialogOpen: false,
  openAccountDialog: () => set({ accountDialogOpen: true }),
  closeAccountDialog: () => set({ accountDialogOpen: false }),
  updateStatus: null,

  checkForUpdates: async (): Promise<void> => {
    try {
      const status = await api.update.check()
      set({ updateStatus: status })
    } catch (e) {
      get().pushToast(errorMessage(e), 'error')
    }
  },

  installUpdate: async (): Promise<void> => {
    try {
      const started = await api.update.install()
      if (!started) get().pushToast('The update is not ready to install yet')
    } catch (e) {
      get().pushToast(errorMessage(e), 'error')
    }
  },

  refreshYouTubeAccount: async (): Promise<void> => {
    try {
      const acc = await api.youtube.account()
      set({ youtubeAccount: acc })
    } catch {
      set({ youtubeAccount: null })
    }
  },

  signInYouTube: async (): Promise<void> => {
    try {
      set({ youtubeSyncing: false })
      const acc = await api.youtube.signIn()
      if (acc) {
        set({ youtubeAccount: acc })
        get().pushToast(`Signed in as ${acc.name}`, 'success')
        await get().syncYouTubeLibrary(true)
      } else {
        get().pushToast('Sign-in was closed or the YouTube sign-in page could not be loaded')
      }
    } catch (e) {
      get().pushToast(errorMessage(e), 'error')
    }
  },

  signOutYouTube: async (): Promise<void> => {
    try {
      const acc = await api.youtube.signOut()
      set({ youtubeAccount: acc, youtubeSyncResult: null })
      get().pushToast('Signed out of YouTube')
    } catch (e) {
      get().pushToast(errorMessage(e), 'error')
    }
  },

  syncYouTubeLibrary: async (force = false): Promise<void> => {
    if (get().youtubeSyncing) return
    set({ youtubeSyncing: true, youtubeSyncResult: null })
    try {
      const res = await api.youtube.syncLibrary(force)
      set({ youtubeSyncing: false, youtubeSyncResult: res })
      await useLibraryStore.getState().refreshAll()
      const summary = `Liked Songs: ${res.likedAdded} added${res.likedTotal ? ` (${res.likedTotal} on YouTube Music)` : ''} · Playlists: ${res.playlistsImported} imported, ${res.playlistsRefreshed} refreshed${res.playlistsFailed ? `, ${res.playlistsFailed} failed` : ''}`
      get().pushToast(summary, res.totalTracks === 0 && res.errors.length > 0 ? 'error' : 'success')
    } catch (e) {
      set({ youtubeSyncing: false })
      get().pushToast(errorMessage(e), 'error')
    }
  },

  init: async (): Promise<void> => {
    const [info, settings] = await Promise.all([api.appInfo(), api.settings.getAll()])
    set({ info, settings, initialized: true })
    get().applyTheme()
    void get().refreshYouTubeAccount()
    api.events.on(EVENTS.youtubeAccountChanged, (payload) => {
      set({ youtubeAccount: payload as YouTubeAccountPublic })
    })
    void api.update
      .status()
      .then((updateStatus) => set({ updateStatus }))
      .catch(() => undefined)
    api.events.on(EVENTS.updateStatus, (payload) => {
      set({ updateStatus: payload as UpdateStatus })
    })
    api.events.on(EVENTS.settingsChanged, () => {
      void api.settings.getAll().then((next) => {
        const wasCanvas = get().settings?.show_canvas === true
        set({ settings: next })
        get().applyTheme()
        if (wasCanvas !== (next.show_canvas === true)) {
          void usePlayerStore.getState().refreshCanvas().catch(() => undefined)
        }
      })
    })
  },

  setSetting: async (key, value): Promise<void> => {
    const next = await api.settings.set(key as string, value)
    set({ settings: next })
    get().applyTheme()
  },

  navigate: (page): void => {
    set({ page })
  },

  pushToast: (message, kind = 'info'): void => {
    const id = toastCounter++
    set({ toasts: [...get().toasts, { id, message, kind }] })
    setTimeout(() => {
      get().dismissToast(id)
    }, 4200)
  },

  dismissToast: (id): void => {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  },

  applyTheme: (): void => {
    const mode = get().settings?.appearance_theme_mode ?? 'dark'
    let resolved: 'dark' | 'light' = 'dark'
    if (mode === 'light') resolved = 'light'
    else if (mode === 'system') {
      resolved = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    }
    document.documentElement.dataset.theme = resolved
    document.documentElement.dataset.reducedEffects =
      get().settings?.reduced_effects === true || get().settings?.reduced_effects === undefined ? String(get().settings?.reduced_effects === true) : 'false'
    set({ resolvedTheme: resolved })
  }
}))
