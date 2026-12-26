import type { OpenRequest } from '@shared/openRequests'
import { EVENTS } from '@shared/ipc'
import { api } from './api/obsidian'
import { useAppStore } from './stores/appStore'
import { useLibraryStore } from './stores/libraryStore'
import { usePlayerStore } from './stores/playerStore'

let installed = false

/** Handles obsidian:// URLs, Jump List actions and audio files opened from Windows. */
export function handleOpenRequest(request: OpenRequest): void {
  const appState = useAppStore.getState()
  if (request.type === 'file') {
    void (async () => {
      try {
        const res = await api.library.importDropped([request.path])
        await useLibraryStore.getState().refreshAll()
        const name = request.path.split(/[\\/]/).pop() ?? request.path
        appState.pushToast(`Imported ${name} (${res.scan.added} new track(s))`, 'success')
      } catch (error) {
        appState.pushToast(error instanceof Error ? error.message : String(error), 'error')
      }
    })()
    return
  }

  let action = ''
  let params = new URLSearchParams()
  if (request.type === 'url') {
    try {
      const url = new URL(request.url)
      action = url.hostname.toLowerCase()
      params = url.searchParams
    } catch {
      return
    }
  } else {
    action = request.action.toLowerCase()
  }

  if (action === 'play' || action === 'track' || action === 'video') {
    const videoId = params.get('v') ?? params.get('id') ?? ''
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      appState.pushToast('Invalid track id in link', 'error')
      return
    }
    const track = {
      videoId,
      title: params.get('title') || 'Shared track',
      artist: params.get('artist') || 'Unknown Artist',
      type: 'song'
    }
    void usePlayerStore
      .getState()
      .setQueue([track], 0, { sourceType: 'SINGLE_TRACK', sourceId: videoId })
      .catch((error) => appState.pushToast(error instanceof Error ? error.message : String(error), 'error'))
    return
  }
  if (action === 'search') {
    const q = params.get('q') ?? ''
    if (q) appState.setPendingSearchQuery(q)
    appState.navigate({ name: 'search' })
    return
  }
  if (action === 'library') {
    appState.navigate({ name: 'library' })
    return
  }
  if (action === 'discover') {
    appState.navigate({ name: 'discover' })
    return
  }
  if (action === 'equalizer') {
    appState.navigate({ name: 'equalizer' })
    return
  }
  if (action === 'sources') {
    appState.navigate({ name: 'sources' })
    return
  }
  if (action === 'liked') {
    appState.navigate({ name: 'liked' })
    return
  }
  appState.navigate({ name: 'home' })
}

/** Drains requests queued before the renderer was ready and subscribes to new ones. */
export function installOpenRequests(): void {
  if (installed) return
  installed = true
  void api
    .consumeOpenRequests()
    .then((list) => {
      for (const request of list) handleOpenRequest(request)
    })
    .catch(() => undefined)
  api.events.on(EVENTS.openRequest, (payload) => {
    if (payload) handleOpenRequest(payload as OpenRequest)
  })
}
