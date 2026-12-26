/**
 * Port of Android features/auth/YouTubeLoginDialog.kt.
 *
 * Opens Google's YouTube Music sign-in page in an embedded browser window. Once the window lands
 * on https://music.youtube.com with a SAPISID cookie and the page reports LOGGED_IN, the cookie
 * jar is captured, the account menu is fetched with a SAPISIDHASH header, and the session is saved.
 */
import { BrowserWindow, session } from 'electron'
import {
  buildCookieHeader,
  extractSapisid,
  generateSapisidHash,
  getAccountPublic,
  hasApiSid,
  parseAccountMenuJson,
  saveAccount,
  signOut,
  type ParsedAccountInfo,
  type YouTubeAccountPublic
} from '../account/YouTubeAccountManager'
import { log } from '../logging/logger'

const TAG = 'YouTubeLogin'

export const YOUTUBE_LOGIN_PARTITION = 'persist:youtube-login'
export const MUSIC_ORIGIN = 'https://music.youtube.com'
export const LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F'
export const WEB_REMIX_CLIENT_VERSION = '1.20260707.12.00'
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

export const YTCFG_PROBE = `(function () {
  try {
    if (!window.ytcfg || !window.ytcfg.get) return null;
    var get = function (key) {
      var value = window.ytcfg.get(key);
      return (value === undefined || value === null || value === '') ? null : String(value);
    };
    return JSON.stringify({
      loggedIn: String(!!window.ytcfg.get('LOGGED_IN')),
      visitorData: get('VISITOR_DATA'),
      clientVersion: get('INNERTUBE_CLIENT_VERSION'),
      authUser: get('SESSION_INDEX'),
      pageId: get('DELEGATED_SESSION_ID')
    });
  } catch (e) {
    return null;
  }
})()`

export interface YtcfgProbe {
  loggedIn: boolean
  visitorData: string | null
  clientVersion: string | null
  authUser: string | null
  pageId: string | null
}

export function parseYtcfgProbe(raw: unknown): YtcfgProbe | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>
    const val = (k: string): string | null => {
      const v = obj[k]
      if (v === null || v === undefined || v === 'null' || v === '') return null
      return String(v)
    }
    return {
      loggedIn: String(obj.loggedIn) === 'true',
      visitorData: val('visitorData'),
      clientVersion: val('clientVersion'),
      authUser: val('authUser'),
      pageId: val('pageId')
    }
  } catch {
    return null
  }
}

/**
 * POST https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false with the
 * WEB_REMIX client context (clientName WEB_REMIX, clientVersion 1.20260707.12.00) and the
 * API's SAPISIDHASH Authorization header.
 */
export async function fetchAccountMenu(
  cookie: string,
  opts: { authUser?: string | null; pageId?: string | null; visitorData?: string | null } = {}
): Promise<ParsedAccountInfo> {
  const body = JSON.stringify({
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: WEB_REMIX_CLIENT_VERSION,
        hl: 'en',
        gl: 'US'
      },
      user: { lockedSafetyMode: false },
      request: { useSsl: true }
    }
  })
  const headers: Record<string, string> = {
    'User-Agent': BROWSER_USER_AGENT,
    'X-Origin': MUSIC_ORIGIN,
    Origin: MUSIC_ORIGIN,
    Referer: `${MUSIC_ORIGIN}/`,
    'X-YouTube-Client-Name': '67',
    'X-YouTube-Client-Version': WEB_REMIX_CLIENT_VERSION,
    Cookie: cookie,
    'Content-Type': 'application/json'
  }
  if (opts.authUser) headers['X-Goog-AuthUser'] = opts.authUser
  if (opts.pageId) headers['X-Goog-PageId'] = opts.pageId
  if (opts.visitorData) headers['X-Goog-Visitor-Id'] = opts.visitorData
  const sapisid = extractSapisid(cookie)
  if (sapisid) headers.Authorization = generateSapisidHash(sapisid, MUSIC_ORIGIN)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const res = await fetch(`${MUSIC_ORIGIN}/youtubei/v1/account/account_menu?prettyPrint=false`, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    })
    if (res.status === 401 || res.status === 403) {
      throw new Error(`YouTube rejected the sign-in session (HTTP ${res.status})`)
    }
    if (!res.ok) {
      throw new Error(`YouTube account check failed (HTTP ${res.status})`)
    }
    const text = await res.text()
    const parsed = parseAccountMenuJson(text)
    if (!parsed || !parsed.name) {
      throw new Error('YouTube did not return account details for this session')
    }
    return parsed
  } finally {
    clearTimeout(timer)
  }
}

