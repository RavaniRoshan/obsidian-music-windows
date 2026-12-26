import { create } from 'zustand'
import { EVENTS } from '@shared/ipc'
import type { DownloadProgressEvent, DownloadRequest, DownloadResult } from '@shared/downloads'
import { api } from '../api/obsidian'
import { useAppStore } from './appStore'
import { useLibraryStore } from './libraryStore'

interface DownloadStore {
  active: Record<string, DownloadProgressEvent>
  recent: DownloadProgressEvent[]
  initialized: boolean
  init: () => void
  enqueue: (request: DownloadRequest) => Promise<DownloadResult>
  cancel: (videoId: string) => Promise<void>
}

export const useDownloadStore = create<DownloadStore>((set, get) => ({
  active: {},
  recent: [],
  initialized: false,

  init: (): void => {
    if (get().initialized) return
    set({ initialized: true })
    api.events.on(EVENTS.downloadProgress, (payload) => {
      const evt = payload as DownloadProgressEvent
      if (!evt || !evt.videoId) return
      if (evt.status === 'COMPLETED' || evt.status === 'FAILED') {
        const nextActive = { ...get().active }
        delete nextActive[evt.videoId]
        set({ active: nextActive, recent: [evt, ...get().recent].slice(0, 30) })
        void useLibraryStore.getState().refreshPlaylists()
        if (evt.status === 'COMPLETED') {
          useAppStore.getState().pushToast(`Downloaded "${evt.title}"`, 'success')
        } else if (evt.error === 'Cancelled') {
          useAppStore.getState().pushToast(`Download cancelled: ${evt.title}`)
        } else {
          useAppStore.getState().pushToast(`Download failed: ${evt.title} — ${evt.error ?? ''}`, 'error')
        }
      } else {
        set({ active: { ...get().active, [evt.videoId]: evt } })
      }
    })
  },

  enqueue: async (request: DownloadRequest): Promise<DownloadResult> => {
    get().init()
    try {
      return await api.downloads.enqueue(request)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      useAppStore.getState().pushToast(`Download failed: ${message}`, 'error')
      return { ok: false, error: message }
    }
  },

  cancel: async (videoId: string): Promise<void> => {
    try {
      await api.downloads.cancel(videoId)
    } catch (error) {
      useAppStore.getState().pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }
}))
