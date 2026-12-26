import type { SourceKind, StreamFormat } from '../../../shared/types'
import { log } from '../../logging/logger'
import type { SettingsStore } from '../../settings/SettingsStore'
import { parseFlacStreamInfo } from '../audio/FlacInfo'
import type { MusicSource, SourceCandidate, SourceHealthResult, SourceStream, StreamRequest } from '../types'
import {
  MONOCHROME_API_V2_CATALOG_BASE,
  MONOCHROME_API_V2_DEFAULT_BASE,
  MONOCHROME_API_V2_LISTEN_BASE,
  MONOCHROME_TAG,
  MONOCHROME_USER_AGENT,
  hasValidMonochromeSession
} from './MonochromeConstants'
import { fallbackChain, monochromeQualityFromName, MONOCHROME_QUALITIES, type MonochromeFocusQuality } from './MonochromeQuality'
import { getMonochromeSessionStatus, isMonochromeSessionNearExpiry, verifyMonochromeSession } from './MonochromeSessionManager'

export const MONOCHROME_PROBE_TIMEOUT_MS = 2500
const NUMERIC_SNOWFLAKE_REGEX = /^\d{17,20}$/

export function normalizeTrackId(rawId: string): string {
  return rawId.trim().replace(/^(?:tracks|mono):(?:track:)?/, '')
}

export function isNumericSnowflakeId(rawTrackId: string): boolean {
  return NUMERIC_SNOWFLAKE_REGEX.test(normalizeTrackId(rawTrackId))
}

export function buildListenUrl(rawTrackId: string, tier: MonochromeFocusQuality, sessionToken: string, attempt: number = 0): string {
  const clean = normalizeTrackId(rawTrackId)
  const def = MONOCHROME_QUALITIES[tier]
  let url = `${MONOCHROME_API_V2_LISTEN_BASE}/${encodeURIComponent(clean)}?q=${def.listenParam}`
  if (attempt > 0) url += `&n=${attempt}`
  if (sessionToken) url += `&s=${encodeURIComponent(sessionToken)}`
  return url
}

export function buildDefaultTrackUrl(rawTrackId: string, sessionToken: string): string {
  const clean = normalizeTrackId(rawTrackId)
  let url = `${MONOCHROME_API_V2_DEFAULT_BASE}/track/${clean}`
  if (sessionToken) url += `?s=${encodeURIComponent(sessionToken)}`
  return url
}

function padded(n: number): string {
  return String(n).padStart(2, '0')
}