/** Clears the login window's cookies and the saved account. */
export async function signOutYouTube(): Promise<void> {
  signOut()
  try {
    const ses = session.fromPartition(YOUTUBE_LOGIN_PARTITION)
    await ses.clearStorageData({ storages: ['cookies', 'localstorage'] })
  } catch (error) {
    log.warn(TAG, `Could not clear login session: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Opens the sign-in window. Resolves with the signed-in account, or null if the user closed the
 * window before completing sign-in.
 */
export function openYouTubeLoginWindow(parent: BrowserWindow | null): Promise<YouTubeAccountPublic | null> {
  return new Promise<YouTubeAccountPublic | null>((resolve) => {
    const ses = session.fromPartition(YOUTUBE_LOGIN_PARTITION)
    ses.setUserAgent(BROWSER_USER_AGENT)

    const win = new BrowserWindow({
      width: 520,
      height: 780,
      parent: parent ?? undefined,
      modal: parent != null,
      title: 'Sign in to YouTube Music',
      autoHideMenuBar: true,
      backgroundColor: '#0b0b0c',
      webPreferences: {
        session: ses,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    })
    win.webContents.setUserAgent(BROWSER_USER_AGENT)

    let finished = false
    let checking = false

    const finish = (result: YouTubeAccountPublic | null): void => {
      if (finished) return
      finished = true
      if (!win.isDestroyed()) win.destroy()
      resolve(result)
    }

    const checkSession = async (): Promise<void> => {
      if (finished || checking) return
      const url = win.webContents.getURL()
      if (!url.startsWith(MUSIC_ORIGIN)) return
      checking = true
      try {
        const cookies = await ses.cookies.get({ domain: 'youtube.com' })
        const cookie = buildCookieHeader(cookies.map((c) => ({ name: c.name, value: c.value })))
        if (!hasApiSid(cookie)) return
        const probeRaw = await win.webContents.executeJavaScript(YTCFG_PROBE).catch(() => null)
        const probe = parseYtcfgProbe(probeRaw)
        if (!probe || !probe.loggedIn) return
        win.setTitle('Signing in & loading profile…')
        const info = await fetchAccountMenu(cookie, {
          authUser: probe.authUser,
          pageId: probe.pageId,
          visitorData: probe.visitorData
        })
        saveAccount({
          name: info.name,
          email: info.email,
          avatarUrl: info.avatarUrl,
          cookie,
          authUser: probe.authUser,
          pageId: probe.pageId,
          visitorData: probe.visitorData
        })
        log.info(TAG, `Signed in to YouTube as "${info.name}"`)
        finish(getAccountPublic())
      } catch (error) {
        log.warn(TAG, `Sign-in check failed: ${error instanceof Error ? error.message : String(error)}`)
        if (!finished && !win.isDestroyed()) win.setTitle('Sign in to YouTube Music')
      } finally {
        checking = false
      }
    }

    win.webContents.on('did-navigate', () => void checkSession())
    win.webContents.on('did-navigate-in-page', () => void checkSession())
    win.webContents.on('did-finish-load', () => void checkSession())
    win.on('closed', () => {
      if (!finished) {
        finished = true
        resolve(null)
      }
    })
    win.loadURL(LOGIN_URL).catch((error) => {
      log.warn(TAG, `Could not load sign-in page: ${error.message}`)
      finish(null)
    })
  })
}
