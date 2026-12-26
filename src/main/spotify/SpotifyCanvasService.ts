/* eslint-disable no-control-regex */
/**
 * Port of Android core/data/canvas/SpotifyToken.kt and SpotifyCanvas.kt.
 *
 * Spotify Canvas = looping `.cnvs.mp4` artwork for a track. The flow is:
 *  1. The user signs in to Spotify in an embedded window; the `sp_dc` cookie is saved.
 *  2. A hidden window loads open.spotify.com with that cookie and captures the web player's
 *     `/api/token` response (access token + client id) — exactly like SpotifyToken.kt.
 *  3. A client token is minted at clienttoken.spotify.com using the web player's client version
 *     and the `sp_t` device id.
 *  4. The track URI is found (pathfinder searchTracks, fallback REST search) and the canvas URL is
 *     fetched (pathfinder `canvas` query, fallback canvaz-cache protobuf).
 */
import crypto from 'node:crypto'
import { BrowserWindow, ipcMain, session } from 'electron'
import path from 'node:path'
import { log } from '../logging/logger'
import type { SettingsStore } from '../settings/SettingsStore'

const TAG = 'SpotifyCanvas'

export const PATHFINDER_CANVAS_URL = 'https://api-partner.spotify.com/pathfinder/v2/query'
export const PATHFINDER_SEARCH_URL = 'https://api-partner.spotify.com/pathfinder/v1/query'
export const SEARCH_URL = 'https://api.spotify.com/v1/search'
export const CANVAS_CACHE_URL = 'https://spclient.wg.spotify.com/canvaz-cache/v0/canvases'
export const KNOWN_CANVAS_HASH = '575138ab27cd5c1b3e54da54d0a7cc8d85485402de26340c2145f0f6bb5e7a9f'
export const PATHFINDER_SEARCH_HASH = 'bc1ca2fcd0ba1013a0fc88e6cc4f190af501851e3dafd3e1ef85840297694428'
export const SPOTIFY_APP_UA = 'Spotify/9.0.34.593 iOS/18.4 (iPhone15,3)'
export const CANVAS_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
export const SPOTIFY_LOGIN_URL = 'https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F'
export const SPOTIFY_LOGIN_PARTITION = 'persist:spotify-canvas'
export const CANVAS_URL_REGEX = /https:\/\/[^"'\s\x00-\x1F]+\.cnvs\.mp4/
export const WEB_PLAYER_SCRIPT_REGEX = /https:\/\/open\.spotifycdn\.com\/cdn\/build\/web-player\/[A-Za-z0-9._~-]+\.js/g
export const OPERATION_DECLARATION_REGEX = /["'](\w+)["']\s*,\s*["']query["']\s*,\s*["']([0-9a-f]{64})["']/g
export const TOKEN_HARVEST_TIMEOUT_MS = 20_000
export const TOKEN_DEFAULT_LIFETIME_MS = 3_600_000
export const NETWORK_COOLDOWN_MS = 30_000
const MAX_CANVAS_CACHE = 100

const TOKEN_HOOK_SCRIPT = `(function () {
  if (window.__obsidianTokenHook) return;
  window.__obsidianTokenHook = true;
  var report = function (body) {
    try { window.__obsidianTokenBridge && window.__obsidianTokenBridge.onTokenPayload(body); } catch (e) {}
  };
  var isToken = function (u) {
    try { return String(u).indexOf('/api/token') !== -1; } catch (e) { return false; }
  };
  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = (input && input.url) ? input.url : input;
      var result = origFetch.apply(this, arguments);
      if (isToken(url)) {
        try {
          result.then(function (res) {
            res.clone().text().then(report).catch(function () {});
          }).catch(function () {});
        } catch (e) {}
      }
      return result;
    };
  }
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__obsidianUrl = url;
    return origOpen.apply(this, arguments);
  };
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    try {
      xhr.addEventListener('load', function () {
        if (isToken(xhr.__obsidianUrl)) {
          try { report(xhr.responseText); } catch (e) {}
        }
      });
    } catch (e) {}
    return origSend.apply(this, arguments);
  };
})();`

export { TOKEN_HOOK_SCRIPT }

// ── Pure helpers (unit tested) ────────────────────────────────────────────

export interface SpotifyTokenPayload {
  accessToken: string
  isAnonymous: boolean
  expiresAtMs: number
  clientId: string | null
}

/** Parses the /api/token payload captured from the Spotify web player. */
export function parseSpotifyTokenPayload(raw: string | null | undefined, nowMs: number = Date.now()): SpotifyTokenPayload | null {
  if (!raw || !raw.trim()) return null
  try {
    const root = JSON.parse(raw) as Record<string, unknown>
    const accessToken = String(root.accessToken ?? '').trim()
    if (!accessToken) return null
    const isAnonymous = root.isAnonymous === true
    const rawExpires = Number(root.accessTokenExpirationTimestampMs ?? 0)
    const expiresAtMs = Number.isFinite(rawExpires) && rawExpires > nowMs ? rawExpires : nowMs + TOKEN_DEFAULT_LIFETIME_MS
    const clientId = String(root.clientId ?? '').trim() || null
    return { accessToken, isAnonymous, expiresAtMs, clientId }
  } catch {
    return null
  }
}

export function normalizeCanvasText(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, '')
}

