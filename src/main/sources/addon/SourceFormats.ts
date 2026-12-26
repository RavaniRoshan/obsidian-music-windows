import { log } from '../../logging/logger'
import { addonManifestFromJson, manifestIsPlayable, type AddonManifest } from './AddonModels'

const TAG = 'AddonFormats'

export type DetectedFormat =
  | { kind: 'addon'; manifest: AddonManifest; baseUrl: string }
  | { kind: 'unsupported'; reason: string }

const ADDON_UA = 'Obsidian/1.0'

export function normalizeBase(rawUrl: string): string {
  return rawUrl
    .trim()
    .split('?')[0]
    .replace(/\/+$/, '')
    .replace(/\/manifest\.json$/i, '')
    .replace(/\/+$/, '')
}

export function normalizeStoredUrl(rawUrl: string): string {
  const trimmed = (rawUrl ?? '').trim()
  const cleanBase = normalizeBase(trimmed)
  const queryIdx = trimmed.indexOf('?')
  const query = queryIdx >= 0 ? trimmed.slice(queryIdx + 1).trim() : ''
  return query && cleanBase ? `${cleanBase}?${query}` : cleanBase
}

export function manifestUrl(base: string): string {
  return `${base}/manifest.json`
}

export function extractAddonErrorMessage(json: Record<string, any> | null | undefined): string | null {
  if (!json) return null
  const err = json.error
  if (typeof err === 'string' && err.trim()) return err.trim()
  if (err && typeof err === 'object') {
    const msg = (err as Record<string, any>).message ?? (err as Record<string, any>).msg
    if (typeof msg === 'string' && msg.trim()) return msg.trim()
  }
  if (json.status === 'error' || json.success === false) {
    const msg = json.message ?? json.reason ?? json.detail
    if (typeof msg === 'string' && msg.trim()) return msg.trim()
    return 'The addon reported an error'
  }
  return null
}

export function detectAddonFormat(body: string, baseUrl: string): DetectedFormat {
  const trimmed = (body ?? '').trim()
  if (trimmed.length === 0) return { kind: 'unsupported', reason: 'Empty response from server' }
  if (trimmed.startsWith('[')) return { kind: 'unsupported', reason: 'That JSON is a list, but an addon manifest must be a JSON object' }
  if (!trimmed.startsWith('{')) return { kind: 'unsupported', reason: 'Address did not return valid JSON' }
  let json: Record<string, any>
  try {
    json = JSON.parse(trimmed) as Record<string, any>
  } catch {
    return { kind: 'unsupported', reason: 'Invalid JSON structure' }
  }
  const errMsg = extractAddonErrorMessage(json)
  if (errMsg) return { kind: 'unsupported', reason: errMsg }

  const looksLikeManifest =
    'resources' in json ||
    'subsonic-response' in json ||
    ('ServerName' in json && 'Id' in json && 'Version' in json) ||
    'endpoints' in json ||
    'capabilities' in json ||
    ('id' in json && ('name' in json || 'version' in json))
  if (!looksLikeManifest) return { kind: 'unsupported', reason: 'Unrecognized JSON object — not an addon manifest' }

  let manifest: AddonManifest
  try {
    manifest = addonManifestFromJson(json)
  } catch {
    return { kind: 'unsupported', reason: 'Addon manifest could not be parsed' }
  }
  if (manifest.resources.length > 0 && !manifestIsPlayable(manifest)) {
    const declared = manifest.resources.join(', ')
    return { kind: 'unsupported', reason: `Addon declares [${declared}] — Obsidian requires search capability` }
  }
  return { kind: 'addon', manifest, baseUrl: baseUrl }
}

