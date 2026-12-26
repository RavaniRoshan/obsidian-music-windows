import { log } from '../../logging/logger'
import {
  addonManifestFromJson,
  addonStreamFromJson,
  addonStreamFromResponse,
  addonTrackFromJson,
  type AddonManifest,
  type AddonProtocol,
  type AddonStream,
  type AddonTrack
} from './AddonModels'
import { extractAddonErrorMessage, normalizeBase } from './SourceFormats'

const TAG = 'AddonClient'
export const TIER_LOSSLESS = 'lossless'
export const TIER_HIGH = 'high'
export const TIER_LOW = 'low'
export const QUALITY_KEY = 'quality'
export const ATMOS_KEY = 'atmos'

const ADDON_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const AUTH_BLOCK_COOLDOWN_MS = 5 * 60_000
const RATE_LIMIT_COOLDOWN_MS = 60_000
const SERVICE_UNAVAILABLE_COOLDOWN_MS = 60_000
const TRANSIENT_COOLDOWN_MS = 45_000
const TRANSIENT_FAILURE_THRESHOLD = 3

export class AddonHttpError extends Error {
  status: number
  constructor(status: number, message?: string) {
    super(message ?? `HTTP ${status}`)
    this.status = status
  }
}

/** Port of AddonClient.matchTier: picks the addon's quality option matching our requested tier. */
export function matchTier(wanted: string, options: string[], wantsDolbyAtmos: boolean = false): string | null {
  if (!options || options.length === 0) return null
  const has = (opt: string, needle: string): boolean => opt.toLowerCase().includes(needle)
  if (wantsDolbyAtmos && wanted === TIER_LOSSLESS) {
    const atmosOpt = options.find((opt) => has(opt, 'atmos') || has(opt, 'dolby'))
    if (atmosOpt) return atmosOpt
  }
  if (wanted === TIER_LOSSLESS) {
    const hi = options.find(
      (opt) =>
        has(opt, 'hi-res') ||
        has(opt, 'hi_res') ||
        has(opt, 'hires') ||
        has(opt, '24-bit') ||
        has(opt, '24bit') ||
        has(opt, 'max') ||
        has(opt, 'master') ||
        has(opt, 'studio') ||
        has(opt, 'ultra')
    )
    if (hi) return hi
    const lossless = options.find(
      (opt) => has(opt, 'lossless') || has(opt, 'flac') || has(opt, 'alac') || has(opt, 'wav') || has(opt, 'aiff') || has(opt, 'cd')
    )
    if (lossless) return lossless
  }
  if (wanted === TIER_HIGH) {
    const high = options.find((opt) => has(opt, 'high') || has(opt, '320'))
    if (high) return high
  }
  if (wanted === TIER_LOW) {
    const low = options.find((opt) => has(opt, 'low') || has(opt, '128'))
    if (low) return low
  }
  return options.find((opt) => opt.toLowerCase() === wanted.toLowerCase()) ?? null
}

function parseJsonObjectSafe(body: string): Record<string, any> {
  const trimmed = (body ?? '').trimStart()
  if (!trimmed.startsWith('{')) {
    throw new Error(`Addon returned non-JSON payload (${trimmed.slice(0, 40).replace(/\n/g, ' ')})`)
  }
  try {
    return JSON.parse(trimmed) as Record<string, any>
  } catch {
    throw new Error('Addon returned invalid JSON')
  }
}

/** Port of AddonClient.extractTrackArray. */
export function extractAddonTrackArray(rawBody: string): AddonTrack[] {
  const trimmed = (rawBody ?? '').trimStart()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as unknown[]
      return parseTrackArray(arr)
    } catch {
      return []
    }
  }
  const json = parseJsonObjectSafe(trimmed)
  const errMsg = extractAddonErrorMessage(json)
  if (errMsg) throw new Error(errMsg)

  const subsonic = json['subsonic-response']
  if (subsonic && typeof subsonic === 'object') {
    const searchRes = (subsonic.searchResult3 ?? subsonic.searchResult2) as Record<string, any> | undefined
    const songArr = searchRes?.song
    if (Array.isArray(songArr)) return parseTrackArray(songArr)
    if (songArr && typeof songArr === 'object') return [addonTrackFromJson(songArr as Record<string, any>)]
    return []
  }
  if (Array.isArray(json.Items)) return parseTrackArray(json.Items)
  const topKeys = ['tracks', 'items', 'results', 'songs', 'records', 'entries', 'list']
  for (const k of topKeys) {
    if (Array.isArray(json[k])) return parseTrackArray(json[k])
  }
  for (const wrapper of ['data', 'result', 'payload', 'response']) {
    if (Array.isArray(json[wrapper])) return parseTrackArray(json[wrapper])
    const nested = json[wrapper]
    if (nested && typeof nested === 'object') {
      for (const k of topKeys) {
        if (Array.isArray(nested[k])) return parseTrackArray(nested[k])
      }
    }
  }
  return []
}

