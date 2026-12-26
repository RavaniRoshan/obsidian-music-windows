import type { Track } from '@shared/types'
import type { SetQueueOptions } from '../stores/playerStore'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'

export function playableTracks(tracks: Track[]): Track[] {
  return tracks.filter((t) => !t.type || t.type === 'song' || t.type === 'video')
}

export async function playTracks(tracks: Track[], index: number = 0, options?: SetQueueOptions): Promise<void> {
  if (tracks.length === 0) return
  try {
    await usePlayerStore.getState().setQueue(tracks, index, options)
  } catch (error) {
    useAppStore.getState().pushToast(error instanceof Error ? error.message : String(error), 'error')
  }
}

export function enqueueTracks(tracks: Track[]): void {
  const { addToQueue } = usePlayerStore.getState()
  for (const track of tracks) addToQueue(track)
}

export async function toggleTrackLike(track: Track): Promise<void> {
  try {
    await useLibraryStore.getState().toggleLike(track)
  } catch (error) {
    useAppStore.getState().pushToast(error instanceof Error ? error.message : String(error), 'error')
  }
}

export async function recordSearchPick(track: Track): Promise<void> {
  try {
    await api.searchHistory.add({ videoId: track.videoId, title: track.title, uploader: track.artist, thumbnailUrl: track.thumbnailUrl ?? '' })
  } catch {
    // search history is best-effort
  }
}

export function showError(error: unknown): void {
  useAppStore.getState().pushToast(error instanceof Error ? error.message : String(error), 'error')
}
