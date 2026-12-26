import { app } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseFile } from 'music-metadata'
import { log } from '../logging/logger'
import { isDataRemovalInProgress } from '../data/dataLifecycle'
import {
  deleteLocalTracksNotUnder,
  getLocalTrack,
  listLocalFolders,
  markFolderScanned,
  upsertLocalTrack
} from '../db/repositories/localTracks'

const TAG = 'LocalScanner'

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.flac', '.ogg', '.opus', '.wav', '.aac', '.webm'])

export interface ScanProgress {
  folder: string
  current: number
  total: number
  file: string
  added: number
  skipped: number
  errors: number
}

export interface ScanResult {
  total: number
  added: number
  skipped: number
  removed: number
  errors: number
}

export function localTrackId(filePath: string): string {
  const normalized = path.resolve(filePath).toLowerCase().replace(/\\/g, '/')
  return 'local:' + crypto.createHash('sha1').update(normalized).digest('hex')
}

export function artworkCacheDir(): string {
  const dir = path.join(app.getPath('userData'), 'artwork')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp'
}

function collectAudioFiles(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        out.push(full)
      }
    }
  }
  walk(root)
  return out
}

/**
 * Scans one audio file, extracting tags + embedded cover art with music-metadata.
 * Returns false when the file is unchanged and already indexed.
 */
export async function scanFile(filePath: string, force: boolean = false): Promise<{ added: boolean; error?: string }> {
  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch (error) {
    return { added: false, error: `stat failed: ${error instanceof Error ? error.message : String(error)}` }
  }
  const id = localTrackId(filePath)
  const existing = getLocalTrack(id)
  if (!force && existing && existing.mtimeMs === Math.floor(stat.mtimeMs) && existing.fileSize === stat.size) {
    return { added: false }
  }
  try {
    const metadata = await parseFile(filePath, { duration: true, skipCovers: false })
    const common = metadata.common
    const format = metadata.format
    let artworkPath: string | null = null
    const picture = common.picture?.[0]
    if (picture && picture.data && picture.data.length > 0) {
      try {
        const ext = MIME_EXT[(picture.format ?? '').toLowerCase()] ?? '.jpg'
        const artName = `${id.slice('local:'.length, 'local:'.length + 20)}.${ext}`
        const artPath = path.join(artworkCacheDir(), artName)
        const needsWrite = !fs.existsSync(artPath) || existing?.artworkPath !== artPath
        if (needsWrite) fs.writeFileSync(artPath, Buffer.from(picture.data))
        artworkPath = artPath
      } catch (error) {
        log.warn(TAG, `Cover extraction failed for ${path.basename(filePath)}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    const title = (common.title ?? '').trim() || path.basename(filePath, path.extname(filePath))
    const artist = (common.artist ?? '').trim() || (common.albumArtist ?? '').trim() || 'Unknown Artist'
    upsertLocalTrack({
      id,
      path: path.resolve(filePath),
      title,
      artist,
      album: (common.album ?? '').trim() || null,
      albumArtist: (common.albumArtist ?? '').trim() || null,
      durationSec: typeof format.duration === 'number' && Number.isFinite(format.duration) ? format.duration : null,
      trackNo: typeof common.trackNumber === 'number' ? common.trackNumber : null,
      discNo: typeof common.discNumber === 'number' ? common.discNumber : null,
      year: common.year ? String(common.year) : null,
      genre: common.genres?.[0] ?? null,
      artworkPath,
      fileSize: stat.size,
      mtimeMs: Math.floor(stat.mtimeMs)
    })
    return { added: true }
  } catch (error) {
    return { added: false, error: error instanceof Error ? error.message : String(error) }
  }
}

let activeScan: Promise<ScanResult> | null = null

/** Waits for an in-flight scanAllFolders() run (used before removing all app data). */
export async function waitForActiveScan(): Promise<void> {
  if (!activeScan) return
  try {
    await activeScan
  } catch {
    // ignore scan errors
  }
}

export function isScanActive(): boolean {
  return activeScan !== null
}

export async function scanAllFolders(
  onProgress?: (progress: ScanProgress) => void,
  force: boolean = false
): Promise<ScanResult> {
  const run = runScanAllFolders(onProgress, force)
  activeScan = run
  try {
    return await run
  } finally {
    if (activeScan === run) activeScan = null
  }
}

async function runScanAllFolders(
  onProgress?: (progress: ScanProgress) => void,
  force: boolean = false
): Promise<ScanResult> {
  if (isDataRemovalInProgress()) return { total: 0, added: 0, skipped: 0, removed: 0, errors: 0 }
  const folders = listLocalFolders()
  const result: ScanResult = { total: 0, added: 0, skipped: 0, removed: 0, errors: 0 }
  for (const folder of folders) {
    const files = collectAudioFiles(folder.path)
    let added = 0
    let skipped = 0
    let errors = 0
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      onProgress?.({
        folder: folder.path,
        current: i + 1,
        total: files.length,
        file: path.basename(file),
        added,
        skipped,
        errors
      })
      const res = await scanFile(file, force)
      if (res.error) {
        errors++
        log.warn(TAG, `Failed to read ${file}: ${res.error}`)
      } else if (res.added) {
        added++
      } else {
        skipped++
      }
      // Yield to the event loop so the app stays responsive on large libraries.
      if (i % 10 === 0) await new Promise((r) => setImmediate(r))
    }
    markFolderScanned(folder.path)
    result.total += files.length
    result.added += added
    result.skipped += skipped
    result.errors += errors
  }
  result.removed = deleteLocalTracksNotUnder(folders.map((f) => f.path))
  log.info(TAG, `Scan complete: ${JSON.stringify(result)}`)
  return result
}