async function fetchText(url: string, timeoutMs: number = 9000): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': ADDON_UA },
      redirect: 'follow',
      signal: controller.signal
    })
    const body = await res.text()
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} fetching ${url}`) as Error & { status?: number }
      err.status = res.status
      throw err
    }
    if (!body.trim()) throw new Error('Empty response body')
    return body
  } finally {
    clearTimeout(timer)
  }
}

function synthesisedManifest(base: string): AddonManifest {
  let host = base
  try {
    host = new URL(base).host
  } catch {
    // keep base
  }
  return {
    id: base,
    name: host,
    version: '',
    resources: ['search', 'stream'],
    settings: [],
    downloadsAllowed: true,
    requiresLosslessOutput: false,
    protocol: 'REST',
    capabilitiesLossless: false,
    capabilitiesHiRes: false,
    capabilitiesDolbyAtmos: false
  }
}

/**
 * Identifies an addon source from a pasted URL, trying the same probe paths as the Android app:
 * manifest.json, the base URL itself, /info, /health, OpenSubsonic ping, Jellyfin System/Info/Public,
 * and finally a direct /search probe.
 */
export async function identifyAddonSource(rawUrl: string): Promise<{ manifest: AddonManifest; baseUrl: string }> {
  const trimmed = (rawUrl ?? '').trim()
  if (!trimmed) throw new Error('URL cannot be empty')
  const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`Invalid web address: ${url}`)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('HTTPS required')
  const base = normalizeBase(url)
  const query = parsed.search ? parsed.search.slice(1) : ''
  const appendQuery = (candidate: string): string => {
    if (!query) return candidate
    return candidate.includes('?') ? candidate : `${candidate}?${query}`
  }
  const isDocument = url.split('?')[0].toLowerCase().endsWith('.json')

  if (isDocument) {
    const body = await fetchText(url)
    const detected = detectAddonFormat(body, base)
    if (detected.kind !== 'addon') throw new Error(detected.reason)
    const resolvedBase = query && !detected.baseUrl.includes('?') ? `${detected.baseUrl}?${query}` : detected.baseUrl
    return { manifest: detected.manifest, baseUrl: resolvedBase }
  }

  const subsonicBase = /\/rest$/i.test(base) ? base : `${base}/rest`
  const subsonicUrl = `${subsonicBase}/ping.view?${query ? `${query}${query.includes('f=') ? '' : '&f=json'}` : 'f=json&v=1.16.1&c=Obsidian'}`
  const attempts = Array.from(
    new Set([appendQuery(manifestUrl(base)), base, appendQuery(`${base}/info`), appendQuery(`${base}/health`), subsonicUrl, appendQuery(`${base}/System/Info/Public`)])
  )

  let primaryFailure: Error | null = null
  let lastFailure: Error | null = null
  let firstUnsupported: string | null = null

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i]
    try {
      const body = await fetchText(attempt)
      const detected = detectAddonFormat(body, base)
      if (detected.kind === 'addon') {
        const resolvedBase = query && !detected.baseUrl.includes('?') ? `${detected.baseUrl}?${query}` : detected.baseUrl
        log.info(TAG, `Identified addon at ${resolvedBase} (${detected.manifest.protocol})`)
        return { manifest: detected.manifest, baseUrl: resolvedBase }
      }
      if (!firstUnsupported) firstUnsupported = detected.reason
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      const status = (err as Error & { status?: number }).status
      if (i === 0) primaryFailure = err
      if (status === 401 || status === 403) throw err
      lastFailure = err
    }
  }

  // Fallback: probe /search directly
  try {
    const probeUrl = appendQuery(`${base}/search?q=test`)
    const res = await fetch(probeUrl, { headers: { Accept: 'application/json', 'User-Agent': ADDON_UA }, signal: AbortSignal.timeout(8000) })
    if (res.ok) {
      const manifest = synthesisedManifest(base)
      log.info(TAG, `No manifest found, but /search responded at ${base}`)
      return { manifest, baseUrl: base }
    }
  } catch {
    // ignore
  }

  if (firstUnsupported) throw new Error(firstUnsupported)
  throw primaryFailure ?? lastFailure ?? new Error(`Could not connect to server at ${base}`)
}
