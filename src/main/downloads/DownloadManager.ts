import fs from 'node:fs'
import path from 'node:path'
import { EVENTS } from '../../shared/ipc'
import type { DownloadQuality, StreamFormat, Track } from '../../shared/types'
import type { DownloadProgressEvent, DownloadRequest, DownloadResult } from '../../shared/downloads'
import { broadcast } from '../events'
import { log } from '../logging/logger'
import { ensureDir, getDownloadsDir } from '../paths'
import type { SettingsStore } from '../settings/SettingsStore'
import { isManifestUrl } from '../sources/addon/AddonSource'
import { resolveBestStream, type ResolvedSourceStream } from '../sources/SourceResolver'
import { isMeteredConnection } from '../network/NetworkCost'
import { resolveYouTubeStream } from '../sources/youtube/YouTubeStreamResolver'
import type { StreamRequest } from '../sources/types'
import { cleanTitle } from '../sources/TrackMatcher'
import { embedTags, type TagMetadata } from './TagWriter'
import {
  deleteDownload,
  getDownload,
  markDownloadCompleted,
  markDownloadFailed,
  updateDownloadProgress,
  upsertDownload
} from '../db/repositories/misc'
import { addTrack, ensureDownloadFolder, listTracks, updateTrackCount } from '../db/repositories/playlists'

const TAG = 'DownloadManager'
const MAX_CONCURRENT = 3

export type { DownloadRequest, DownloadProgressEvent, DownloadResult }

// ── Pure helpers ──────────────────────────────────────────────────────────

