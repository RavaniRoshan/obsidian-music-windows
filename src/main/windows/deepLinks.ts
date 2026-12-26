/**
 * Deep links (`obsidian://…`), audio file associations and Windows Jump List actions.
 * Requests arriving before the renderer is ready are queued and delivered on demand.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { EVENTS } from '../../shared/ipc'
import { broadcast } from '../events'
import { log } from '../logging/logger'

import type { OpenRequest } from '../../shared/openRequests'

export type { OpenRequest }

export const AUDIO_FILE_EXTENSIONS = ['.mp3', '.m4a', '.flac', '.ogg', '.opus', '.wav', '.aac', '.webm']
export const PROTOCOL_SCHEME = 'obsidian'
export const ACTION_FLAG_PREFIX = '--obsidian-action='

const pending: OpenRequest[] = []
let rendererReady = false

/** Parses command-line arguments into open requests (protocol URLs, jump list actions, audio files). */
export function parseOpenRequests(argv: string[]): OpenRequest[] {
  const out: OpenRequest[] = []
  for (const rawArg of argv ?? []) {
    if (typeof rawArg !== 'string') continue
    const arg = rawArg.trim()
    if (!arg) continue
    if (arg.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`)) {
      out.push({ type: 'url', url: arg })
      continue
    }
    if (arg.startsWith(ACTION_FLAG_PREFIX)) {
      const action = arg.slice(ACTION_FLAG_PREFIX.length).trim()
      if (action) out.push({ type: 'action', action })
      continue
    }
    if (arg.startsWith('-')) continue
    const lower = arg.toLowerCase()
    if (!AUDIO_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))) continue
    try {
      const resolved = path.resolve(arg)
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        out.push({ type: 'file', path: resolved })
      }
    } catch {
      // ignore unreadable paths
    }
  }
  return out
}

/** Routes parsed open requests to the renderer, or queues them until it is ready. */
export function handleOpenRequestArgv(argv: string[]): void {
  const requests = parseOpenRequests(argv)
  if (requests.length === 0) return
  for (const request of requests) {
    if (rendererReady) {
      broadcast(EVENTS.openRequest, request)
    } else {
      pending.push(request)
    }
  }
}

/** Called by the renderer once it can handle requests; returns and drains queued requests. */
export function consumePendingOpenRequests(): OpenRequest[] {
  rendererReady = true
  return pending.splice(0, pending.length)
}

export function resetOpenRequestsForTests(): void {
  pending.length = 0
  rendererReady = false
}

/** Registers the obsidian:// protocol handler for this user (works for packaged and dev builds). */
export function registerProtocolClient(): void {
  try {
    if (process.defaultApp) {
      if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient(PROTOCOL_SCHEME, process.execPath, [path.resolve(process.argv[1])])
      }
    } else {
      app.setAsDefaultProtocolClient(PROTOCOL_SCHEME)
    }
  } catch (error) {
    log.warn('DeepLinks', `Could not register protocol client: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Adds Windows Jump List tasks: Search, Library, Discover. */
export function setupJumpList(): void {
  try {
    const icon = path.join(__dirname, '../../resources/icon.png')
    const baseArgs = process.defaultApp ? [app.getAppPath()] : []
    const task = (title: string, action: string): Electron.JumpListItem => ({
      type: 'task',
      title,
      description: title,
      program: process.execPath,
      args: [...baseArgs, `${ACTION_FLAG_PREFIX}${action}`].join(' '),
      iconPath: icon,
      iconIndex: 0
    })
    app.setJumpList([
      {
        type: 'tasks',
        items: [task('Search YouTube Music', 'search'), task('Library', 'library'), task('Discover', 'discover')]
      }
    ])
  } catch (error) {
    log.warn('DeepLinks', `Could not set Jump List: ${error instanceof Error ? error.message : String(error)}`)
  }
}
