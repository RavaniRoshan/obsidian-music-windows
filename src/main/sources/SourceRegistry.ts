import crypto from 'node:crypto'
import type { SettingsMap } from '../../shared/settings'
import type { SourceConfig, SourceKind } from '../../shared/types'
import type { IdentifiedAddon } from '../../shared/sources'
import { log } from '../logging/logger'
import type { SettingsStore } from '../settings/SettingsStore'
import { AddonSource } from './addon/AddonSource'
import { JioSaavnSource } from './jiosaavn/JioSaavnSource'
import { MonochromeSource } from './monochrome/MonochromeSource'
import { YouTubeSource } from './youtube/YouTubeSource'
import { identifyAddonSource, normalizeBase, normalizeStoredUrl } from './addon/SourceFormats'
import type { MusicSource, SourceHealthResult } from './types'

const TAG = 'SourceRegistry'

/** Same ranking as Android SourceKind.rank: Addon(0) > Monochrome(1) > JioSaavn(2) > YouTube(3). */
export const SOURCE_RANK: Record<SourceKind, number> = {
  addon: 0,
  monochrome: 1,
  jiosaavn: 2,
  youtube: 3
}

const addonCache = new Map<string, AddonSource>()
let monochromeSource: MonochromeSource | null = null
let youtubeSource: YouTubeSource | null = null

