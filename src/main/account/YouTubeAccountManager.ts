/**
 * Port of Android core/data/local/UserAccountManager.kt (+ the account menu parser from
 * UserAccountManager companion).
 *
 * Stores the YouTube session captured from the embedded login window in
 * `<userData>/youtube-session.json` (the Android app uses a separate SharedPreferences file).
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { EVENTS } from '../../shared/ipc'
import { broadcast } from '../events'
import { log } from '../logging/logger'
import type { YouTubeAccountPublic } from '../../shared/account'

export type { YouTubeAccountPublic }

const TAG = 'YouTubeAccount'

export interface YouTubeAccountRecord {
  cookie: string
  name: string
  email: string
  avatarUrl: string
  authUser: string | null
  pageId: string | null
  visitorData: string | null
  needsRelogin: boolean
  savedAt: number
}

export interface ParsedAccountInfo {
  name: string
  email: string
  avatarUrl: string
}

export interface CookieEntry {
  name: string
  value: string
}

export const API_SID_NAMES = ['SAPISID', '__Secure-3PAPISID', '__Secure-1PAPISID']
export const DEFAULT_ACCOUNT_ORIGIN = 'https://music.youtube.com'
export const ACCOUNT_FILE_NAME = 'youtube-session.json'

let sessionFile: string | null = null
let account: YouTubeAccountRecord | null = null

/** True when the cookie header contains one of the API SID cookies (`SAPISID` family). */
export function hasApiSid(cookieHeader: string): boolean {
  if (!cookieHeader) return false
  return cookieHeader.split(';').some((entry) => {
    const name = entry.slice(0, Math.max(0, entry.indexOf('='))).trim()
    const value = entry.slice(entry.indexOf('=') + 1).trim()
    return API_SID_NAMES.includes(name) && value.length > 0
  })
}

export function extractSapisid(cookie: string): string | null {
  if (!cookie) return null
  const jar = new Map<string, string>()
  for (const entry of cookie.split(';')) {
    const idx = entry.indexOf('=')
    if (idx < 0) continue
    jar.set(entry.slice(0, idx).trim(), entry.slice(idx + 1).trim())
  }
  for (const name of API_SID_NAMES) {
    const v = jar.get(name)
    if (v && v.length > 0) return v
  }
  return null
}

/** `SAPISIDHASH <timestamp>_<sha1(timestamp sapisid origin)>` (Android UserAccountManager.generateSapisidHash). */
export function generateSapisidHash(sapisid: string, origin: string = DEFAULT_ACCOUNT_ORIGIN, nowMs: number = Date.now()): string {
  const timestamp = Math.floor(nowMs / 1000)
  const digest = crypto.createHash('sha1').update(`${timestamp} ${sapisid} ${origin}`).digest('hex')
  return `SAPISIDHASH ${timestamp}_${digest}`
}

/** Builds a cookie header string from Electron cookies (skips empty values, dedupes by name). */
export function buildCookieHeader(cookies: CookieEntry[]): string {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const c of cookies ?? []) {
    if (!c || !c.name || c.value === undefined || c.value === null) continue
    if (String(c.value).length === 0) continue
    if (seen.has(c.name)) continue
    seen.add(c.name)
    parts.push(`${c.name}=${c.value}`)
  }
  return parts.join('; ')
}

function extractRunsText(obj: Record<string, any> | null | undefined): string {
  if (!obj) return ''
  const runs = obj.runs
  if (Array.isArray(runs) && runs.length > 0) {
    const text = runs.map((r: Record<string, any>) => String(r?.text ?? '')).join('').trim()
    if (text) return text
  }
  return String(obj.simpleText ?? '').trim()
}

function extractThumbnail(accountPhoto: Record<string, any> | null | undefined): string {
  if (!accountPhoto) return ''
  const thumbnails = accountPhoto.thumbnails
  if (!Array.isArray(thumbnails)) return ''
  let bestUrl = ''
  let maxWidth = 0
  for (const thumb of thumbnails as Record<string, any>[]) {
    if (!thumb) continue
    const url = String(thumb.url ?? '')
    const width = Number(thumb.width ?? 0)
    if (width >= maxWidth && url) {
      maxWidth = width
      bestUrl = url
    }
  }
  if (!bestUrl && thumbnails.length > 0) bestUrl = String((thumbnails[0] as Record<string, any>)?.url ?? '')
  if (bestUrl.startsWith('//')) bestUrl = `https:${bestUrl}`
  return bestUrl
}

function findActiveAccountHeader(node: unknown, depth: number = 0): Record<string, any> | null {
  if (!node || typeof node !== 'object' || depth > 12) return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findActiveAccountHeader(item, depth + 1)
      if (found) return found
    }
    return null
  }
  const obj = node as Record<string, any>
  if (obj.activeAccountHeaderRenderer && typeof obj.activeAccountHeaderRenderer === 'object') {
    return obj.activeAccountHeaderRenderer as Record<string, any>
  }
  for (const key of Object.keys(obj)) {
    const value = obj[key]
    if (value && typeof value === 'object') {
      const found = findActiveAccountHeader(value, depth + 1)
      if (found) return found
    }
  }
  return null
}