/** Port of SpotifyCanvas.isMatch. */
export function isCanvasMatch(gotName: string, gotArtists: string[], wantName: string, wantArtist: string): boolean {
  const normGot = normalizeCanvasText(gotName)
  const normWant = normalizeCanvasText(wantName)
  if (normGot && normWant && !normGot.includes(normWant) && !normWant.includes(normGot)) return false
  const normWantArtist = normalizeCanvasText(wantArtist)
  if (!normWantArtist) return true
  return gotArtists.some((a) => {
    const normA = normalizeCanvasText(a)
    return normA.length > 0 && (normA.includes(normWantArtist) || normWantArtist.includes(normA))
  })
}

export function buildSearchTracksVariables(title: string, artist: string, album?: string | null): string {
  const searchTerm = [title, artist, album]
    .filter((x): x is string => !!x && x.trim().length > 0)
    .join(' ')
  return JSON.stringify({
    searchTerm,
    offset: 0,
    limit: 10,
    numberOfTopResults: 5,
    includeAudiobooks: false,
    includePreReleases: false
  })
}

export function buildPathfinderSearchUrl(title: string, artist: string, album?: string | null): string {
  const variables = buildSearchTracksVariables(title, artist, album)
  const extensions = JSON.stringify({ persistedQuery: { version: 1, sha256Hash: PATHFINDER_SEARCH_HASH } })
  return `${PATHFINDER_SEARCH_URL}?operationName=searchTracks&variables=${encodeURIComponent(variables)}&extensions=${encodeURIComponent(extensions)}`
}

/** Extracts the first matching track URI from a pathfinder searchTracks response. */
export function parseSearchTracksResponse(body: string, title: string, artist: string): string | null {
  try {
    const root = JSON.parse(body) as Record<string, any>
    const items = root?.data?.searchV2?.tracksV2?.items
    if (!Array.isArray(items)) return null
    for (const entry of items) {
      const item = entry?.item?.data
      if (!item) continue
      const uri = typeof item.uri === 'string' && item.uri.startsWith('spotify:track:') ? item.uri : typeof item.id === 'string' ? `spotify:track:${item.id}` : null
      if (!uri) continue
      const name = String(item.name ?? '')
      const artistNames = Array.isArray(item.artists?.items)
        ? (item.artists.items as { profile?: { name?: string } }[]).map((a) => a?.profile?.name ?? '')
        : []
      if (isCanvasMatch(name, artistNames, title, artist)) return uri
    }
    return null
  } catch {
    return null
  }
}

/** Extracts the first matching track URI from a REST `/v1/search?type=track` response. */
export function parseRestSearchResponse(body: string, title: string, artist: string): string | null {
  try {
    const root = JSON.parse(body) as Record<string, any>
    const items = root?.tracks?.items
    if (!Array.isArray(items)) return null
    for (const track of items) {
      const uri = String(track?.uri ?? '')
      if (!uri.startsWith('spotify:track:')) continue
      const artistNames = Array.isArray(track.artists) ? (track.artists as { name?: string }[]).map((a) => a?.name ?? '') : []
      if (isCanvasMatch(String(track.name ?? ''), artistNames, title, artist)) return uri
    }
    return null
  } catch {
    return null
  }
}

