import { BrowserWindow, ipcMain, session } from 'electron'
import path from 'node:path'
import { EVENTS } from '../../../shared/ipc'
import type { MonochromeSessionStatus, MonochromeVerificationStatus } from '../../../shared/sources'
import { broadcast } from '../../events'
import { log } from '../../logging/logger'
import type { SettingsStore } from '../../settings/SettingsStore'
import {
  CHALLENGE_TIMEOUT_MS,
  MONOCHROME_CHALLENGE_HTML,
  INTERACTIVE_TIMEOUT_MS,
  MONOCHROME_SESSION_ENDPOINT,
  MONOCHROME_TAG,
  MONOCHROME_USER_AGENT,
  REFRESH_BEFORE_EXPIRY_SEC,
  hasValidMonochromeSession,
  normalizeSessionExpiryEpochSec
} from './MonochromeConstants'

export type { MonochromeSessionStatus, MonochromeVerificationStatus }

interface ChallengeEvent {
  state?: 'interactive' | 'done' | 'error'
  token?: string
  message?: string
}

type ChallengeOutcome = { kind: 'token'; token: string } | { kind: 'interactive' }

let currentStatus: MonochromeVerificationStatus = 'IDLE'
let lastError: string | null = null
let settingsRef: SettingsStore | null = null
let pendingVerify: Promise<MonochromeSessionStatus> | null = null
let activeChallenge: { window: BrowserWindow; onEvent: (payload: ChallengeEvent) => void } | null = null
let ipcInstalled = false
let challengeSession: Electron.Session | null = null

export const CHALLENGE_INTERACTIVE_GRACE_MS = 12_000

/**
 * The Monochrome challenge iframe only calls postMessage() to a fixed list of
 * origins: tauri://localhost, http://tauri.localhost and https://tauri.localhost.
 * We serve our wrapper page at http://tauri.localhost so the iframe's
 * location.ancestorOrigins[0] is recognised and it broadcasts its token to us.
 */
function getChallengeSession(): Electron.Session {
  if (challengeSession) return challengeSession
  const ses = session.fromPartition('monochrome-challenge')
  ses.protocol.handle('http', (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname === 'tauri.localhost') {
        return new Response(MONOCHROME_CHALLENGE_HTML, {
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
        })
      }
    } catch {
      // fall through
    }
    return new Response('not found', { status: 404 })
  })
  challengeSession = ses
  return ses
}

