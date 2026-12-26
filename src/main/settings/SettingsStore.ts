import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { log } from '../logging/logger'
import type { SettingsMap } from '../../shared/settings'
import { DEFAULT_SETTINGS, normalizeSettings } from './defaults'

/**
 * JSON-file backed settings store (replaces Android SharedPreferences).
 * Writes atomically (temp file + rename) and emits `changed` events.
 */
export class SettingsStore extends EventEmitter {
  private readonly filePath: string
  private values: SettingsMap

  constructor(userDataDir: string) {
    super()
    this.filePath = path.join(userDataDir, 'settings.json')
    this.values = this.load()
  }

  private load(): SettingsMap {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, unknown>
        return normalizeSettings(raw)
      }
    } catch (error) {
      log.warn('Settings', `Could not read ${this.filePath}; using defaults`, error)
    }
    return normalizeSettings({})
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.values, null, 2), 'utf8')
      fs.renameSync(tmp, this.filePath)
    } catch (error) {
      log.error('Settings', 'Failed to persist settings', error)
    }
  }

  getAll(): SettingsMap {
    return { ...this.values }
  }

  get<K extends keyof SettingsMap>(key: K): SettingsMap[K] {
    return this.values[key]
  }

  set<K extends keyof SettingsMap>(key: K, value: SettingsMap[K]): SettingsMap {
    this.values = normalizeSettings({ ...this.values, [key]: value })
    this.persist()
    this.emit('changed', { key, value: this.values[key] })
    return this.getAll()
  }

  setMany(patch: Record<string, unknown>): SettingsMap {
    this.values = normalizeSettings({ ...this.values, ...patch })
    this.persist()
    this.emit('changed', { key: '*', value: null })
    return this.getAll()
  }

  reset(keys?: string[]): SettingsMap {
    if (!keys || keys.length === 0) {
      this.values = normalizeSettings({})
    } else {
      const patch: Record<string, unknown> = {}
      for (const key of keys) {
        if (key in DEFAULT_SETTINGS) {
          patch[key] = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key]
        }
      }
      this.values = normalizeSettings({ ...this.values, ...patch })
    }
    this.persist()
    this.emit('changed', { key: '*', value: null })
    return this.getAll()
  }

  get file(): string {
    return this.filePath
  }
}
