/**
 * First-run bootstrap: makes the app self-reliant.
 *
 * On install/first launch the app generates and saves its initial data:
 *  - user data directories (artwork, covers, tmp), download folder
 *  - the Liked Songs playlist and the "Downloads" download folder
 *  - default settings (JioSaavn enabled, Lossless quality, ...) via DEFAULT_SETTINGS
 *  - auto-detects the user's Music folder if it contains audio and adds it as a local folder
 *
 * After the window is up, background warm-up:
 *  - incremental scan of the configured local folders
 *  - YouTube Music home feed prefetch + cache (Home works offline after the first run)
 *  - Native Lossless (Monochrome) session renewal when it is the selected quality
 *  - YouTube Music library auto-sync when signed in and the last sync is older than 24 h
 *  - periodic Monochrome session renewal check
 */
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { ensureDir, getDownloadsDir, getUserDataDir } from '../paths'
import { log } from '../logging/logger'
import type { SettingsStore } from '../settings/SettingsStore'
import {
  ensureDownloadFolder,
  ensureLikedSongs,
  getDownloadFolderByName,
  getLikedSongsPlaylist
} from '../db/repositories/playlists'
import { addLocalFolder, listLocalFolders } from '../db/repositories/localTracks'
import { AUDIO_EXTENSIONS, scanAllFolders } from '../library/LocalScanner'
import { cacheHomeFeed } from '../home/HomeCache'
import { getHomeFeed } from '../sources/youtube/YouTubeMusicClient'
import { hasValidMonochromeSession } from '../sources/monochrome/MonochromeConstants'
import { isMonochromeSessionNearExpiry, verifyMonochromeSession } from '../sources/monochrome/MonochromeSessionManager'
import { hasValidSessionCookie } from '../account/YouTubeAccountManager'
import { syncYouTubeLibrary } from '../imports/YouTubeLibrarySync'

const TAG = 'Bootstrap'

export const BOOTSTRAP_VERSION = 2
export const YOUTUBE_AUTO_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000
export const MONOCHROME_RENEW_CHECK_INTERVAL_MS = 10 * 60 * 1000
export const HOME_WARMUP_DELAY_MS = 1500
export const MONOCHROME_WARMUP_DELAY_MS = 3000
export const YOUTUBE_SYNC_WARMUP_DELAY_MS = 5000

export interface SeedResult {
  ranVersionBootstrap: boolean
  createdLikedSongs: boolean
  createdDownloadsFolder: boolean
  detectedMusicFolder: string | null
  bootstrapVersion: number
}

function detectSystemMusicFolder(downloadsDir: string): string | null {
  try {
    const musicDir = app.getPath('music')
    if (!fs.existsSync(musicDir)) return null
    const normDownloads = path.resolve(downloadsDir).toLowerCase()
    const stack = [musicDir]
    while (stack.length > 0) {
      const dir = stack.pop() as string
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          if (path.resolve(full).toLowerCase() !== normDownloads) stack.push(full)
        } else if (entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
          return musicDir
        }
      }
    }
    return null
  } catch {
    return null
  }
}

/** Synchronous, fast seeding done before the window is created. */
export function seedFirstRunData(settings: SettingsStore): SeedResult {
  const all = settings.getAll()
  ensureDir(getUserDataDir())
  ensureDir(path.join(getUserDataDir(), 'artwork'))
  ensureDir(path.join(getUserDataDir(), 'covers'))
  ensureDir(path.join(getUserDataDir(), 'tmp'))
  const downloadsDir = ensureDir(getDownloadsDir(all))

  const hadLiked = getLikedSongsPlaylist() != null
  const hadDownloads = getDownloadFolderByName('Downloads') != null
  ensureLikedSongs()
  ensureDownloadFolder('Downloads')

  const previousVersion = all.bootstrap_version ?? 0
  const ranVersionBootstrap = previousVersion < BOOTSTRAP_VERSION
  let detectedMusicFolder: string | null = null
  if (ranVersionBootstrap && listLocalFolders().length === 0) {
    const detected = detectSystemMusicFolder(downloadsDir)
    if (detected) {
      addLocalFolder(detected)
      detectedMusicFolder = detected
      settings.set('local_folders', listLocalFolders().map((f) => f.path))
    }
  }
  if (ranVersionBootstrap) settings.set('bootstrap_version', BOOTSTRAP_VERSION)

  log.info(
    TAG,
    `Seed complete (bootstrap=${BOOTSTRAP_VERSION}, liked=${hadLiked ? 'existing' : 'created'}, downloads=${hadDownloads ? 'existing' : 'created'}${detectedMusicFolder ? `, auto-added Music folder ${detectedMusicFolder}` : ''})`
  )
  return {
    ranVersionBootstrap,
    createdLikedSongs: !hadLiked,
    createdDownloadsFolder: !hadDownloads,
    detectedMusicFolder,
    bootstrapVersion: BOOTSTRAP_VERSION
  }
}

