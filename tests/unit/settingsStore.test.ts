import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import { DEFAULT_SETTINGS, normalizeSettings } from '../../src/main/settings/defaults'

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-settings-'))
}

describe('SettingsStore', () => {
  it('starts from Android-equivalent defaults', () => {
    const store = new SettingsStore(tmpDir())
    const all = store.getAll()
    expect(all.audio_quality_wifi).toBe('LOSSLESS')
    expect(all.download_quality).toBe('LOSSLESS')
    expect(all.dolby_atmos).toBe(true)
    expect(all.jiosaavn_enabled).toBe(true)
    expect(all.sidebar_collapsed).toBe(false)
    expect(all.appearance_theme_mode).toBe('dark')
    expect(all.lyrics_style).toBe('Dynamic')
    expect(all.master_enabled).toBe(false)
    expect(all.band_gains).toHaveLength(15)
    expect(all.band_gains.every((g) => g === 0)).toBe(true)
    expect(all.addon_sources_json).toBe('[]')
    expect(all.monochrome_focus_quality).toBe('HI_RES_LOSSLESS')
    expect(all.bit_perfect_mode).toBe(true)
  })

  it('persists values to settings.json and reloads them', () => {
    const dir = tmpDir()
    const store = new SettingsStore(dir)
    store.set('audio_quality_wifi', 'MONOCHROME_LOSSLESS')
    store.set('jiosaavn_enabled', true)
    store.set('band_gains', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    const file = path.join(dir, 'settings.json')
    expect(fs.existsSync(file)).toBe(true)
    const reopened = new SettingsStore(dir)
    expect(reopened.get('audio_quality_wifi')).toBe('MONOCHROME_LOSSLESS')
    expect(reopened.get('jiosaavn_enabled')).toBe(true)
    expect(reopened.get('band_gains')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  })

  it('emits a changed event on set', () => {
    const store = new SettingsStore(tmpDir())
    const events: unknown[] = []
    store.on('changed', (e) => events.push(e))
    store.set('translation_language', 'hi')
    expect(events).toEqual([{ key: 'translation_language', value: 'hi' }])
  })

  it('reset restores defaults (all or selected keys) while keeping other values', () => {
    const store = new SettingsStore(tmpDir())
    store.set('audio_quality_wifi', 'LOW')
    store.set('translation_language', 'fr')
    store.reset(['audio_quality_wifi'])
    expect(store.get('audio_quality_wifi')).toBe(DEFAULT_SETTINGS.audio_quality_wifi)
    expect(store.get('translation_language')).toBe('fr')
    store.reset()
    expect(store.get('translation_language')).toBe(DEFAULT_SETTINGS.translation_language)
  })

  it('normalizes bad shapes from disk', () => {
    const store = new SettingsStore(tmpDir())
    store.set('band_gains', [1, 2] as number[])
    expect(store.get('band_gains')).toHaveLength(15)
    store.set('appearance_theme_mode', 'bogus' as never)
    expect(store.get('appearance_theme_mode')).toBe('dark')
  })

  it('normalizeSettings fills missing keys and preserves explicit nulls for nullable keys', () => {
    const settings = normalizeSettings({ lyrics_sources: null, local_folders: ['C:/Music'] })
    expect(settings.lyrics_sources).toBeNull()
    expect(settings.local_folders).toEqual(['C:/Music'])
    expect(settings.audio_8d_speed_hz).toBe(DEFAULT_SETTINGS.audio_8d_speed_hz)
  })
})