/** Port of UserAccountManager.parseAccountMenuJson. */
export function parseAccountMenuJson(jsonStr: string): ParsedAccountInfo | null {
  if (!jsonStr || !jsonStr.trim()) return null
  try {
    const root = JSON.parse(jsonStr) as Record<string, any>
    const header = findActiveAccountHeader(root)
    if (!header) return null
    const name = extractRunsText(header.accountName)
    if (!name) return null
    const email =
      extractRunsText(header.email) ||
      String(header.email?.simpleText ?? '').trim() ||
      extractRunsText(header.channelHandle) ||
      String(header.channelHandle?.simpleText ?? '').trim()
    const avatarUrl = extractThumbnail(header.accountPhoto)
    return { name, email, avatarUrl }
  } catch (error) {
    log.error(TAG, `Error parsing account menu JSON: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

// ── Persistence ────────────────────────────────────────────────────────────

function loadFromDisk(): YouTubeAccountRecord | null {
  if (!sessionFile) return null
  try {
    if (!fs.existsSync(sessionFile)) return null
    const raw = JSON.parse(fs.readFileSync(sessionFile, 'utf8')) as Partial<YouTubeAccountRecord>
    if (!raw || typeof raw.cookie !== 'string' || !raw.cookie.trim()) return null
    return {
      cookie: raw.cookie,
      name: String(raw.name ?? '').trim() || 'YouTube User',
      email: String(raw.email ?? ''),
      avatarUrl: String(raw.avatarUrl ?? ''),
      authUser: raw.authUser ? String(raw.authUser) : null,
      pageId: raw.pageId ? String(raw.pageId) : null,
      visitorData: raw.visitorData ? String(raw.visitorData) : null,
      needsRelogin: raw.needsRelogin === true,
      savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0
    }
  } catch (error) {
    log.warn(TAG, `Could not read ${sessionFile}: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

function persist(): void {
  if (!sessionFile) return
  try {
    fs.mkdirSync(path.dirname(sessionFile), { recursive: true })
    if (account == null) {
      if (fs.existsSync(sessionFile)) fs.rmSync(sessionFile, { force: true })
      return
    }
    const tmp = `${sessionFile}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(account, null, 2), 'utf8')
    fs.renameSync(tmp, sessionFile)
  } catch (error) {
    log.error(TAG, `Could not save ${sessionFile}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function notify(): void {
  broadcast(EVENTS.youtubeAccountChanged, getAccountPublic())
}

export function initYouTubeAccount(userDataDir: string): void {
  sessionFile = path.join(userDataDir, ACCOUNT_FILE_NAME)
  account = loadFromDisk()
  if (account && account.needsRelogin === false && !hasApiSid(account.cookie)) {
    account = { ...account, needsRelogin: true }
    persist()
  }
  log.info(TAG, account ? `Loaded YouTube account "${account.name}"${account.needsRelogin ? ' (needs re-login)' : ''}` : 'No YouTube account saved')
}

export function getAccountFile(): string | null {
  return sessionFile
}

export function getAccount(): YouTubeAccountRecord | null {
  return account
}

export function getAccountPublic(): YouTubeAccountPublic {
  if (!account) return { signedIn: false, name: '', email: '', avatarUrl: '', needsRelogin: false }
  return {
    signedIn: !account.needsRelogin && hasApiSid(account.cookie),
    name: account.name,
    email: account.email,
    avatarUrl: account.avatarUrl,
    needsRelogin: account.needsRelogin
  }
}

export function hasValidSessionCookie(): boolean {
  if (!account) return false
  if (account.needsRelogin) return false
  return hasApiSid(account.cookie)
}

/** Returns the persisted cookie only while the session has not been marked expired. */
export function getActiveCookie(): string | null {
  if (!account || account.needsRelogin) return null
  return account.cookie || null
}

export function markSessionExpired(reason: string = 'auth rejected'): void {
  if (!account) return
  if (account.needsRelogin) return
  account = { ...account, needsRelogin: true }
  persist()
  log.warn(TAG, `YouTube session marked expired (${reason}); sign in again`)
  notify()
}

export function saveAccount(input: {
  name: string
  email: string
  avatarUrl: string
  cookie: string
  authUser?: string | null
  pageId?: string | null
  visitorData?: string | null
}): YouTubeAccountRecord {
  const record: YouTubeAccountRecord = {
    cookie: input.cookie,
    name: (input.name ?? '').trim() || 'YouTube User',
    email: (input.email ?? '').trim(),
    avatarUrl: (input.avatarUrl ?? '').trim(),
    authUser: input.authUser ? String(input.authUser) : null,
    pageId: input.pageId ? String(input.pageId) : null,
    visitorData: input.visitorData ? String(input.visitorData) : null,
    needsRelogin: false,
    savedAt: Date.now()
  }
  account = record
  persist()
  log.info(TAG, `Saved YouTube account "${record.name}"${record.email ? ` (${record.email})` : ''}`)
  notify()
  return record
}

export function signOut(): void {
  account = null
  persist()
  log.info(TAG, 'Signed out of YouTube')
  notify()
}

/** For tests: reset in-memory state. */
export function resetYouTubeAccountForTests(): void {
  account = null
  sessionFile = null
}