export function initMonochromeSessionManager(settings: SettingsStore): void {
  settingsRef = settings
  if (ipcInstalled) return
  ipcInstalled = true
  ipcMain.on('monochrome-challenge:event', (event, payload: ChallengeEvent) => {
    if (!activeChallenge) return
    if (event.sender !== activeChallenge.window.webContents) return
    try {
      activeChallenge.onEvent(payload ?? {})
    } catch (error) {
      log.warn(MONOCHROME_TAG, `Challenge event handling failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  })
}

export function getMonochromeSessionStatus(): MonochromeSessionStatus {
  const settings = settingsRef?.getAll()
  const token = settings?.monochrome_session_token ?? ''
  const expiresAtSec = settings?.monochrome_session_expires_sec ?? 0
  return {
    status: currentStatus,
    lastError,
    hasSession: hasValidMonochromeSession(token, expiresAtSec),
    expiresAtSec
  }
}

export function isMonochromeSessionNearExpiry(expiresAtSec: number, nowEpochSec: number = Math.floor(Date.now() / 1000)): boolean {
  return expiresAtSec > 0 && expiresAtSec - REFRESH_BEFORE_EXPIRY_SEC <= nowEpochSec
}

export async function exchangeChallengeToken(token: string): Promise<{ session: string; expires: number }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    const res = await fetch(MONOCHROME_SESSION_ENDPOINT, {
      method: 'POST',
      headers: {
        'User-Agent': MONOCHROME_USER_AGENT,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify({ token }),
      signal: controller.signal
    })
    const raw = await res.text()
    if (!res.ok) {
      log.warn(MONOCHROME_TAG, `Session check failed HTTP ${res.status}: ${raw.slice(0, 180)}`)
      throw new Error(`Native Lossless session check failed (HTTP ${res.status})`)
    }
    let json: { session?: string; expires?: number }
    try {
      json = JSON.parse(raw) as { session?: string; expires?: number }
    } catch {
      throw new Error('Native Lossless returned an invalid response')
    }
    const session = String(json.session ?? '').trim()
    if (!session) throw new Error('Native Lossless returned an empty session')
    return { session, expires: normalizeSessionExpiryEpochSec(Number(json.expires ?? 0)) }
  } finally {
    clearTimeout(timer)
  }
}

function runChallenge(interactive: boolean, parent?: BrowserWindow): Promise<ChallengeOutcome> {
  return new Promise<ChallengeOutcome>((resolve, reject) => {
    const preloadPath = path.join(__dirname, '../preload/challenge.js')
    const win = new BrowserWindow({
      width: 440,
      height: 280,
      show: interactive,
      parent: interactive ? parent : undefined,
      modal: interactive,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Native Lossless Session Check',
      backgroundColor: '#141414',
      autoHideMenuBar: true,
      webPreferences: {
        preload: preloadPath,
        session: getChallengeSession(),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    })

    let settled = false
    let interactiveGraceTimer: NodeJS.Timeout | null = null
    const cleanup = (): void => {
      activeChallenge = null
      if (interactiveGraceTimer) clearTimeout(interactiveGraceTimer)
      if (!win.isDestroyed()) win.destroy()
    }
    const finish = (error: Error | null, outcome?: ChallengeOutcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      cleanup()
      if (error) reject(error)
      else resolve(outcome as ChallengeOutcome)
    }

    const timeoutMs = interactive ? INTERACTIVE_TIMEOUT_MS : CHALLENGE_TIMEOUT_MS
    const timer = setTimeout(() => {
      finish(new Error(interactive ? 'Verification timed out' : 'Verification not completed automatically'))
    }, timeoutMs)

    activeChallenge = {
      window: win,
      onEvent: (payload: ChallengeEvent): void => {
        if (!payload || !payload.state) return
        log.info(MONOCHROME_TAG, `Challenge event: state=${payload.state}${payload.token ? ' (token received)' : ''}${payload.message ? ` message=${payload.message}` : ''}`)
        if (payload.state === 'done' && payload.token) {
          finish(null, { kind: 'token', token: payload.token })
        } else if (payload.state === 'interactive') {
          if (interactive) {
            if (!win.isVisible()) win.show()
            win.focus()
          } else if (!interactiveGraceTimer) {
            // Turnstile fires `interactive` before its managed check completes; give it a short
            // grace period to finish silently before asking the user to interact.
            interactiveGraceTimer = setTimeout(() => {
              finish(null, { kind: 'interactive' })
            }, CHALLENGE_INTERACTIVE_GRACE_MS)
          }
        } else if (payload.state === 'error') {
          finish(new Error(payload.message || 'Verification failed, please try again.'))
        }
      }
    }

    win.on('closed', () => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        activeChallenge = null
        reject(new Error('Verification window was closed'))
      }
    })

    win.loadURL('http://tauri.localhost/').catch((error) => {
      finish(error instanceof Error ? error : new Error(String(error)))
    })
  })
}

/**
 * Runs the Monochrome challenge (hidden when possible, visible when the remote check asks for
 * interaction) and exchanges the resulting token for a session.
 */
export async function verifyMonochromeSession(options: { interactive?: boolean; parent?: BrowserWindow } = {}): Promise<MonochromeSessionStatus> {
  const settings = settingsRef
  if (!settings) throw new Error('Monochrome session manager is not initialized')
  if (pendingVerify) return pendingVerify
  const interactive = options.interactive === true

  pendingVerify = (async (): Promise<MonochromeSessionStatus> => {
    currentStatus = 'VERIFYING'
    lastError = null
    broadcast(EVENTS.settingsChanged, { key: 'monochrome_status', value: 'VERIFYING' })
    try {
      const outcome = await runChallenge(interactive, options.parent)
      if (outcome.kind === 'interactive') {
        currentStatus = 'INTERACTIVE_REQUIRED'
        lastError = 'Verification action required'
        return getMonochromeSessionStatus()
      }
      const session = await exchangeChallengeToken(outcome.token)
      settings.set('monochrome_session_token', session.session)
      settings.set('monochrome_session_expires_sec', session.expires)
      currentStatus = 'VERIFIED'
      lastError = null
      log.info(MONOCHROME_TAG, `Native Lossless session verified (expires=${session.expires})`)
      broadcast(EVENTS.settingsChanged, { key: 'monochrome_session_token', value: null })
      return getMonochromeSessionStatus()
    } catch (error) {
      currentStatus = 'ERROR'
      lastError = error instanceof Error ? error.message : String(error)
      log.warn(MONOCHROME_TAG, `Session verification failed: ${lastError}`)
      broadcast(EVENTS.settingsChanged, { key: 'monochrome_status', value: 'ERROR' })
      return getMonochromeSessionStatus()
    } finally {
      pendingVerify = null
    }
  })()

  return pendingVerify
}
