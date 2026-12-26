/**
 * App data & cache management: storage overview, cache clearing, and full data removal.
 * Used by Profile → Data & storage and by the "Remove all app data" danger action.
 */
import fs from 'node:fs'
import path from 'node:path'
import { app, session } from 'electron'
import { getDb } from '../db/connection'
import { dbStats } from '../db/repositories/misc'
import { log } from '../logging/logger'
import type { ClearCacheResult, RemoveAllDataResult, StorageInfo } from '../../shared/data'

export type { ClearCacheResult, RemoveAllDataResult, StorageInfo }
import { getDownloadsDir, getUserDataDir } from '../paths'
import type { SettingsStore } from '../settings/SettingsStore'
import { SPOTIFY_LOGIN_PARTITION } from '../spotify/SpotifyCanvasService'
import { YOUTUBE_LOGIN_PARTITION } from '../windows/youtubeLogin'
import { ensureDir } from '../paths'
import { scanAllFolders, waitForActiveScan } from '../library/LocalScanner'
import { listLocalFolders } from '../db/repositories/localTracks'
import { cancelStartupWarmup } from '../bootstrap/firstRunBootstrap'
import { setDataRemovalInProgress } from './dataLifecycle'

const TAG = 'DataManagement'

const CHROMIUM_CACHE_DIRS = ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache']
const ALL_TABLES = [
  'playlist_tracks',
  'playlists',
  'downloads',
  'history',
  'search_history',
  'home_shelves',
  'home_tracks',
  'local_tracks',
  'local_folders',
  'lyrics_cache',
  'stream_cache',
  'tracks',
  'playlist_track_cross_ref'
]

export function dirSize(dir: string): number {
  let total = 0
  try {
    if (!fs.existsSync(dir)) return 0
    const stack = [dir]
    while (stack.length > 0) {
      const current = stack.pop() as string
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(current, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        const full = path.join(current, entry.name)
        try {
          if (entry.isDirectory()) stack.push(full)
          else if (entry.isFile()) total += fs.statSync(full).size
        } catch {
          // ignore locked files
        }
      }
    }
  } catch {
    // ignore
  }
  return total
}

function removeDirContents(dir: string): number {
  let freed = 0
  try {
    if (!fs.existsSync(dir)) return 0
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      try {
        freed += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size
        fs.rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
      } catch {
        // ignore locked files
      }
    }
  } catch {
    // ignore
  }
  return freed
}

function dbFileBytes(dbPath: string): number {
  let total = 0
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const p = dbPath + suffix
      if (fs.existsSync(p)) total += fs.statSync(p).size
    } catch {
      // ignore
    }
  }
  return total
}

export function getStorageInfo(settings: SettingsStore): StorageInfo {
  const userDataPath = getUserDataDir()
  const downloadsPath = getDownloadsDir(settings.getAll())
  const dbPath = path.join(userDataPath, 'obsidian.db')
  const cacheBytes =
    dirSize(path.join(userDataPath, 'tmp')) + CHROMIUM_CACHE_DIRS.reduce((sum, d) => sum + dirSize(path.join(userDataPath, d)), 0)
  const stats = dbStats()
  return {
    userDataPath,
    downloadsPath,
    databaseBytes: dbFileBytes(dbPath),
    artworkBytes: dirSize(path.join(userDataPath, 'artwork')),
    coversBytes: dirSize(path.join(userDataPath, 'covers')),
    logsBytes: dirSize(path.join(userDataPath, 'logs')),
    cacheBytes,
    downloadsBytes: dirSize(downloadsPath),
    totalUserDataBytes: dirSize(userDataPath),
    counts: {
      playlists: stats.playlists,
      playlistTracks: stats.playlistTracks,
      downloads: stats.downloads,
      history: stats.history,
      searchHistory: stats.searchHistory,
      localTracks: stats.localTracks,
      homeShelves: stats.homeShelves,
      lyricsCache: stats.lyricsCache
    }
  }
}

/**
 * Clears caches only: lyric/stream cache rows, extracted artwork (local artwork pointers are
 * reset so the next scan re-extracts them), the temp folder and Chromium's HTTP cache.
 * Library, playlists, downloads, settings and sign-in sessions are kept.
 */