function parseTrackArray(arr: unknown[]): AddonTrack[] {
  const out: AddonTrack[] = []
  for (const obj of arr) {
    if (obj && typeof obj === 'object') out.push(addonTrackFromJson(obj as Record<string, any>))
  }
  return out
}

export class AddonClient {
  readonly baseUrl: string
  readonly customHeaders: Record<string, string>
  private cachedManifest: AddonManifest | null = null
  private cooldownUntilMs = 0
  private consecutiveFailures = 0
  private authFailures = 0
  private lastErrorReason: string | null = null
  private searchCache = new Map<string, AddonTrack[]>()

  constructor(baseUrl: string, customHeaders: Record<string, string> = {}) {
    this.baseUrl = normalizeBase(baseUrl)
    this.customHeaders = customHeaders ?? {}
  }

  latestManifest(): AddonManifest | null {
    return this.cachedManifest
  }

  lastError(): string | null {
    return this.lastErrorReason
  }

  isCoolingDown(nowMs: number = Date.now()): boolean {
    return nowMs < this.cooldownUntilMs
  }

  private recordSuccess(): void {
    this.consecutiveFailures = 0
    this.authFailures = 0
    this.cooldownUntilMs = 0
  }

  private recordFailure(error: unknown): void {
    const status = error instanceof AddonHttpError ? error.status : null
    this.lastErrorReason = error instanceof Error ? error.message : String(error)
    const now = Date.now()
    if (status === 401 || status === 403) {
      this.authFailures++
      this.cooldownUntilMs = now + AUTH_BLOCK_COOLDOWN_MS * Math.min(this.authFailures, 4)
      return
    }
    if (status === 429) {
      this.cooldownUntilMs = now + RATE_LIMIT_COOLDOWN_MS
      return
    }
    if (status === 503) {
      this.cooldownUntilMs = now + SERVICE_UNAVAILABLE_COOLDOWN_MS
      return
    }
    this.consecutiveFailures++
    if (this.consecutiveFailures >= TRANSIENT_FAILURE_THRESHOLD) {
      this.consecutiveFailures = 0
      this.cooldownUntilMs = now + TRANSIENT_COOLDOWN_MS
    }
  }

  private applyHeaders(target: URL, extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { 'User-Agent': ADDON_USER_AGENT, Accept: 'application/json', ...extra }
    try {
      if (this.baseUrl && new URL(this.baseUrl).host.toLowerCase() === target.host.toLowerCase()) {
        for (const [k, v] of Object.entries(this.customHeaders)) {
          if (k.trim() && v.trim()) headers[k] = v
        }
      }
    } catch {
      // keep default headers
    }
    return headers
  }

