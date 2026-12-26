import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { isLocalId } from '../db/repositories/playlists'
import { getLocalTrack } from '../db/repositories/localTracks'
import { getDownload } from '../db/repositories/misc'
import { log } from '../logging/logger'
import { resolveBestStream } from '../sources/SourceResolver'
import { isManifestUrl } from '../sources/addon/AddonSource'
import { streamProxy } from '../stream/StreamProxy'
import type { ResolvedStream, Track } from '../../shared/types'
import type { SettingsStore } from '../settings/SettingsStore'

const TAG = 'StreamResolver'

function safeHost(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).host
  } catch {
    return null
  }
}

/**
 * Resolves a track to a playable proxy URL.
 * Local tracks are served straight from disk; online tracks go through the source pipeline
 * (YouTube + optional Monochrome / JioSaavn / Addon sources).
 */
export async function resolveStream(settings: SettingsStore, track: Track): Promise<ResolvedStream> {
  if (!track || !track.videoId) throw new Error('No track to play')

  if (isLocalId(track.videoId) || track.isLocal) {
    return resolveLocal(track)
  }

  // Offline-first: a completed download is served straight from disk (Android AudioStreamRepository step 1)
  const downloaded = getCompletedDownloadFile(track.videoId)
  if (downloaded) return serveLocalFile(downloaded, track, 'Downloaded file')

  return resolveOnline(settings, track)
}

/** Returns the on-disk path of a completed download, or null. */
export function getCompletedDownloadFile(videoId: string): string | null {
  try {
    const row = getDownload(videoId)
    if (!row || row.status !== 'COMPLETED') return null
    const filePath = row.localFilePath
    if (!filePath) return null
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) return filePath
    return null
  } catch {
    return null
  }
}

function serveLocalFile(filePath: string, track: Track, sourceName: string): ResolvedStream {
  const ext = path.extname(filePath).replace('.', '').toLowerCase() || 'audio'
  const token = streamProxy.registerFile(filePath)
  return {
    proxyUrl: `${streamProxy.baseUrl}/audio/${token}`,
    token,
    format: {
      codec: ext,
      isLossless: ext === 'flac' || ext === 'wav' || ext === 'aiff',
      isDolbyAtmos: false
    },
    sourceKind: 'local',
    sourceName,
    urlHost: null,
    belowRequest: false,
    durationSec: track.durationSec ?? null
  }
}

function resolveLocal(track: Track): ResolvedStream {
  const local = getLocalTrack(track.videoId)
  const filePath = local?.path ?? track.localPath ?? null
  if (!filePath) {
    throw new Error('Local file not found in library')
  }
  return {
    ...serveLocalFile(filePath, { ...track, durationSec: local?.durationSec ?? track.durationSec ?? null }, 'Local file')
  }
}

/**
 * Writes an embedded `data:` HLS/DASH manifest to a temp file so ffmpeg can read it.
 */
export function materializeDataManifest(dataUrl: string): string | null {
  try {
    const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/i.exec(dataUrl)
    if (!match) return null
    const mime = (match[1] ?? '').toLowerCase()
    const isBase64 = !!match[2]
    const payload = isBase64 ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf8')
    if (payload.length === 0) return null
    const ext = mime.includes('mpegurl') || mime.includes('hls') ? '.m3u8' : '.mpd'
    const dir = path.join(app.getPath('userData'), 'tmp')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `manifest-${crypto.randomBytes(6).toString('hex')}${ext}`)
    fs.writeFileSync(file, payload)
    return file
  } catch {
    return null
  }
}

async function resolveOnline(settings: SettingsStore, track: Track): Promise<ResolvedStream> {
  try {
    const resolved = await resolveBestStream(settings, track)
    const codec = (resolved.format.codec ?? '').toLowerCase()
    const isManifest = isManifestUrl(resolved.url)
    const needsTranscode =
      isManifest || resolved.format.isDolbyAtmos === true || codec === 'eac3' || codec === 'eac3-joc' || codec === 'ac3' || codec === 'ac4'
    let token: string
    if (isManifest) {
      // HLS/DASH are decoded by ffmpeg in the stream proxy (data: manifests are written to a temp file)
      let inputUrl = resolved.url
      let inputHeaders = resolved.headers
      if (inputUrl.startsWith('data:')) {
        const materialized = materializeDataManifest(inputUrl)
        if (!materialized) throw new Error('The source returned an embedded manifest that could not be read')
        inputUrl = materialized
        inputHeaders = {}
      }
      token = streamProxy.registerTranscode(inputUrl, inputHeaders, 'wav')
    } else if (needsTranscode) {
      token = streamProxy.registerTranscode(resolved.url, resolved.headers, 'wav')
    } else {
      token = streamProxy.registerRemote(resolved.url, resolved.headers)
    }
    return {
      proxyUrl: `${streamProxy.baseUrl}/audio/${token}`,
      token,
      format: resolved.format,
      sourceKind: resolved.sourceKind,
      sourceName: resolved.sourceName,
      urlHost: safeHost(resolved.url),
      belowRequest: resolved.belowRequest === true,
      durationSec: resolved.durationSec ?? track.durationSec ?? null
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log.warn(TAG, `Online resolution failed for ${track.videoId}: ${message}`)
    throw new Error(`Could not play "${track.title}": ${message}`)
  }
}