/** Port of MonochromeSource.parseCatalogSearchResponse. */
export function parseCatalogSearchResponse(body: string, limit: number): SourceCandidate[] {
  if (!body || !body.trim()) return []
  try {
    const root = JSON.parse(body) as Record<string, any>
    const dataObj = root.data && typeof root.data === 'object' ? (root.data as Record<string, any>) : null
    const arr: any[] = Array.isArray(root.tracks) ? root.tracks : Array.isArray(dataObj?.items) ? dataObj!.items : Array.isArray(root.items) ? root.items : []
    const out: SourceCandidate[] = []
    for (const obj of arr) {
      if (out.length >= limit) break
      if (!obj || typeof obj !== 'object') continue
      const id = String(obj.id ?? obj.trackId ?? '').trim()
      const title = String(obj.title ?? '').trim()
      if (!id || !title) continue
      if (obj.playable === false) continue
      const artist = extractPrimaryArtist(obj)
      const albumRaw = String(obj.albumTitle ?? '').trim() || String(obj.album?.title ?? '').trim()
      const rawDuration = Number(obj.duration ?? 0)
      const durationSec = rawDuration <= 0 ? null : rawDuration > 1800 ? Math.max(1, Math.floor(rawDuration / 1000)) : Math.floor(rawDuration)
      const thumbnailUrl = String(obj.artwork ?? '').trim() || null
      out.push({
        trackId: id,
        title,
        artist,
        album: albumRaw || null,
        durationSec,
        durationText: durationSec != null ? `${Math.floor(durationSec / 60)}:${padded(durationSec % 60)}` : null,
        thumbnailUrl,
        format: 'flac',
        isLossless: true,
        isDolbyAtmos: false,
        isExplicit: 'explicit' in obj ? Boolean(obj.explicit) : null,
        sourceQuality: String(obj.audioQuality ?? '').trim() || 'LOSSLESS',
        isrc: String(obj.isrc ?? '').trim() || null
      })
    }
    return out
  } catch (error) {
    log.warn(MONOCHROME_TAG, `Failed parsing search JSON: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
}

function extractPrimaryArtist(obj: Record<string, any>): string {
  if (Array.isArray(obj.artistNames) && obj.artistNames.length > 0) {
    const first = String(obj.artistNames[0] ?? '').trim()
    if (first) return first
  }
  if (Array.isArray(obj.artists) && obj.artists.length > 0) {
    const a0 = obj.artists[0]
    const n = String(a0?.name ?? '').trim() || String(a0?.displayName ?? '').trim()
    if (n) return n
  }
  return String(obj.artist?.name ?? '').trim()
}

/** Port of MonochromeSource.parseStreamFormat. Returns null for non-audio payloads. */
export function parseStreamFormat(
  head: Uint8Array,
  contentType: string,
  tier: MonochromeFocusQuality,
  headerBitrateKbps?: number | null
): StreamFormat | null {
  const ct = (contentType ?? '').toLowerCase()
  if (ct.includes('text/html') || ct.includes('application/json')) return null
  if (head.length > 0) {
    const leading = String.fromCharCode(head[0])
    if (leading === '<' || leading === '{') return null
  }

  const flacInfo = parseFlacStreamInfo(head)
  if (flacInfo) {
    const estKbps =
      flacInfo.sampleRateHz > 0 && flacInfo.bitDepth > 0 && flacInfo.channels > 0
        ? Math.max(320, Math.floor((flacInfo.sampleRateHz * flacInfo.bitDepth * flacInfo.channels) / 2000))
        : null
    return {
      codec: 'flac',
      kbps: estKbps,
      sampleRateHz: flacInfo.sampleRateHz,
      bitDepth: flacInfo.bitDepth,
      channels: flacInfo.channels,
      isLossless: true,
      isDolbyAtmos: false
    }
  }

  if (ct.includes('flac')) {
    return { codec: 'flac', sampleRateHz: 44100, bitDepth: 16, channels: 2, isLossless: true, isDolbyAtmos: false }
  }

  if (ct.includes('ec-3') || ct.includes('eac3')) {
    return {
      codec: 'eac3',
      kbps: headerBitrateKbps ?? 448,
      channels: 6,
      isLossless: false,
      isDolbyAtmos: true
    }
  }

  const hasFtyp = head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70
  if (hasFtyp || ct.includes('mp4') || ct.includes('aac')) {
    return {
      codec: 'aac',
      kbps: headerBitrateKbps ?? (tier === 'LOW' ? 96 : 320),
      isLossless: false,
      isDolbyAtmos: false
    }
  }

  const hasId3 = head.length >= 3 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33
  const hasMpegSync = head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0
  if (hasId3 || hasMpegSync || ct.includes('mpeg')) {
    return { codec: 'mp3', kbps: headerBitrateKbps ?? 320, isLossless: false, isDolbyAtmos: false }
  }

  const hasOgg = head.length >= 4 && head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53
  if (hasOgg || ct.includes('ogg') || ct.includes('opus')) {
    return { codec: 'ogg', kbps: headerBitrateKbps ?? 160, isLossless: false, isDolbyAtmos: false }
  }

  const def = MONOCHROME_QUALITIES[tier]
  if (def.listenParam === 'lossless') {
    return { codec: 'flac', sampleRateHz: 44100, bitDepth: 16, channels: 2, isLossless: true, isDolbyAtmos: false }
  }
  if (def.listenParam === 'high') {
    return { codec: 'aac', kbps: headerBitrateKbps ?? 320, isLossless: false, isDolbyAtmos: false }
  }
  return { codec: 'aac', kbps: headerBitrateKbps ?? 96, isLossless: false, isDolbyAtmos: false }
}

type ProbeOutcome =
  | { kind: 'found'; format: StreamFormat; belowRequest: boolean }
  | { kind: 'session_required' }
  | { kind: 'not_found_on_listen' }
  | { kind: 'retry' }

export class MonochromeSource implements MusicSource {
  readonly configId = 'monochrome'
  readonly kind: SourceKind = 'monochrome'
  readonly displayName = 'Native Lossless'

  constructor(private readonly settings: SettingsStore) {}

  async health(): Promise<SourceHealthResult> {
    const s = this.settings.getAll()
    if (!hasValidMonochromeSession(s.monochrome_session_token, s.monochrome_session_expires_sec)) {
      return { ok: false, detail: 'Session verification required' }
    }
    try {
      const res = await fetch(`${MONOCHROME_API_V2_CATALOG_BASE}/search/tracks?q=test&limit=1`, {
        headers: { 'User-Agent': MONOCHROME_USER_AGENT },
        signal: AbortSignal.timeout(8000)
      })
      return res.ok ? { ok: true, detail: 'Native Lossless Online' } : { ok: false, detail: `HTTP ${res.status}` }
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
  }

  async search(query: string, limit: number = 25): Promise<SourceCandidate[]> {
    const q = (query ?? '').trim()
    if (!q) return []
    const url = `${MONOCHROME_API_V2_CATALOG_BASE}/search/tracks?q=${encodeURIComponent(q)}&limit=${Math.min(25, Math.max(1, limit))}`
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': MONOCHROME_USER_AGENT },
        signal: AbortSignal.timeout(10_000)
      })
      if (!res.ok) {
        log.warn(MONOCHROME_TAG, `Search HTTP ${res.status} for "${q}"`)
        return []
      }
      const body = await res.text()
      return parseCatalogSearchResponse(body, limit)
    } catch (error) {
      log.warn(MONOCHROME_TAG, `Search error for "${q}": ${error instanceof Error ? error.message : String(error)}`)
      return []
    }
  }

  private invalidateSessionIfCurrent(failedToken: string): void {
    const current = this.settings.get('monochrome_session_token')
    if (failedToken && current && current !== failedToken) return
    this.settings.set('monochrome_session_token', '')
    this.settings.set('monochrome_session_expires_sec', 0)
  }

  async stream(trackId: string, request: StreamRequest): Promise<SourceStream | null> {
    if (!trackId || !trackId.trim()) return null
    let s = this.settings.getAll()
    let token = s.monochrome_session_token
    let expires = s.monochrome_session_expires_sec

    if (!hasValidMonochromeSession(token, expires)) {
      log.info(MONOCHROME_TAG, 'Session missing/expired; attempting automatic verification')
      const status = await verifyMonochromeSession({ interactive: false })
      if (!status.hasSession) {
        log.warn(MONOCHROME_TAG, `No valid session available (${status.status}${status.lastError ? `: ${status.lastError}` : ''})`)
        return null
      }
      s = this.settings.getAll()
      token = s.monochrome_session_token
      expires = s.monochrome_session_expires_sec
    } else if (isMonochromeSessionNearExpiry(expires)) {
      void verifyMonochromeSession({ interactive: false }).catch(() => undefined)
    }

    const focus = monochromeQualityFromName(s.monochrome_focus_quality)
    const chain = fallbackChain(focus, request.wantsDolbyAtmos)
    const isSnowflake = isNumericSnowflakeId(trackId)

    for (const tier of chain) {
      const candidates: string[] = []
      candidates.push(buildListenUrl(trackId, tier, token, 0))
      if (MONOCHROME_QUALITIES[tier].listenParam === 'lossless' && isSnowflake) {
        candidates.push(buildDefaultTrackUrl(trackId, token))
      }
      candidates.push(buildListenUrl(trackId, tier, token, 1))

      let skipListenRetries = false
      for (const probeUrl of candidates) {
        if (skipListenRetries && probeUrl.startsWith(MONOCHROME_API_V2_LISTEN_BASE)) continue
        const outcome = await this.probeCandidateUrl(probeUrl, tier, focus, token)
        if (outcome.kind === 'found') {
          return {
            url: probeUrl,
            format: outcome.format,
            headers: { 'User-Agent': MONOCHROME_USER_AGENT },
            belowRequest: outcome.belowRequest,
            durationSec: null,
            sourceConfigId: this.configId
          }
        }
        if (outcome.kind === 'session_required') return null
        if (outcome.kind === 'not_found_on_listen') {
          skipListenRetries = true
          continue
        }
      }
    }
    return null
  }

  private async probeCandidateUrl(
    probeUrl: string,
    tier: MonochromeFocusQuality,
    focusQuality: MonochromeFocusQuality,
    sessionToken: string
  ): Promise<ProbeOutcome> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), MONOCHROME_PROBE_TIMEOUT_MS)
    try {
      const res = await fetch(probeUrl, {
        headers: {
          'User-Agent': MONOCHROME_USER_AGENT,
          Accept: 'audio/*, */*',
          Range: 'bytes=0-63'
        },
        signal: controller.signal
      })
      if (res.status === 401 || res.status === 403) {
        const errBody = await res.text().catch(() => '')
        if (res.status === 401 || errBody.toLowerCase().includes('session_required')) {
          this.invalidateSessionIfCurrent(sessionToken)
          if (getMonochromeSessionStatus().status !== 'INTERACTIVE_REQUIRED') {
            log.warn(MONOCHROME_TAG, `Playback session required/expired (HTTP ${res.status})`)
          }
          return { kind: 'session_required' }
        }
        return { kind: 'retry' }
      }
      if (res.status === 404) {
        return probeUrl.startsWith(MONOCHROME_API_V2_LISTEN_BASE) ? { kind: 'not_found_on_listen' } : { kind: 'retry' }
      }
      if ((!res.ok && res.status !== 206) || res.status === 204) {
        return { kind: 'retry' }
      }
      const contentType = res.headers.get('content-type') ?? ''
      const headerBitrateRaw = res.headers.get('x-bitrate')
      const headerBitrate = headerBitrateRaw ? Number(headerBitrateRaw) || null : null
      const head = new Uint8Array(await res.arrayBuffer())
      const format = parseStreamFormat(head, contentType, tier, headerBitrate)
      if (!format) return { kind: 'retry' }

      const focusDef = MONOCHROME_QUALITIES[focusQuality]
      let belowRequest: boolean
      if (focusDef.isDolbyAtmosTier) belowRequest = format.isDolbyAtmos !== true
      else if (focusDef.isHiResTier) belowRequest = format.isLossless !== true || ((format.bitDepth ?? 16) <= 16 && (format.sampleRateHz ?? 44100) <= 48000)
      else if (focusDef.isLosslessTier) belowRequest = format.isLossless !== true
      else belowRequest = tier !== focusQuality
      return { kind: 'found', format, belowRequest }
    } catch {
      return { kind: 'retry' }
    } finally {
      clearTimeout(timer)
    }
  }
}