  private async fetchWithRedirects(url: string, init: { headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<Response> {
    const target = new URL(url)
    const headers = this.applyHeaders(target, init.headers)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 25_000)
    try {
      return await fetch(url, { headers, redirect: 'follow', signal: controller.signal })
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error))
    } finally {
      clearTimeout(timer)
    }
  }

  async manifest(forceRefresh: boolean = false): Promise<AddonManifest> {
    if (!forceRefresh && this.cachedManifest) return this.cachedManifest
    if (forceRefresh) this.cooldownUntilMs = 0
    if (this.isCoolingDown()) throw new Error(this.lastErrorReason ?? 'Addon temporarily in cooldown after recent error')

    const base = this.baseUrl
    const tryFetchManifest = async (url: string): Promise<AddonManifest> => {
      const res = await this.fetchWithRedirects(url, { headers: { Accept: 'application/json' } })
      const body = await res.text()
      if (!res.ok) throw new AddonHttpError(res.status, `HTTP ${res.status} fetching manifest`)
      const json = parseJsonObjectSafe(body)
      const errMsg = extractAddonErrorMessage(json)
      if (errMsg) throw new Error(errMsg)
      return addonManifestFromJson(json)
    }

    try {
      let manifest: AddonManifest
      try {
        manifest = await tryFetchManifest(`${base}/manifest.json`)
      } catch (primaryError) {
        const status = primaryError instanceof AddonHttpError ? primaryError.status : null
        if (status === 401 || status === 403) {
          this.recordFailure(primaryError)
          throw primaryError
        }
        const subsonicBase = /\/rest$/i.test(base) ? base : `${base}/rest`
        const queryIdx = base.indexOf('?')
        const query = queryIdx >= 0 ? base.slice(queryIdx + 1) : ''
        const cleanSubsonic = subsonicBase.split('?')[0]
        let subsonicError: unknown = null
        try {
          const pingUrl = `${cleanSubsonic}/ping.view?${query ? `${query}${query.includes('f=') ? '' : '&f=json'}` : 'f=json&v=1.16.1&c=Obsidian'}`
          const m = await tryFetchManifest(pingUrl)
          if (m.protocol === 'OPENSUBSONIC') {
            manifest = m
            this.cachedManifest = manifest
            return manifest
          }
        } catch (e) {
          subsonicError = e
        }
        try {
          const jfUrl = `${base.split('?')[0]}/System/Info/Public`
          const m = await tryFetchManifest(jfUrl)
          if (m.protocol === 'JELLYFIN') {
            manifest = m
            this.cachedManifest = manifest
            return manifest
          }
        } catch {
          // ignore
        }
        throw subsonicError ?? primaryError
      }
      this.cachedManifest = manifest
      return manifest
    } catch (error) {
      this.recordFailure(error)
      throw error
    }
  }

  settingsFor(manifest: AddonManifest | null, tier: string, wantsDolbyAtmos: boolean): Record<string, string> {
    const params: Record<string, string> = {}
    const declared = manifest?.settings ?? []
    for (const setting of declared) {
      if (!setting.key.trim()) continue
      if (setting.defaultValue != null) params[setting.key] = setting.defaultValue
    }
    if (tier) {
      const qualityOptions = declared.find((s) => s.key === QUALITY_KEY)?.options ?? []
      params[QUALITY_KEY] = matchTier(tier, qualityOptions, wantsDolbyAtmos) ?? tier
    }
    if (wantsDolbyAtmos) {
      const atmosOptions = declared.find((s) => s.key === ATMOS_KEY)?.options ?? []
      params[ATMOS_KEY] =
        atmosOptions.find((o) => ['always', 'true', 'on'].includes(o.toLowerCase())) ?? 'always'
    } else if (!(ATMOS_KEY in params)) {
      params[ATMOS_KEY] = 'auto'
    }
    return params
  }

  async search(query: string, tier: string, wantsDolbyAtmos: boolean = false): Promise<AddonTrack[]> {
    const trimmed = (query ?? '').trim()
    if (!trimmed) return []
    const cacheKey = `${trimmed}|${tier}|${wantsDolbyAtmos}`
    const cached = this.searchCache.get(cacheKey)
    if (cached) return cached
    if (this.isCoolingDown()) throw new Error(this.lastErrorReason ?? 'Addon temporarily in cooldown after recent error')

    try {
      const manifest = await this.manifest().catch(() => null)
      const protocol: AddonProtocol = manifest?.protocol ?? 'REST'
      const baseQuery = this.baseUrl.includes('?') ? this.baseUrl.slice(this.baseUrl.indexOf('?') + 1) : ''
      let url: string
      if (protocol === 'OPENSUBSONIC') {
        const subsonicBase = /\/rest$/i.test(this.baseUrl) ? this.baseUrl.split('?')[0] : `${this.baseUrl.split('?')[0]}/rest`
        const q = new URLSearchParams()
        const baseParams = new URLSearchParams(baseQuery)
        if (!baseParams.has('f')) q.set('f', 'json')
        if (!baseParams.has('v')) q.set('v', '1.16.1')
        if (!baseParams.has('c')) q.set('c', 'Obsidian')
        q.set('query', trimmed)
        q.set('songCount', '20')
        const merged = new URLSearchParams(baseQuery)
        for (const [k, v] of q) merged.set(k, v)
        url = `${subsonicBase}/search3.view?${merged.toString()}`
      } else if (protocol === 'JELLYFIN') {
        const q = new URLSearchParams(baseQuery)
        q.set('searchTerm', trimmed)
        q.set('IncludeItemTypes', 'Audio')
        q.set('Recursive', 'true')
        q.set('Limit', '20')
        q.set('Fields', 'MediaSources')
        url = `${this.baseUrl.split('?')[0]}/Items?${q.toString()}`
      } else {
        const merged = new URLSearchParams(baseQuery)
        const params = this.settingsFor(manifest, tier, wantsDolbyAtmos)
        for (const [k, v] of Object.entries(params)) merged.set(k, v)
        merged.set('q', trimmed)
        url = `${this.baseUrl.split('?')[0]}/search?${merged.toString()}`
      }

      const res = await this.fetchWithRedirects(url, { headers: { Accept: 'application/json' } })
      if (!res.ok) throw new AddonHttpError(res.status, `HTTP ${res.status} searching addon`)
      const body = await res.text()
      const tracks = extractAddonTrackArray(body)
      this.recordSuccess()
      this.searchCache.set(cacheKey, tracks)
      while (this.searchCache.size > 64) {
        const first = this.searchCache.keys().next().value
        if (first === undefined) break
        this.searchCache.delete(first)
      }
      return tracks
    } catch (error) {
      this.recordFailure(error)
      throw error
    }
  }

  private async fetchStreamJson(url: string): Promise<Record<string, any>> {
    let lastError: unknown = new Error('stream failed')
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this.fetchWithRedirects(url, { headers: { Accept: 'application/json' }, timeoutMs: 25_000 })
      if (res.ok) {
        const body = await res.text()
        return parseJsonObjectSafe(body)
      }
      const status = res.status
      lastError = new AddonHttpError(status, `HTTP ${status} fetching stream`)
      const retryable = status === 502 || status === 503 || status === 504
      if (!retryable) break
      const retryAfterRaw = res.headers.get('retry-after')
      const retryAfter = retryAfterRaw ? Number(retryAfterRaw) : null
      let isPreparing = false
      if (status === 503) {
        const errBody = await res.text().catch(() => '')
        isPreparing = /prepared|queued/i.test(errBody)
      }
      if (attempt === 0 || (attempt === 1 && status === 503 && (retryAfter != null || isPreparing))) {
        const delayMs = status === 503 && (retryAfter != null || isPreparing) ? (Math.min(Math.max(retryAfter ?? 3, 1), 5)) * 1000 : 350
        await new Promise((r) => setTimeout(r, delayMs))
        continue
      }
      break
    }
    throw lastError
  }

  async stream(trackId: string, tier: string, wantsDolbyAtmos: boolean = false): Promise<AddonStream> {
    if (this.isCoolingDown()) throw new Error(this.lastErrorReason ?? 'Addon temporarily in cooldown after recent error')
    try {
      const manifest = await this.manifest().catch(() => null)
      const protocol: AddonProtocol = manifest?.protocol ?? 'REST'
      const baseQuery = this.baseUrl.includes('?') ? this.baseUrl.slice(this.baseUrl.indexOf('?') + 1) : ''

      if (protocol === 'OPENSUBSONIC') {
        const subsonicBase = /\/rest$/i.test(this.baseUrl) ? this.baseUrl.split('?')[0] : `${this.baseUrl.split('?')[0]}/rest`
        const q = new URLSearchParams(baseQuery)
        if (!q.has('v')) q.set('v', '1.16.1')
        if (!q.has('c')) q.set('c', 'Obsidian')
        q.set('id', trackId)
        if (tier === TIER_LOSSLESS) q.set('format', 'raw')
        else if (tier === TIER_LOW) q.set('maxBitRate', '128')
        this.recordSuccess()
        return addonStreamFromJson({ url: `${subsonicBase}/stream.view?${q.toString()}`, quality: tier === TIER_LOSSLESS ? 'LOSSLESS' : tier.toUpperCase() })
      }
      if (protocol === 'JELLYFIN') {
        const q = new URLSearchParams(baseQuery)
        q.set('static', 'true')
        const encodedId = encodeURIComponent(trackId)
        this.recordSuccess()
        return addonStreamFromJson({ url: `${this.baseUrl.split('?')[0]}/Audio/${encodedId}/stream?${q.toString()}`, quality: tier === TIER_LOSSLESS ? 'LOSSLESS' : tier.toUpperCase() })
      }

      // REST protocol
      const params = this.settingsFor(manifest, tier, wantsDolbyAtmos)
      const encodedId = encodeURIComponent(trackId)
      const buildRestUrl = (path: string, extra: Record<string, string> = {}): string => {
        const merged = new URLSearchParams(baseQuery)
        for (const [k, v] of Object.entries(params)) merged.set(k, v)
        for (const [k, v] of Object.entries(extra)) merged.set(k, v)
        const qs = merged.toString()
        return qs ? `${this.baseUrl.split('?')[0]}${path}?${qs}` : `${this.baseUrl.split('?')[0]}${path}`
      }
      const pathUrl = buildRestUrl(`/stream/${encodedId}`)
      const queryFallbackUrl = buildRestUrl('/stream', { id: trackId })

      let json: Record<string, any>
      try {
        json = await this.fetchStreamJson(pathUrl)
      } catch (error) {
        const status = error instanceof AddonHttpError ? error.status : null
        if (status === 404 || status === 405) {
          json = await this.fetchStreamJson(queryFallbackUrl)
        } else {
          throw error
        }
      }
      this.recordSuccess()
      return addonStreamFromResponse(json, tier, wantsDolbyAtmos)
    } catch (error) {
      this.recordFailure(error)
      log.warn(TAG, `Stream failed for addon ${this.baseUrl.split('?')[0]}: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  }
}