export async function clearAppCache(_settings: SettingsStore): Promise<ClearCacheResult> {
  const userDataPath = getUserDataDir()
  const before =
    dirSize(path.join(userDataPath, 'artwork')) +
    dirSize(path.join(userDataPath, 'tmp')) +
    CHROMIUM_CACHE_DIRS.reduce((sum, d) => sum + dirSize(path.join(userDataPath, d)), 0) +
    Number((getDb().prepare('SELECT COUNT(*) AS c FROM lyrics_cache').get() as { c?: number })?.c ?? 0)
  const db = getDb()
  try {
    db.exec('DELETE FROM lyrics_cache')
    db.exec('DELETE FROM stream_cache')
  } catch (error) {
    log.warn(TAG, `Could not clear cache tables: ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // Force the next scan to re-read tags and re-extract artwork for local files
    db.exec("UPDATE local_tracks SET artworkPath = NULL, mtimeMs = -1")
  } catch {
    // ignore
  }
  removeDirContents(path.join(userDataPath, 'artwork'))
  removeDirContents(path.join(userDataPath, 'tmp'))
  try {
    await session.defaultSession.clearCache()
  } catch {
    // ignore
  }
  let rescanScheduled = false
  try {
    if (listLocalFolders().length > 0) {
      rescanScheduled = true
      void scanAllFolders().catch((error) => log.warn(TAG, `Re-scan after cache clear failed: ${error instanceof Error ? error.message : String(error)}`))
    }
  } catch {
    // ignore
  }
  log.info(TAG, `Cache cleared (freed ~${before} bytes; rescan=${rescanScheduled})`)
  return { freedBytes: before, rescanScheduled }
}

/**
 * Removes all app data: database rows, settings file, YouTube session, artwork/covers/tmp/logs
 * and all Electron storage (localStorage, cookies, cache) in every session partition used by the app.
 * Optionally deletes the downloads directory.
 */
export async function removeAllAppData(settings: SettingsStore, options: { includeDownloads?: boolean } = {}): Promise<RemoveAllDataResult> {
  const userDataPath = getUserDataDir()
  const downloadsPath = getDownloadsDir(settings.getAll())
  const includeDownloads = options.includeDownloads === true
  const removed: string[] = []

  // Stop background warm-up writes (home cache, YouTube auto-sync, scans) before clearing
  setDataRemovalInProgress(true)
  await cancelStartupWarmup()
  await waitForActiveScan()

  // 1) Database rows
  const db = getDb()
  try {
    db.exec('PRAGMA foreign_keys = OFF')
    for (const table of ALL_TABLES) {
      try {
        db.exec(`DELETE FROM ${table}`)
      } catch {
        // table may not exist
      }
    }
    db.exec('PRAGMA foreign_keys = ON')
    try {
      db.exec('VACUUM')
    } catch {
      // ignore
    }
    removed.push('database rows')
  } catch (error) {
    log.warn(TAG, `Could not clear database: ${error instanceof Error ? error.message : String(error)}`)
  }

  // 2) Electron storage (renderer localStorage = queue checkpoint, cookies, HTTP cache)
  try {
    for (const ses of [session.defaultSession, session.fromPartition(YOUTUBE_LOGIN_PARTITION), session.fromPartition(SPOTIFY_LOGIN_PARTITION)]) {
      try {
        await ses.clearStorageData()
        await ses.clearCache()
      } catch {
        // ignore
      }
    }
    removed.push('electron storage')
  } catch {
    // ignore
  }

  // 3) Files
  const targets: string[] = [
    path.join(userDataPath, 'settings.json'),
    path.join(userDataPath, 'youtube-session.json'),
    path.join(userDataPath, 'artwork'),
    path.join(userDataPath, 'covers'),
    path.join(userDataPath, 'tmp'),
    path.join(userDataPath, 'logs')
  ]
  if (includeDownloads) targets.push(downloadsPath)
  for (const target of targets) {
    try {
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
        removed.push(target)
      }
    } catch (error) {
      log.warn(TAG, `Could not remove ${target}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // Recreate the empty data directories so a non-relaunching session stays consistent
  ensureDir(path.join(userDataPath, 'artwork'))
  ensureDir(path.join(userDataPath, 'covers'))
  ensureDir(path.join(userDataPath, 'tmp'))
  log.info(TAG, `All app data removed (${removed.length} targets, includeDownloads=${includeDownloads})`)
  // Keep suppressing background writes for a moment so in-flight requests cannot repopulate data
  return { ok: true, removed, includeDownloads }
}

export function getAppVersion(): string {
  try {
    return app.getVersion()
  } catch {
    return '3.7.0'
  }
}