/** Runs the Monochrome renewal when Native Lossless needs a fresh session. */
export function renewMonochromeIfNeeded(settings: SettingsStore): boolean {
  const all = settings.getAll()
  if (all.audio_quality_wifi !== 'MONOCHROME_LOSSLESS') return false
  const token = all.monochrome_session_token
  const expires = all.monochrome_session_expires_sec
  const valid = hasValidMonochromeSession(token, expires)
  if (valid && !isMonochromeSessionNearExpiry(expires)) return false
  log.info(TAG, valid ? 'Native Lossless session near expiry; renewing in background' : 'Native Lossless session missing; trying automatic verification')
  void verifyMonochromeSession({ interactive: false }).catch(() => undefined)
  return true
}

let warmupStarted = false
let warmupCancelled = false
let monochromeTimer: ReturnType<typeof setInterval> | null = null
let warmupTimers: ReturnType<typeof setTimeout>[] = []
let warmupTasks: Promise<unknown>[] = []

/**
 * Cancels pending background warm-up tasks and waits for the running ones to settle.
 * Called before removing all app data so nothing is written after the removal.
 */
export async function cancelStartupWarmup(): Promise<void> {
  warmupCancelled = true
  for (const timer of warmupTimers) clearTimeout(timer)
  warmupTimers = []
  if (monochromeTimer) {
    clearInterval(monochromeTimer)
    monochromeTimer = null
  }
  await Promise.allSettled(warmupTasks)
  warmupTasks = []
}

/** Background warm-up; safe to call once after the window has been created. */
export function scheduleStartupWarmup(settings: SettingsStore): void {
  if (warmupStarted) return
  warmupStarted = true
  warmupCancelled = false
  warmupTimers = []
  warmupTasks = []

  const track = (task: Promise<unknown>): void => {
    warmupTasks.push(task.catch(() => undefined))
  }

  const later = (delayMs: number, fn: () => void): void => {
    const timer = setTimeout(() => {
      if (!warmupCancelled) fn()
    }, delayMs)
    warmupTimers.push(timer)
  }

  // 1) Incremental scan of local folders
  track(
    (async () => {
      try {
        if (listLocalFolders().length > 0) {
          const res = await scanAllFolders()
          log.info(TAG, `Startup library scan: ${JSON.stringify(res)}`)
        }
      } catch (error) {
        log.warn(TAG, `Startup library scan failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    })()
  )

  // 2) Warm the YouTube Music home cache
  later(HOME_WARMUP_DELAY_MS, () => {
    track(
      (async () => {
        try {
          const feed = await getHomeFeed()
          if (warmupCancelled) return
          cacheHomeFeed(feed)
          log.info(TAG, `Warmed YouTube Music home cache (${feed.sections.length} shelves)`)
        } catch (error) {
          log.debug(TAG, `Home warm-up failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      })()
    )
  })

  // 3) Monochrome renewal
  later(MONOCHROME_WARMUP_DELAY_MS, () => {
    renewMonochromeIfNeeded(settings)
  })

  // 4) YouTube Music library auto-sync (signed in, last sync > 24h)
  later(YOUTUBE_SYNC_WARMUP_DELAY_MS, () => {
    const all = settings.getAll()
    if (!hasValidSessionCookie()) return
    const last = all.last_youtube_sync_at ?? 0
    if (Date.now() - last < YOUTUBE_AUTO_SYNC_INTERVAL_MS) return
    track(
      syncYouTubeLibrary({ force: false })
        .then((res) => {
          if (warmupCancelled) return
          settings.set('last_youtube_sync_at', Date.now())
          log.info(TAG, `YouTube Music auto-sync: liked +${res.likedAdded}, playlists ${res.playlistsImported} imported / ${res.playlistsRefreshed} refreshed, ${res.totalTracks} tracks`)
        })
        .catch((error) => {
          log.warn(TAG, `YouTube Music auto-sync failed: ${error instanceof Error ? error.message : String(error)}`)
        })
    )
  })

  // 5) Periodic Monochrome renewal check
  if (monochromeTimer) clearInterval(monochromeTimer)
  monochromeTimer = setInterval(() => {
    if (!warmupCancelled) renewMonochromeIfNeeded(settings)
  }, MONOCHROME_RENEW_CHECK_INTERVAL_MS)
  monochromeTimer.unref?.()
}

export function resetStartupWarmupForTests(): void {
  warmupStarted = false
  warmupCancelled = false
  warmupTimers = []
  warmupTasks = []
  if (monochromeTimer) clearInterval(monochromeTimer)
  monochromeTimer = null
}
