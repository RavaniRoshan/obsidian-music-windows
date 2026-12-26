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

  usePlayerStore.subscribe((state, prev) => {
    if (state.currentTrack !== prev.currentTrack) {
      const id = state.currentTrack?.videoId ?? null
      const isNewTrack = id !== null && id !== lastVideoId
      lastVideoId = id
      report(isNewTrack)
    } else if (state.isPlaying !== prev.isPlaying) {
      report(false)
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
