import { create } from 'zustand'
import type { HistoryRecord, LocalFolder, LocalTrack, Track } from '@shared/types'
import { api, type PlaylistsSnapshot } from '../api/obsidian'

interface LibraryStore {
  localFolders: LocalFolder[]
  localTracks: LocalTrack[]
  playlists: PlaylistsSnapshot
  likedIds: Set<string>
  history: HistoryRecord[]
  scanning: boolean
  scanProgressText: string | null
  loaded: boolean

  refreshAll: () => Promise<void>
  refreshFolders: () => Promise<void>
  refreshTracks: () => Promise<void>
  refreshPlaylists: () => Promise<void>
  refreshLikedIds: () => Promise<void>
  refreshHistory: () => Promise<void>
  addFolder: (folderPath: string) => Promise<void>
  removeFolder: (folderPath: string) => Promise<void>
  pickAndAddFolder: () => Promise<string | null>
  scan: (force?: boolean) => Promise<void>
  importFolderAsPlaylist: (folderPath: string) => Promise<number>
  toggleLike: (track: Track) => Promise<boolean>
}

const EMPTY_PLAYLISTS: PlaylistsSnapshot = { playlists: [], online: [], local: [], downloadFolders: [] }

export const useLibraryStore = create<LibraryStore>((set, get) => ({
  localFolders: [],
  localTracks: [],
  playlists: EMPTY_PLAYLISTS,
  likedIds: new Set<string>(),
  history: [],
  scanning: false,
  scanProgressText: null,
  loaded: false,

  refreshAll: async (): Promise<void> => {
    await get().refreshFolders()
    await get().refreshTracks()
    await get().refreshPlaylists()
    await get().refreshLikedIds()
    await get().refreshHistory()
    set({ loaded: true })
  },

  refreshFolders: async (): Promise<void> => {
    const localFolders = await api.library.listFolders()
    set({ localFolders })
  },

  refreshTracks: async (): Promise<void> => {
    const localTracks = await api.library.listTracks()
    set({ localTracks })
  },

  refreshPlaylists: async (): Promise<void> => {
    const playlists = await api.playlists.list()
    set({ playlists })
  },

  refreshLikedIds: async (): Promise<void> => {
    const ids = await api.playlists.likedIds()
    set({ likedIds: new Set(ids) })
  },

  refreshHistory: async (): Promise<void> => {
    const history = await api.history.list(200)
    set({ history })
  },

  addFolder: async (folderPath: string): Promise<void> => {
    const localFolders = await api.library.addFolder(folderPath)
    set({ localFolders })
  },

  removeFolder: async (folderPath: string): Promise<void> => {
    const localFolders = await api.library.removeFolder(folderPath)
    set({ localFolders })
    await get().refreshTracks()
  },

  pickAndAddFolder: async (): Promise<string | null> => {
    const picked = await api.library.pickFolder()
    if (!picked) return null
    await get().addFolder(picked)
    return picked
  },

  scan: async (force: boolean = false): Promise<void> => {
    if (get().scanning) return
    set({ scanning: true, scanProgressText: 'Scanning…' })
    const off = api.events.on('event:scanProgress', (payload) => {
      const p = payload as { folder: string; current: number; total: number; file: string; added: number; skipped: number; errors: number }
      set({ scanProgressText: `${p.current}/${p.total} · ${p.file} · +${p.added}` })
    })
    try {
      const result = await api.library.scan(force)
      await get().refreshTracks()
      await get().refreshFolders()
      set({
        scanProgressText: `Scan complete: ${result.added} added, ${result.skipped} unchanged, ${result.removed} removed${result.errors ? `, ${result.errors} errors` : ''}`
      })
    } finally {
      off()
      set({ scanning: false })
    }
  },

  importFolderAsPlaylist: async (folderPath: string): Promise<number> => {
    const res = await api.library.importFolderAsPlaylist(folderPath)
    await get().refreshPlaylists()
    return res.playlistId
  },

  toggleLike: async (track: Track): Promise<boolean> => {
    const liked = get().likedIds.has(track.videoId)
    const result = await api.playlists.setLiked(track.videoId, track.title, track.artist, track.thumbnailUrl ?? null, !liked)
    const next = new Set(get().likedIds)
    if (result) next.add(track.videoId)
    else next.delete(track.videoId)
    set({ likedIds: next })
    await get().refreshPlaylists()
    return result
  }
}))
