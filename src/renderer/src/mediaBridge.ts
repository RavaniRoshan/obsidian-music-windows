import { EVENTS } from '@shared/ipc'
import { api } from './api/obsidian'
import { usePlayerStore } from './stores/playerStore'

let installed = false

/**
 * Bridges renderer playback state to the Windows shell (tray tooltip/menu, window title,
 * notifications) and forwards tray/media-key commands back to the player.
 */
export function installMediaBridge(): void {
  if (installed) return
  installed = true

  let lastVideoId: string | null = usePlayerStore.getState().currentTrack?.videoId ?? null

  const report = (notify: boolean): void => {
    const s = usePlayerStore.getState()
    const track = s.currentTrack
    void api.player
      .reportNowPlaying({
        title: track?.title ?? null,
        artist: track?.artist ?? null,
        isPlaying: s.isPlaying,
        artworkPath: track?.artworkPath ?? null,
        notify
      })
      .catch(() => undefined)
  }

  const updateMediaSession = (): void => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    try {
      const s = usePlayerStore.getState()
      const track = s.currentTrack
      if (track) {
        const artwork: MediaImage[] = []
        if (track.artworkPath) artwork.push({ src: `obsidian://artwork?path=${encodeURIComponent(track.artworkPath)}`, sizes: '512x512' })
        if (track.thumbnailUrl) artwork.push({ src: track.thumbnailUrl, sizes: '320x180' })
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album ?? '',
          artwork
        })
      } else {
        navigator.mediaSession.metadata = null
      }
      navigator.mediaSession.playbackState = s.isPlaying ? 'playing' : track ? 'paused' : 'none'
      if (s.durationMs > 0) {
        navigator.mediaSession.setPositionState({
          duration: s.durationMs / 1000,
          playbackRate: s.playbackSpeed || 1,
          position: Math.min(Math.max(0, s.positionMs / 1000), s.durationMs / 1000)
        })
      }
    } catch {
      // media session is best-effort
    }
  }

  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => void usePlayerStore.getState().togglePlay()],
      ['pause', () => void usePlayerStore.getState().togglePlay()],
      ['previoustrack', () => void usePlayerStore.getState().previous()],
      ['nexttrack', () => void usePlayerStore.getState().next()],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number') usePlayerStore.getState().seek(details.seekTime * 1000)
        }
      ],
      [
        'stop',
        () => {
          const s = usePlayerStore.getState()
          if (s.isPlaying) void s.togglePlay()
        }
      ]
    ]
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {
        // action not supported
      }
    }
    setInterval(updateMediaSession, 1000)
  }

  usePlayerStore.subscribe((state, prev) => {
    if (state.currentTrack !== prev.currentTrack) {
      const id = state.currentTrack?.videoId ?? null
      const isNewTrack = id !== null && id !== lastVideoId
      lastVideoId = id
      report(isNewTrack)
      updateMediaSession()
    } else if (state.isPlaying !== prev.isPlaying) {
      report(false)
      updateMediaSession()
    }
  })

  api.events.on(EVENTS.trayCommand, (payload) => {
    const command = (payload as { command?: string } | null)?.command
    const s = usePlayerStore.getState()
    if (command === 'playPause') void s.togglePlay()
    else if (command === 'next') void s.next()
    else if (command === 'previous') void s.previous()
    else if (command === 'stop') {
      if (s.isPlaying) void s.togglePlay()
    }
  })

  report(false)
}
