import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { SettingsMap } from '../shared/settings'

export function getUserDataDir(): string {
  return app.getPath('userData')
}

export function getDbPath(): string {
  return path.join(getUserDataDir(), 'obsidian.db')
}

export function getDefaultDownloadsDir(): string {
  try {
    return path.join(app.getPath('music'), 'Obsidian')
  } catch {
    return path.join(getUserDataDir(), 'downloads')
  }
}

export function getDownloadsDir(settings: SettingsMap): string {
  const configured = (settings.download_directory ?? '').trim()
  return configured.length > 0 ? configured : getDefaultDownloadsDir()
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getLogPath(): string {
  return path.join(getUserDataDir(), 'logs', 'obsidian.log')
}