export function sanitizeFileComponent(name: string, fallback: string): string {
  const cleaned = (name ?? '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || fallback
}

export function cleanArtistForDisplay(artist: string): string {
  return (artist ?? '')
    .replace(/\s*-\s*Topic\b/gi, '')
    .replace(/VEVO/gi, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildOutputFileName(title: string, artist: string, ext: string): string {
  const cleanExt = (ext || 'm4a').toLowerCase().replace('.', '')
  const safeTitle = sanitizeFileComponent(cleanTitle(title, artist) || title, 'Track')
  const artistClean = cleanArtistForDisplay(artist)
  const weakArtist = !artistClean || /^(unknown artist|various artists)$/i.test(artistClean)
  let base = safeTitle
  if (!weakArtist && !safeTitle.toLowerCase().includes(artistClean.toLowerCase())) {
    base = `${safeTitle} - ${artistClean}`
  }
  if (base.length > 120) base = base.slice(0, 120).trimEnd()
  return `${base}.${cleanExt}`
}

export function resolveDownloadExtension(format: StreamFormat | null | undefined, url: string = ''): string {
  const codec = (format?.codec ?? '').toLowerCase()
  const p = url.split('?')[0].split('#')[0].toLowerCase()
  if (codec.includes('wav') || codec.includes('pcm') || codec.includes('lpcm') || p.endsWith('.wav')) return 'wav'
  if (codec.includes('aiff') || p.endsWith('.aiff') || p.endsWith('.aif')) return 'aiff'
  if (codec.includes('alac')) return 'm4a'
  if (codec.includes('flac') || p.endsWith('.flac')) return 'flac'
  if (codec.includes('mp3') || codec.includes('mpeg') || p.endsWith('.mp3')) return 'mp3'
  if (codec === 'ogg' || codec.includes('vorbis') || p.endsWith('.ogg')) return 'ogg'
  if (codec.includes('opus')) return 'opus'
  if (codec.includes('webm') || p.endsWith('.webm')) return 'webm'
  if (format?.isLossless === true) return 'flac'
  return 'm4a'
}

export function requestForDownloadQuality(quality: DownloadQuality, wantsDolbyAtmos: boolean): StreamRequest {
  switch (quality) {
    case 'STANDARD':
      return { kind: 'capped', maxKbps: 128, wantsDolbyAtmos }
    case 'HIGH':
      return { kind: 'best', wantsDolbyAtmos }
    case 'LOSSLESS':
    case 'MONOCHROME_LOSSLESS':
    default:
      return { kind: 'lossless', wantsDolbyAtmos }
  }
}

// ── Semaphore ──────────────────────────────────────────────────────────────

class Semaphore {
  private permits: number
  private waiters: (() => void)[] = []
  constructor(permits: number) {
    this.permits = permits
  }
  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--
      return
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
  }
  release(): void {
    const next = this.waiters.shift()
    if (next) next()
    else this.permits++
  }
}

// ── DownloadManager ────────────────────────────────────────────────────────

export class DownloadManager {
  private readonly sem = new Semaphore(MAX_CONCURRENT)
  private readonly active = new Map<string, AbortController>()
  private readonly settings: SettingsStore

  constructor(settings: SettingsStore) {
    this.settings = settings
  }

  isActive(videoId: string): boolean {
    return this.active.has(videoId)
  }

  cancelAll(): void {
    for (const controller of this.active.values()) {
      try {
        controller.abort()
      } catch {
        // ignore
      }
    }
  }

  cancelDownload(videoId: string): boolean {
    const controller = this.active.get(videoId)
    if (!controller) return false
    controller.abort()
    return true
  }

  private emit(event: DownloadProgressEvent): void {
    broadcast(EVENTS.downloadProgress, event)
  }

  private async fetchToFile(
    url: string,
    headers: Record<string, string>,
    dest: string,
    signal: AbortSignal,
    onProgress: (fraction: number) => void
  ): Promise<void> {
    const res = await fetch(url, { headers, signal })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} while downloading audio`)
    const total = Number(res.headers.get('content-length') ?? 0)
    const out = fs.createWriteStream(dest)
    let received = 0
    let lastEmit = 0
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        if (signal.aborted) throw new Error('Cancelled')
        const ok = out.write(Buffer.from(chunk))
        if (!ok) await new Promise<void>((resolve) => out.once('drain', () => resolve()))
        received += chunk.length
        if (total > 0) {
          const now = Date.now()
          if (now - lastEmit > 200) {
            lastEmit = now
            onProgress(Math.min(0.99, received / total))
          }
        }
      }
    } finally {
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
    }
    if (total > 0 && received < total) throw new Error(`Incomplete download (${received}/${total} bytes)`)
  }

  private async fetchArtwork(videoId: string, thumbnailUrl: string | null | undefined, signal: AbortSignal): Promise<string | null> {
    if (!thumbnailUrl || !/^https?:\/\//i.test(thumbnailUrl)) return null
    try {
      const res = await fetch(thumbnailUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
      if (!res.ok) return null
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length === 0) return null
      const ct = (res.headers.get('content-type') ?? '').toLowerCase()
      const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg'
      const dir = ensureDir(path.join(getDownloadsDir(this.settings.getAll()), 'artwork'))
      const safeId = sanitizeFileComponent(videoId, 'artwork')
      const file = path.join(dir, `${safeId}${ext}`)
      fs.writeFileSync(file, buf)
      return file
    } catch {
      return null
    }
  }

  /**
   * Downloads a single track: resolves the best stream for the configured download
   * quality, streams to a temp file, embeds tags + cover with ffmpeg, publishes the
   * final file into the download folder, and updates the database.
   */
  async downloadTrack(req: DownloadRequest): Promise<DownloadResult> {
    if (!req || !req.videoId) return { ok: false, error: 'Missing track id' }
    const existing = getDownload(req.videoId)
    if (existing?.status === 'COMPLETED' && existing.localFilePath && fs.existsSync(existing.localFilePath)) {
      return { ok: true, filePath: existing.localFilePath }
    }
    if (this.active.has(req.videoId)) return { ok: false, error: 'Already downloading' }

    const settings = this.settings.getAll()

    // "Download over Wi-Fi only": block downloads on metered connections (Windows network cost API)
    if (settings.download_wifi_only === true) {
      const metered = await isMeteredConnection().catch(() => false)
      if (metered) {
        const message = 'Download over Wi-Fi only is enabled. Connect to an unmetered network to download.'
        log.warn(TAG, `Download blocked for ${req.videoId}: ${message}`)
        this.emit({ videoId: req.videoId, status: 'FAILED', progress: 0, title: req.title, error: message })
        return { ok: false, error: message }
      }
    }

    const controller = new AbortController()
    this.active.set(req.videoId, controller)

    const downloadsDir = ensureDir(getDownloadsDir(settings))
    const folderName = sanitizeFileComponent(req.playlistName?.trim() || 'Downloads', 'Downloads')
    const folderId = req.folderId ?? ensureDownloadFolder(folderName)

    addTrack(folderId, {
      videoId: req.videoId,
      title: req.title,
      artist: req.artist,
      thumbnailUrl: req.thumbnailUrl ?? '',
      durationSec: req.durationSec ?? null
    }, true)

    upsertDownload({
      videoId: req.videoId,
      title: req.title,
      artist: req.artist,
      thumbnailUrl: req.thumbnailUrl ?? '',
      localArtworkPath: existing?.localArtworkPath ?? null,
      localFilePath: existing?.localFilePath ?? null,
      progress: 0,
      status: 'PENDING',
      addedAt: existing?.addedAt ?? Date.now()
    })
    this.emit({ videoId: req.videoId, status: 'PENDING', progress: 0, title: req.title })

    await this.sem.acquire()
    let tmpRaw: string | null = null
    let tmpOut: string | null = null
    try {
      if (controller.signal.aborted) throw new Error('Cancelled')
      updateDownloadProgress(req.videoId, 0, 'DOWNLOADING')
      this.emit({ videoId: req.videoId, status: 'DOWNLOADING', progress: 0, title: req.title })

      const track: Track = {
        videoId: req.videoId,
        title: req.title,
        artist: req.artist,
        album: req.album ?? null,
        durationSec: req.durationSec ?? null,
        thumbnailUrl: req.thumbnailUrl ?? null,
        type: 'song'
      }
      const downloadRequest = requestForDownloadQuality(settings.download_quality, settings.dolby_atmos === true)
      let resolved: ResolvedSourceStream = await resolveBestStream(this.settings, track, {
        forDownload: true,
        request: downloadRequest
      })
      if (isManifestUrl(resolved.url)) throw new Error('The source returned a streaming manifest (HLS/DASH) that cannot be saved as a file')
      if (resolved.format.isDolbyAtmos === true) {
        // E-AC-3 is not decodable by the Chromium audio engine; fall back to YouTube audio.
        log.warn(TAG, `Dolby Atmos stream is not playable on Windows; falling back to YouTube for ${req.videoId}`)
        const yt = await resolveYouTubeStream(req.videoId)
        resolved = {
          url: yt.url,
          headers: yt.headers,
          format: yt.format,
          belowRequest: true,
          durationSec: yt.durationSec,
          sourceConfigId: 'youtube',
          sourceKind: 'youtube',
          sourceName: 'YouTube Music'
        }
      }

      const ext = resolveDownloadExtension(resolved.format, resolved.url)
      const stagingDir = ensureDir(path.join(downloadsDir, '.staging'))
      tmpRaw = path.join(stagingDir, `${sanitizeFileComponent(req.videoId, 'track')}.raw.${ext}`)

      await this.fetchToFile(resolved.url, resolved.headers, tmpRaw, controller.signal, (fraction) => {
        const progress = fraction * 0.9
        updateDownloadProgress(req.videoId, progress, 'DOWNLOADING')
        this.emit({ videoId: req.videoId, status: 'DOWNLOADING', progress, title: req.title })
      })
      if (controller.signal.aborted) throw new Error('Cancelled')

      const artworkPath = await this.fetchArtwork(req.videoId, req.thumbnailUrl, controller.signal)

      const metadata: TagMetadata = {
        title: req.title,
        artist: req.artist,
        album: req.album ?? null,
        albumArtist: req.artist,
        date: String(new Date().getFullYear()),
        lyrics: null
      }

      const finalName = buildOutputFileName(req.title, req.artist, ext)
      const finalDir = ensureDir(path.join(downloadsDir, folderName))
      const finalPath = path.join(finalDir, finalName)
      tmpOut = path.join(stagingDir, `${sanitizeFileComponent(req.videoId, 'track')}.tagged.${ext}`)
      try {
        fs.rmSync(tmpOut, { force: true })
      } catch {
        // ignore
      }

      const tagResult = await embedTags(tmpRaw, tmpOut, metadata, artworkPath)
      if (!tagResult.ok || !fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        fs.copyFileSync(tmpRaw, tmpOut)
      }
      fs.renameSync(tmpOut, finalPath)
      tmpOut = null

      markDownloadCompleted(req.videoId, finalPath, artworkPath, req.title, req.artist, req.thumbnailUrl ?? '')
      this.emit({ videoId: req.videoId, status: 'COMPLETED', progress: 1, title: req.title, localFilePath: finalPath })
      log.info(TAG, `Downloaded ${req.videoId} -> ${finalPath} (${resolved.sourceName} ${resolved.format.codec ?? ''})`)
      return { ok: true, filePath: finalPath }
    } catch (error) {
      const aborted = controller.signal.aborted
      const message = aborted ? 'Cancelled' : error instanceof Error ? error.message : String(error)
      if (aborted) {
        deleteDownload(req.videoId)
      } else {
        log.warn(TAG, `Download failed for ${req.videoId}: ${message}`)
        markDownloadFailed(req.videoId)
      }
      this.emit({ videoId: req.videoId, status: 'FAILED', progress: 0, title: req.title, error: message })
      return { ok: false, error: message }
    } finally {
      this.sem.release()
      this.active.delete(req.videoId)
      if (tmpRaw) {
        try {
          fs.rmSync(tmpRaw, { force: true })
        } catch {
          // ignore
        }
      }
      if (tmpOut) {
        try {
          fs.rmSync(tmpOut, { force: true })
        } catch {
          // ignore
        }
      }
      updateTrackCount(folderId)
    }
  }

  /**
   * Downloads every track of a playlist into a download folder named after the playlist,
   * with a maximum of 3 parallel downloads.
   */
  async downloadPlaylist(
    playlistId: number,
    playlistName: string
  ): Promise<{ total: number; completed: number; failed: number; cancelled: boolean }> {
    const folderId = ensureDownloadFolder(playlistName || 'Downloads')
    const tracks = listTracks(playlistId)
    let completed = 0
    let failed = 0
    let cancelled = false
    let cursor = 0
    const worker = async (): Promise<void> => {
      while (!cancelled) {
        const idx = cursor++
        if (idx >= tracks.length) return
        const t = tracks[idx]
        const res = await this.downloadTrack({
          videoId: t.videoId,
          title: t.title,
          artist: t.artist,
          thumbnailUrl: t.thumbnailUrl,
          durationSec: t.durationSec,
          playlistName,
          folderId
        })
        if (res.ok) completed++
        else if (res.error === 'Cancelled') cancelled = true
        else failed++
      }
    }
    await Promise.all([worker(), worker(), worker()])
    return { total: tracks.length, completed, failed, cancelled }
  }
}