export function parseAddonConfigs(settings: SettingsMap): SourceConfig[] {
  try {
    const arr = JSON.parse(settings.addon_sources_json || '[]') as unknown
    if (!Array.isArray(arr)) return []
    const out: SourceConfig[] = []
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object') continue
      const obj = raw as Record<string, any>
      const headers: Record<string, string> = {}
      if (obj.customHeaders && typeof obj.customHeaders === 'object') {
        for (const [k, v] of Object.entries(obj.customHeaders)) {
          if (String(k).trim() && String(v ?? '').trim()) headers[String(k)] = String(v)
        }
      }
      out.push({
        id: String(obj.id ?? crypto.randomUUID()),
        kind: 'addon',
        label: String(obj.label ?? ''),
        baseUrl: String(obj.baseUrl ?? ''),
        enabled: obj.enabled !== false,
        allowDownloads: obj.allowDownloads !== false,
        checkValidLossless: obj.checkValidLossless === true,
        supportsLossless: obj.supportsLossless === true,
        supportsHiRes: obj.supportsHiRes === true,
        supportsDolbyAtmos: obj.supportsDolbyAtmos === true,
        customHeaders: headers
      })
    }
    return out
  } catch (error) {
    log.warn(TAG, `Could not parse addon_sources_json: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
}

export function serializeAddonConfigs(configs: SourceConfig[]): string {
  return JSON.stringify(
    configs.map((c) => ({
      id: c.id,
      label: c.label,
      baseUrl: c.baseUrl,
      enabled: c.enabled,
      allowDownloads: c.allowDownloads,
      checkValidLossless: c.checkValidLossless,
      supportsLossless: c.supportsLossless,
      supportsHiRes: c.supportsHiRes,
      supportsDolbyAtmos: c.supportsDolbyAtmos,
      ...(Object.keys(c.customHeaders ?? {}).length > 0 ? { customHeaders: c.customHeaders } : {})
    }))
  )
}

export function saveAddonConfigs(settings: SettingsStore, configs: SourceConfig[]): void {
  settings.set('addon_sources_json', serializeAddonConfigs(configs))
  // keep cached clients for removed / changed entries from lingering
  const validKeys = new Set(configs.filter((c) => c.baseUrl.trim()).map(addonCacheKey))
  for (const key of [...addonCache.keys()]) {
    if (!validKeys.has(key)) addonCache.delete(key)
  }
}

function addonCacheKey(c: SourceConfig): string {
  const headersHash = JSON.stringify(c.customHeaders ?? {})
  return `${c.id}|${c.baseUrl}|${c.label}|${c.allowDownloads}|${c.checkValidLossless}|${headersHash}`
}

export function isMonochromeSelectedAnywhere(settings: SettingsMap): boolean {
  return (
    settings.audio_quality_wifi === 'MONOCHROME_LOSSLESS' ||
    settings.audio_quality_cellular === 'MONOCHROME_LOSSLESS' ||
    settings.download_quality === 'MONOCHROME_LOSSLESS'
  )
}

/** Every configured source as a SourceConfig (including built-ins), in rank order. */
export function buildAllConfigs(settings: SettingsMap): SourceConfig[] {
  const addons = parseAddonConfigs(settings)
  const monochrome: SourceConfig = {
    id: 'monochrome',
    kind: 'monochrome',
    label: 'Native Lossless',
    baseUrl: '',
    enabled: isMonochromeSelectedAnywhere(settings),
    allowDownloads: settings.download_quality === 'MONOCHROME_LOSSLESS',
    checkValidLossless: true,
    supportsLossless: true,
    supportsHiRes: true,
    supportsDolbyAtmos: true,
    customHeaders: {}
  }
  const jiosaavn: SourceConfig = {
    id: 'jiosaavn',
    kind: 'jiosaavn',
    label: 'JioSaavn',
    baseUrl: '',
    enabled: settings.jiosaavn_enabled === true,
    allowDownloads: true,
    checkValidLossless: false,
    supportsLossless: false,
    supportsHiRes: false,
    supportsDolbyAtmos: false,
    customHeaders: {}
  }
  const youtube: SourceConfig = {
    id: 'youtube',
    kind: 'youtube',
    label: 'YouTube Music',
    baseUrl: '',
    enabled: true,
    allowDownloads: true,
    checkValidLossless: false,
    supportsLossless: false,
    supportsHiRes: false,
    supportsDolbyAtmos: false,
    customHeaders: {}
  }
  return [...addons, monochrome, jiosaavn, youtube]
}

function addonSourceFor(config: SourceConfig): AddonSource {
  const key = addonCacheKey(config)
  let src = addonCache.get(key)
  if (!src) {
    src = new AddonSource(config)
    addonCache.set(key, src)
  }
  return src
}

/** Active sources for playback in rank order (mirrors SourceRegistry.activeForPlayback). */
export function activeForPlayback(settings: SettingsStore): MusicSource[] {
  const all = settings.getAll()
  const sources: MusicSource[] = []
  for (const cfg of buildAllConfigs(all)) {
    if (!cfg.enabled) continue
    if (cfg.kind === 'addon') {
      if (cfg.baseUrl.trim()) sources.push(addonSourceFor(cfg))
    } else if (cfg.kind === 'monochrome') {
      if (all.audio_quality_wifi === 'MONOCHROME_LOSSLESS') {
        if (!monochromeSource) monochromeSource = new MonochromeSource(settings)
        sources.push(monochromeSource)
      }
    } else if (cfg.kind === 'jiosaavn') {
      sources.push(new JioSaavnSource())
    } else if (cfg.kind === 'youtube') {
      if (!youtubeSource) youtubeSource = new YouTubeSource()
      sources.push(youtubeSource)
    }
  }
  if (!sources.some((s) => s.kind === 'youtube')) {
    if (!youtubeSource) youtubeSource = new YouTubeSource()
    sources.push(youtubeSource)
  }
  return sources
}

/** Active sources for downloads in rank order (mirrors SourceRegistry.activeForDownloads). */
export function activeForDownloads(settings: SettingsStore): MusicSource[] {
  const all = settings.getAll()
  const sources: MusicSource[] = []
  for (const cfg of buildAllConfigs(all)) {
    if (!cfg.enabled) continue
    if (cfg.kind === 'addon') {
      if (cfg.baseUrl.trim() && cfg.allowDownloads) sources.push(addonSourceFor(cfg))
    } else if (cfg.kind === 'monochrome') {
      if (all.download_quality === 'MONOCHROME_LOSSLESS') {
        if (!monochromeSource) monochromeSource = new MonochromeSource(settings)
        sources.push(monochromeSource)
      }
    } else if (cfg.kind === 'jiosaavn') {
      sources.push(new JioSaavnSource())
    } else if (cfg.kind === 'youtube') {
      if (!youtubeSource) youtubeSource = new YouTubeSource()
      sources.push(youtubeSource)
    }
  }
  if (!sources.some((s) => s.kind === 'youtube')) {
    if (!youtubeSource) youtubeSource = new YouTubeSource()
    sources.push(youtubeSource)
  }
  return sources
}

export async function healthForConfig(config: SourceConfig, settings: SettingsStore): Promise<SourceHealthResult> {
  try {
    if (config.kind === 'youtube') return await (youtubeSource ?? (youtubeSource = new YouTubeSource())).health()
    if (config.kind === 'jiosaavn') return await new JioSaavnSource().health()
    if (config.kind === 'monochrome') return await (monochromeSource ?? (monochromeSource = new MonochromeSource(settings))).health()
    const src = addonSourceFor(config)
    return await src.health()
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

export function duplicateAddonOf(settings: SettingsStore, rawUrl: string, exceptId?: string): SourceConfig | null {
  const wanted = canonicalUrl(rawUrl)
  if (!wanted) return null
  return parseAddonConfigs(settings.getAll()).find((c) => c.id !== exceptId && canonicalUrl(c.baseUrl) === wanted) ?? null
}

export function canonicalUrl(rawUrl: string): string {
  const trimmed = (rawUrl ?? '').trim().split('?')[0].replace(/\/+$/, '').replace(/\/manifest\.json$/i, '').replace(/\/+$/, '')
  return trimmed.toLowerCase()
}

/** Identifies an addon URL and returns an unsaved SourceConfig candidate. */
export async function identifySource(rawUrl: string): Promise<IdentifiedAddon> {
  const { manifest, baseUrl } = await identifyAddonSource(rawUrl)
  const config: SourceConfig = {
    id: crypto.randomUUID(),
    kind: 'addon',
    label: manifest.name || normalizeBase(baseUrl),
    baseUrl: normalizeStoredUrl(baseUrl),
    enabled: true,
    allowDownloads: manifest.downloadsAllowed,
    checkValidLossless: manifest.requiresLosslessOutput,
    supportsLossless: manifest.capabilitiesLossless,
    supportsHiRes: manifest.capabilitiesHiRes,
    supportsDolbyAtmos: manifest.capabilitiesDolbyAtmos,
    customHeaders: {}
  }
  return { manifest, baseUrl, config }
}

export function addAddonConfig(settings: SettingsStore, config: SourceConfig): SourceConfig {
  const configs = parseAddonConfigs(settings.getAll())
  const normalized: SourceConfig = { ...config, baseUrl: normalizeStoredUrl(config.baseUrl), kind: 'addon' }
  if (configs.some((c) => canonicalUrl(c.baseUrl) === canonicalUrl(normalized.baseUrl))) {
    throw new Error('That addon server is already added')
  }
  if (!normalized.label.trim()) {
    normalized.label = normalizeBase(normalized.baseUrl)
  }
  configs.unshift(normalized)
  saveAddonConfigs(settings, configs)
  return normalized
}

export function updateAddonConfig(settings: SettingsStore, config: SourceConfig): SourceConfig | null {
  const configs = parseAddonConfigs(settings.getAll())
  const normalized: SourceConfig = { ...config, baseUrl: normalizeStoredUrl(config.baseUrl), kind: 'addon' }
  const next = configs.map((c) => (c.id === normalized.id ? normalized : c))
  saveAddonConfigs(settings, next)
  return next.find((c) => c.id === normalized.id) ?? null
}

export function removeAddonConfig(settings: SettingsStore, id: string): SourceConfig[] {
  const configs = parseAddonConfigs(settings.getAll()).filter((c) => c.id !== id)
  saveAddonConfigs(settings, configs)
  return configs
}

export function reorderAddonConfigs(settings: SettingsStore, orderedIds: string[]): SourceConfig[] {
  const configs = parseAddonConfigs(settings.getAll())
  if (configs.length < 2) return configs
  const byId = new Map(configs.map((c) => [c.id, c]))
  const moved: SourceConfig[] = []
  for (const id of orderedIds) {
    const c = byId.get(id)
    if (c) moved.push(c)
  }
  const missed = configs.filter((c) => !moved.some((m) => m.id === c.id))
  const reordered = [...moved, ...missed]
  saveAddonConfigs(settings, reordered)
  return reordered
}

export function clearSourceCachesForTests(): void {
  addonCache.clear()
  monochromeSource = null
  youtubeSource = null
}