export function parseCanvasPathfinderResponse(body: string): string | null {
  try {
    const root = JSON.parse(body) as Record<string, any>
    const url = String(root?.data?.trackUnion?.canvas?.url ?? '')
    if (url.startsWith('https://') && (url.includes('.mp4') || url.includes('.cnvs.mp4'))) return url
    return null
  } catch {
    return null
  }
}

/** Finds the live `canvas` persisted-query hash inside Spotify web player scripts. */
export function selectCanvasHashFromScripts(scripts: string[]): string | null {
  for (const script of scripts) {
    const re = new RegExp(OPERATION_DECLARATION_REGEX.source, 'g')
    let m: RegExpExecArray | null
    while ((m = re.exec(script)) !== null) {
      if (m[1] === 'canvas') return m[2]
    }
  }
  return null
}

export function parseAppServerConfigClientVersion(html: string): string | null {
  const m = /<script id="appServerConfig" type="text\/plain">([^<]+)<\/script>/.exec(html ?? '')
  if (!m) return null
  try {
    const json = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')) as Record<string, unknown>
    const version = String(json.clientVersion ?? '').trim()
    return version || null
  } catch {
    return null
  }
}

export function extractSetCookieValue(setCookieHeaders: string[], name: string): string | null {
  for (const header of setCookieHeaders) {
    const m = new RegExp(`${name}=([^;]+)`).exec(header)
    if (m) return m[1]
  }
  return null
}

/** Protobuf encoding of the canvaz-cache request: field 1 (track) { field 1 (uri) }. */
export function encodeCanvasRequest(trackUri: string): Buffer {
  const uriBytes = Buffer.from(trackUri, 'utf8')
  const track = Buffer.concat([Buffer.from([0x0a]), encodeVarint(uriBytes.length), uriBytes])
  return Buffer.concat([Buffer.from([0x0a]), encodeVarint(track.length), track])
}

