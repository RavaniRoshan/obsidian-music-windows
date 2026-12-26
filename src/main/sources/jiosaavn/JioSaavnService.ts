import crypto from 'node:crypto'
import { log } from '../../logging/logger'

/**
 * Port of Android core/sources/jiosaavn/JioSaavnService.kt.
 * Public JioSaavn web API: search.getResults + song.getDetails, DES-ECB encrypted media URL.
 */

const TAG = 'JioSaavn'
export const BASE_URL = 'https://www.jiosaavn.com/api.php'
export const COOLDOWN_MS = 45_000
export const FAILURE_THRESHOLD = 3
export const JIOSAAVN_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'

export interface SaavnSongItem {
  id: string
  title: string
  artist: string
  album: string
  durationSec: number | null
  image: string
  encryptedMediaUrl: string
  supports320: boolean
  isExplicit: boolean
}

export interface SaavnStream {
  url: string
  kbps: number | null
}

let cooldownUntilMs = 0
let consecutiveFailures = 0

export function isCoolingDown(nowMs: number = Date.now()): boolean {
  return nowMs < cooldownUntilMs
}

export function recordSuccess(): void {
  consecutiveFailures = 0
  cooldownUntilMs = 0
}

export function recordFailure(nowMs: number = Date.now()): void {
  const next = consecutiveFailures + 1
  if (next >= FAILURE_THRESHOLD) {
    cooldownUntilMs = nowMs + COOLDOWN_MS
    consecutiveFailures = 0
  } else {
    consecutiveFailures = next
  }
}

export function resetJioSaavnStateForTests(): void {
  cooldownUntilMs = 0
  consecutiveFailures = 0
}

async function fetchSaavnJson(url: string, actionLabel: string): Promise<Record<string, any> | null> {
  if (isCoolingDown()) return null
  let lastError: unknown = null
  for (let attempt = 0; attempt <= 1; attempt++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': JIOSAAVN_USER_AGENT,
          Accept: 'application/json',
          'X-Forwarded-For': '49.36.0.1'
        },
        signal: controller.signal
      })
      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) recordFailure()
        return null
      }
      const body = await res.text()
      const json = JSON.parse(body) as Record<string, any>
      recordSuccess()
      return json
    } catch (error) {
      lastError = error
      const retryable = error instanceof Error && (error.name === 'AbortError' || /socket|timeout/i.test(error.message))
      if (attempt === 0 && retryable) {
        await new Promise((r) => setTimeout(r, 250))
        continue
      }
      break
    } finally {
      clearTimeout(timer)
    }
  }
  recordFailure()
  log.warn(TAG, `Saavn ${actionLabel} error: ${lastError instanceof Error ? lastError.message : String(lastError)}`)
  return null
}

/** DES/ECB/PKCS5 decrypt of JioSaavn's encrypted_media_url using the well-known 8-byte key. */
export function decryptSaavnUrl(encryptedUrl: string): string {
  if (!encryptedUrl || !encryptedUrl.trim()) return ''
  try {
    const key = Buffer.from('38346591', 'utf8')
    // OpenSSL 3 in Node 24 no longer ships the legacy single-DES provider, so use 3DES-EDE
    // with K1 = K2 = K3, which is mathematically identical to single DES.
    const decipher = crypto.createDecipheriv('des-ede3-ecb', Buffer.concat([key, key, key]), null)
    decipher.setAutoPadding(true)
    const decoded = Buffer.from(encryptedUrl.trim(), 'base64')
    const decrypted = Buffer.concat([decipher.update(decoded), decipher.final()])
    return decrypted.toString('utf8').trim()
  } catch (error) {
    log.error(TAG, `URL decryption failed: ${error instanceof Error ? error.message : String(error)}`)
    return ''
  }
}

export function selectBestSaavnStream(decryptedUrl: string, supports320: boolean): SaavnStream | null {
  if (!decryptedUrl) return null
  const rendition = /_(48|96|160|320)\.(mp4|aac|mp3)(?=[?#]|$)/i.exec(decryptedUrl)
  if (!rendition) return { url: decryptedUrl, kbps: null }
  const offered = Number(rendition[1])
  if (!supports320) return { url: decryptedUrl, kbps: offered }
  const ext = rendition[2]
  const replaced = decryptedUrl.slice(0, rendition.index) + `_320.${ext}` + decryptedUrl.slice(rendition.index + rendition[0].length)
  return { url: replaced, kbps: 320 }
}

export async function searchSaavnSongs(query: string): Promise<SaavnSongItem[]> {
  const trimmed = (query ?? '').trim()
  if (!trimmed) return []
  const url =
    `${BASE_URL}?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=android&q=${encodeURIComponent(trimmed)}&p=1&n=10`
  const json = await fetchSaavnJson(url, 'search')
  if (!json) return []
  const resultsArr = Array.isArray(json.results) ? (json.results as Record<string, any>[]) : []
  const items: SaavnSongItem[] = []
  for (const obj of resultsArr) {
    if (!obj || typeof obj !== 'object') continue
    const moreInfo = (obj.more_info ?? {}) as Record<string, any>
    const artistMap = (moreInfo.artistMap ?? {}) as Record<string, any>
    const primaryArtists = Array.isArray(artistMap.primary_artists) ? (artistMap.primary_artists as Record<string, any>[]) : []
    const artists = primaryArtists
      .map((a) => String(a?.name ?? '').trim())
      .filter((n) => n.length > 0)
    const artistName = artists.length > 0 ? artists.join(', ') : String(obj.artist ?? 'Unknown Artist')
    const durSec = Number.parseInt(String(moreInfo.duration ?? ''), 10)
    const has320 = String(moreInfo['320kbps'] ?? 'false').toLowerCase() === 'true'
    const encUrl = String(moreInfo.encrypted_media_url ?? '')
    const explicit = String(obj.explicit_content ?? '0') === '1'
    items.push({
      id: String(obj.id ?? ''),
      title: String(obj.title ?? ''),
      artist: artistName,
      album: String(moreInfo.album ?? ''),
      durationSec: Number.isFinite(durSec) ? durSec : null,
      image: String(obj.image ?? '').replace(/150x150|50x50/g, '500x500'),
      encryptedMediaUrl: encUrl,
      supports320: has320,
      isExplicit: explicit
    })
  }
  return items
}

export async function getSaavnStreamUrl(saavnSongId: string): Promise<SaavnStream | null> {
  const url = `${BASE_URL}?__call=song.getDetails&_format=json&_marker=0&api_version=4&ctx=android&pids=${encodeURIComponent(saavnSongId)}`
  const json = await fetchSaavnJson(url, 'getStreamUrl')
  if (!json) return null
  let songObj: Record<string, any> | null = null
  if (Array.isArray(json.songs) && json.songs.length > 0) songObj = json.songs[0] as Record<string, any>
  else if (json[saavnSongId] && typeof json[saavnSongId] === 'object') songObj = json[saavnSongId] as Record<string, any>
  else {
    const keys = Object.keys(json)
    if (keys.length > 0 && typeof json[keys[0]] === 'object') songObj = json[keys[0]] as Record<string, any>
  }
  if (!songObj) return null
  const moreInfo = (songObj.more_info ?? {}) as Record<string, any>
  const encUrl = String(moreInfo.encrypted_media_url ?? '')
  const has320 = String(moreInfo['320kbps'] ?? 'false').toLowerCase() === 'true'
  const decrypted = decryptSaavnUrl(encUrl)
  return selectBestSaavnStream(decrypted, has320)
}
