import { globalShortcut } from 'electron'
import { EVENTS } from '../../shared/ipc'
import { broadcast } from '../events'
import { log } from '../logging/logger'

const TAG = 'MediaKeys'

const MEDIA_KEYS: [string, string][] = [
  ['MediaPlayPause', 'playPause'],
  ['MediaNextTrack', 'next'],
  ['MediaPreviousTrack', 'previous'],
  ['MediaStop', 'stop']
]

let registered = false

/** Registers global media-key shortcuts (play/pause, next, previous, stop). */
export function registerMediaKeys(): void {
  if (registered) return
  registered = true
  for (const [accelerator, command] of MEDIA_KEYS) {
    try {
      const ok = globalShortcut.register(accelerator, () => {
        broadcast(EVENTS.trayCommand, { command })
      })
      if (!ok) log.warn(TAG, `Could not register media key ${accelerator}`)
    } catch (error) {
      log.warn(TAG, `Failed to register media key ${accelerator}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

export function unregisterMediaKeys(): void {
  if (!registered) return
  registered = false
  for (const [accelerator] of MEDIA_KEYS) {
    try {
      globalShortcut.unregister(accelerator)
    } catch {
      // ignore
    }
  }
}