function encodeVarint(value: number): Buffer {
  const bytes: number[] = []
  let v = value >>> 0
  while ((v & ~0x7f) !== 0) {
    bytes.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  bytes.push(v & 0x7f)
  return Buffer.from(bytes)
}

export function extractCanvasUrlFromBytes(bytes: Buffer): string | null {
  const text = bytes.toString('latin1')
  const m = CANVAS_URL_REGEX.exec(text)
  return m ? m[0] : null
}

export function parseWebPlayerScriptUrls(html: string): string[] {
  const found = (html ?? '').match(WEB_PLAYER_SCRIPT_REGEX) ?? []
  return Array.from(new Set(found)).slice(0, 8)
}

// ─── Service ──────────────────────────────���─────────────────────────────────

interface CachedToken {
  accessToken: string
  expiresAtMs: number
  clientId: string | null
}

let settingsRef: SettingsStore | null = null
let cachedToken: CachedToken | null = null
let cachedClientToken: { token: string; expiresAtMs: number } | null = null
let cachedSessionInfo: { clientVersion: string; deviceId: string } | null = null
let liveCanvasHash: string | null = null
let harvestWindow: BrowserWindow | null = null
let harvestResolver: ((payload: SpotifyTokenPayload | null) => void) | null = null
let ipcInstalled = false
const canvasCache = new Map<string, string | null>()

export function initSpotifyCanvasService(settings: SettingsStore): void {
  settingsRef = settings
  if (ipcInstalled) return
  ipcInstalled = true
  ipcMain.on('spotify-token:payload', (event, payload: string) => {
    if (!harvestWindow || event.sender !== harvestWindow.webContents) return
    const parsed = parseSpotifyTokenPayload(typeof payload === 'string' ? payload : null)
    if (parsed && !parsed.isAnonymous && parsed.accessToken) {
      const resolve = harvestResolver
      harvestResolver = null
      if (resolve) resolve(parsed)
    }
  })
}

export function getSpotifyStatus(): { connected: boolean; canvasEnabled: boolean } {
  const settings = settingsRef?.getAll()
  return {
    connected: !!(settings?.spotify_spdc_token && settings.spotify_spdc_token.trim()),
    canvasEnabled: settings?.show_canvas === true
  }
}

async function setSpotifyCookie(ses: Electron.Session, cookieValue: string): Promise<void> {
  const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365
  await ses.cookies.set({
    url: 'https://open.spotify.com/',
    name: 'sp_dc',
    value: cookieValue,
    domain: '.spotify.com',
    path: '/',
    secure: true,
    httpOnly: true,
    expirationDate
  })
}

/**
 * Opens an embedded Spotify login window and captures the `sp_dc` cookie once the user
 * reaches open.spotify.com. Resolves with true when connected.
 */
export function connectSpotify(parent: BrowserWindow | null): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const ses = session.fromPartition(SPOTIFY_LOGIN_PARTITION)
    const win = new BrowserWindow({
      width: 540,
      height: 760,
      parent: parent ?? undefined,
      modal: parent != null,
      title: 'Connect Spotify (Canvas)',
      autoHideMenuBar: true,
      backgroundColor: '#0b0b0c',
      webPreferences: { session: ses, contextIsolation: true, sandbox: true, nodeIntegration: false }
    })
    win.webContents.setUserAgent(CANVAS_USER_AGENT)
    ses.setUserAgent(CANVAS_USER_AGENT)
    let done = false
    const finish = (connected: boolean): void => {
      if (done) return
      done = true
      if (!win.isDestroyed()) win.destroy()
      resolve(connected)
    }
    const check = async (): Promise<void> => {
      if (done) return
      const url = win.webContents.getURL()
      if (!url.startsWith('https://open.spotify.com')) return
      try {
        const cookies = await ses.cookies.get({ domain: 'spotify.com' })
        const spdc = cookies.find((c) => c.name === 'sp_dc' && c.value)
        if (spdc) {
          settingsRef?.set('spotify_spdc_token', spdc.value)
          log.info(TAG, 'Spotify Canvas connected (sp_dc saved)')
          finish(true)
        }
      } catch (error) {
        log.warn(TAG, `Could not read Spotify cookies: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    win.webContents.on('did-navigate', () => void check())
    win.webContents.on('did-navigate-in-page', () => void check())
    win.webContents.on('did-finish-load', () => void check())
    win.on('closed', () => finish(false))
    win.loadURL(SPOTIFY_LOGIN_URL).catch(() => finish(false))
  })
}

export async function disconnectSpotify(): Promise<boolean> {
  settingsRef?.set('spotify_spdc_token', '')
  cachedToken = null
  cachedClientToken = null
  cachedSessionInfo = null
  canvasCache.clear()
  try {
    const ses = session.fromPartition(SPOTIFY_LOGIN_PARTITION)
    await ses.clearStorageData({ storages: ['cookies', 'localstorage'] })
  } catch {
    // ignore
  }
  return true
}

/** Loads open.spotify.com with the sp_dc cookie in a hidden window and captures /api/token. */
async function harvestAccessToken(cookie: string): Promise<SpotifyTokenPayload | null> {
  if (cachedToken && Date.now() < cachedToken.expiresAtMs - 30_000) {
    return { accessToken: cachedToken.accessToken, isAnonymous: false, expiresAtMs: cachedToken.expiresAtMs, clientId: cachedToken.clientId }
  }
  const ses = session.fromPartition(SPOTIFY_LOGIN_PARTITION)
  await setSpotifyCookie(ses, cookie)
  ses.setUserAgent(CANVAS_USER_AGENT)
  const win = new BrowserWindow({
    show: false,
    width: 480,
    height: 640,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, '../preload/spotifyCanvas.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  win.webContents.setUserAgent(CANVAS_USER_AGENT)
  harvestWindow = win
  const payloadPromise = new Promise<SpotifyTokenPayload | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), TOKEN_HARVEST_TIMEOUT_MS)
    harvestResolver = (payload) => {
      clearTimeout(timer)
      resolve(payload)
    }
  })
  const injectHook = (): void => {
    win.webContents.executeJavaScript(TOKEN_HOOK_SCRIPT).catch(() => undefined)
  }
  win.webContents.on('did-finish-load', injectHook)
  win.webContents.on('did-navigate', injectHook)
  try {
    await win.loadURL('https://open.spotify.com/').catch(() => undefined)
    const payload = await payloadPromise
    if (payload && !payload.isAnonymous && payload.accessToken) {
      cachedToken = { accessToken: payload.accessToken, expiresAtMs: payload.expiresAtMs, clientId: payload.clientId }
      log.info(TAG, `Harvested Spotify access token (expires in ${Math.max(0, Math.round((payload.expiresAtMs - Date.now()) / 1000))}s)`)
      return payload
    }
    log.warn(TAG, 'Spotify token harvest failed or returned an anonymous token')
    return null
  } finally {
    harvestResolver = null
    harvestWindow = null
    if (!win.isDestroyed()) win.destroy()
  }
}

async function fetchSpotifySessionInfo(cookie: string): Promise<{ clientVersion: string; deviceId: string } | null> {
  if (cachedSessionInfo) return cachedSessionInfo
  try {
    const res = await fetch('https://open.spotify.com/', { headers: { 'User-Agent': CANVAS_USER_AGENT, Cookie: `sp_dc=${cookie}` }, signal: AbortSignal.timeout(12_000) })
    const html = await res.text()
    const spT = extractSetCookieValue(res.headers.getSetCookie?.() ?? [], 'sp_t')
    const clientVersion = parseAppServerConfigClientVersion(html)
    if (!clientVersion) return null
    cachedSessionInfo = { clientVersion, deviceId: spT ?? crypto.randomUUID() }
    return cachedSessionInfo
  } catch {
    return null
  }
}

async function mintClientToken(cookie: string): Promise<string | null> {
  if (cachedClientToken && Date.now() < cachedClientToken.expiresAtMs - 30_000) return cachedClientToken.token
  const clientId = cachedToken?.clientId
  if (!clientId) return null
  const info = await fetchSpotifySessionInfo(cookie)
  if (!info) return null
  const payload = JSON.stringify({
    client_data: {
      client_version: info.clientVersion,
      client_id: clientId,
      js_sdk_data: {
        device_brand: 'unknown',
        device_model: 'unknown',
        os: 'windows',
        os_version: '',
        device_id: info.deviceId,
        device_type: 'computer'
      }
    }
  })
  try {
    const res = await fetch('https://clienttoken.spotify.com/v1/clienttoken', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': CANVAS_USER_AGENT },
      body: payload,
      signal: AbortSignal.timeout(12_000)
    })
    if (!res.ok) return null
    const root = (await res.json()) as Record<string, any>
    if (root.response_type !== 'RESPONSE_GRANTED_TOKEN_RESPONSE') {
      log.warn(TAG, `client-token request rejected: ${String(root.response_type ?? '')}`)
      return null
    }
    const token = String(root.granted_token?.token ?? '')
    if (!token) return null
    const ttlSeconds = Number(root.granted_token?.expires_after_seconds ?? 3600) || 3600
    cachedClientToken = { token, expiresAtMs: Date.now() + ttlSeconds * 1000 }
    return token
  } catch {
    return null
  }
}

async function searchTrackUri(token: string, clientToken: string, title: string, artist: string, album?: string | null): Promise<string | null> {
  // Pathfinder searchTracks
  try {
    const res = await fetch(buildPathfinderSearchUrl(title, artist, album), {
      headers: {
        Authorization: `Bearer ${token}`,
        'Client-Token': clientToken,
        'App-platform': 'WebPlayer',
        Accept: 'application/json',
        'User-Agent': CANVAS_USER_AGENT
      },
      signal: AbortSignal.timeout(12_000)
    })
    if (res.ok) {
      const uri = parseSearchTracksResponse(await res.text(), title, artist)
      if (uri) return uri
    }
  } catch {
    // fall back to REST
  }
  // REST search fallback
  try {
    const q = [`${title} ${artist}`]
    const url = `${SEARCH_URL}?q=${encodeURIComponent(q[0])}&type=track&limit=5`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'Client-Token': clientToken, 'User-Agent': CANVAS_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000)
    })
    if (!res.ok) return null
    return parseRestSearchResponse(await res.text(), title, artist)
  } catch {
    return null
  }
}

async function lookupLiveCanvasHash(): Promise<string | null> {
  try {
    const htmlRes = await fetch('https://open.spotify.com/', { headers: { 'User-Agent': CANVAS_USER_AGENT }, signal: AbortSignal.timeout(12_000) })
    const html = await htmlRes.text()
    const scripts = parseWebPlayerScriptUrls(html)
    const bodies: string[] = []
    for (const url of scripts) {
      try {
        const r = await fetch(url, { headers: { 'User-Agent': CANVAS_USER_AGENT }, signal: AbortSignal.timeout(12_000) })
        if (r.ok) bodies.push(await r.text())
      } catch {
        // try next
      }
    }
    return selectCanvasHashFromScripts(bodies)
  } catch {
    return null
  }
}

async function fetchCanvasUrl(token: string, clientToken: string, trackUri: string): Promise<string | null> {
  // 1) Pathfinder canvas query
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const hash = attempt === 0 ? (liveCanvasHash ?? KNOWN_CANVAS_HASH) : ((await lookupLiveCanvasHash()) ?? KNOWN_CANVAS_HASH)
      if (attempt === 1) liveCanvasHash = hash
      const body = JSON.stringify({
        operationName: 'canvas',
        variables: { trackUri },
        extensions: { persistedQuery: { version: 1, sha256Hash: hash } }
      })
      const res = await fetch(PATHFINDER_CANVAS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Client-Token': clientToken,
          'App-platform': 'WebPlayer',
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': CANVAS_USER_AGENT
        },
        body,
        signal: AbortSignal.timeout(12_000)
      })
      if (!res.ok) break
      const text = await res.text()
      if (/PersistedQueryNotFound/i.test(text) && attempt === 0) continue
      const url = parseCanvasPathfinderResponse(text)
      if (url) return url
      break
    } catch {
      break
    }
  }
  // 2) canvaz-cache protobuf fallback
  try {
    const body = encodeCanvasRequest(trackUri)
    const res = await fetch(CANVAS_CACHE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Client-Token': clientToken,
        'App-platform': 'WebPlayer',
        Accept: 'application/protobuf',
        'Accept-Language': 'en',
        'Content-Type': 'application/protobuf',
        'User-Agent': SPOTIFY_APP_UA
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(12_000)
    })
    if (!res.ok) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    return extractCanvasUrlFromBytes(bytes)
  } catch {
    return null
  }
}

/**
 * Returns the Spotify Canvas video URL for a track, or null. Respects the `show_canvas` setting
 * and requires a connected Spotify account (sp_dc cookie).
 */
export async function getCanvasUrl(track: { videoId?: string; title: string; artist: string; album?: string | null }): Promise<{ url: string | null }> {
  const settings = settingsRef?.getAll()
  if (!settings || settings.show_canvas !== true) return { url: null }
  const cookie = (settings.spotify_spdc_token ?? '').trim()
  if (!cookie) return { url: null }
  const key = `${track.title}|${track.artist}`.toLowerCase()
  if (canvasCache.has(key)) return { url: canvasCache.get(key) ?? null }
  try {
    const payload = await harvestAccessToken(cookie)
    if (!payload) {
      canvasCache.set(key, null)
      return { url: null }
    }
    const clientToken = await mintClientToken(cookie)
    if (!clientToken) {
      canvasCache.set(key, null)
      return { url: null }
    }
    const uri = await searchTrackUri(payload.accessToken, clientToken, track.title, track.artist, track.album ?? null)
    if (!uri) {
      canvasCache.set(key, null)
      return { url: null }
    }
    const url = await fetchCanvasUrl(payload.accessToken, clientToken, uri)
    canvasCache.set(key, url)
    while (canvasCache.size > MAX_CANVAS_CACHE) {
      const first = canvasCache.keys().next().value
      if (first === undefined) break
      canvasCache.delete(first)
    }
    if (url) log.info(TAG, `Canvas found for "${track.title}"`)
    return { url }
  } catch (error) {
    log.warn(TAG, `Canvas lookup failed: ${error instanceof Error ? error.message : String(error)}`)
    return { url: null }
  }
}

export function resetSpotifyCanvasForTests(): void {
  cachedToken = null
  cachedClientToken = null
  cachedSessionInfo = null
  liveCanvasHash = null
  canvasCache.clear()
}
