import fs from 'node:fs'
import path from 'node:path'
import { isLocalId } from '../db/repositories/playlists'
import { getLocalTrack } from '../db/repositories/localTracks'
import { getDownload } from '../db/repositories/misc'
import { log } from '../logging/logger'
import { resolveBestStream } from '../sources/SourceResolver'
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

async function resolveOnline(settings: SettingsStore, track: Track): Promise<ResolvedStream> {
  try {
    const resolved = await resolveBestStream(settings, track)
    const codec = (resolved.format.codec ?? '').toLowerCase()
    const needsTranscode =
      resolved.format.isDolbyAtmos === true || codec === 'eac3' || codec === 'eac3-joc' || codec === 'ac3' || codec === 'ac4'
    const token = needsTranscode
      ? streamProxy.registerTranscode(resolved.url, resolved.headers, 'wav')
      : streamProxy.registerRemote(resolved.url, resolved.headers)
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
