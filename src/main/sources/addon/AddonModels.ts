/**
 * Port of Android core/sources/addon/AddonModels.kt.
 * Addon manifests can be plain REST manifests, OpenSubsonic / Subsonic pings, or Jellyfin / Emby public info.
 */

import type { AddonManifest, AddonProtocol, AddonSetting } from '../../../shared/sources'

export type { AddonManifest, AddonProtocol, AddonSetting }

export const ADDON_ATMOS_HINT = /atmos|dolby|eac3[_-]?joc|e-?ac-?3|ec-?3|ac-?4|ac4|joc|dd\+|ddp|true-?hd|360\s*ra|spatial/i
export const ADDON_LOSSLESS_QUALITY_HINT = /hi[_-]?res|hires|24[_-]?bit|lossless|studio[_\s-]?master|master[_\s-]?quality/i
export const ADDON_HI_RES_QUALITY_HINT = /hi[_-]?res|hires|24[_-]?bit|studio[_\s-]?master|master[_\s-]?quality/i

function optFlexibleBoolean(json: Record<string, any>, key: string, defaultValue: boolean): boolean {
  if (!(key in json) || json[key] === null || json[key] === undefined) return defaultValue
  const v = json[key]
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase()
    if (t === 'true' || t === '1' || t === 'yes') return true
    if (t === 'false' || t === '0' || t === 'no') return false
  }
  return defaultValue
}

export function manifestDisplayName(m: AddonManifest | null | undefined): string {
  if (!m) return ''
  return m.name.trim() || m.id
}

export function manifestIsPlayable(m: AddonManifest | null | undefined): boolean {
  if (!m) return true
  return m.resources.length === 0 || m.resources.some((r) => r.toLowerCase() === 'search')
}

export function manifestSupportsDolbyAtmos(m: AddonManifest): boolean {
  if (m.capabilitiesDolbyAtmos) return true
  const atmosSetting = m.settings.find((s) => s.key.toLowerCase() === 'atmos')
  if (atmosSetting) {
    const disabled = new Set(['off', 'false', '0', 'no', 'none', 'never', 'disabled'])
    const hasActiveOpt = atmosSetting.options.some((o) => !disabled.has(o.trim().toLowerCase()))
    const defaultActive = atmosSetting.defaultValue ? !disabled.has(atmosSetting.defaultValue.trim().toLowerCase()) : false
    if (hasActiveOpt || defaultActive || atmosSetting.options.length === 0) return true
  }
  const qualitySetting = m.settings.find((s) => s.key.toLowerCase() === 'quality')
  if (qualitySetting) {
    const all = [...qualitySetting.options, ...(qualitySetting.defaultValue ? [qualitySetting.defaultValue] : [])]
    if (all.some((opt) => ADDON_ATMOS_HINT.test(opt))) return true
  }
  return false
}

export function manifestSupportsHiRes(m: AddonManifest): boolean {
  if (m.capabilitiesHiRes) return true
  const qualitySetting = m.settings.find((s) => s.key.toLowerCase() === 'quality')
  if (!qualitySetting) return false
  const all = [...qualitySetting.options, ...(qualitySetting.defaultValue ? [qualitySetting.defaultValue] : [])]
  return all.some((opt) => {
    const trimmed = opt.trim()
    return ADDON_HI_RES_QUALITY_HINT.test(trimmed) || trimmed.toLowerCase() === 'max' || trimmed.toLowerCase() === 'master'
  })
}

export function manifestSupportsLossless(m: AddonManifest): boolean {
  if (m.capabilitiesLossless || m.requiresLosslessOutput || manifestSupportsHiRes(m)) return true
  if (m.protocol === 'OPENSUBSONIC' || m.protocol === 'JELLYFIN') return true
  const qualitySetting = m.settings.find((s) => s.key.toLowerCase() === 'quality')
  if (!qualitySetting) return false
  const all = [...qualitySetting.options, ...(qualitySetting.defaultValue ? [qualitySetting.defaultValue] : [])]
  return all.some((opt) => ADDON_LOSSLESS_QUALITY_HINT.test(opt) || /flac|alac|wav|aiff|lossless/i.test(opt))
}

export function addonManifestFromJson(json: Record<string, any>): AddonManifest {
  // OpenSubsonic / Subsonic ping response envelope
  const subsonic = json['subsonic-response']
  if (subsonic && typeof subsonic === 'object') {
    const status = String(subsonic.status ?? '')
    if (status.toLowerCase() === 'ok') {
      const serverType = String(subsonic.type ?? 'OpenSubsonic').trim() || 'OpenSubsonic'
      const ver = String(subsonic.serverVersion ?? subsonic.version ?? '')
      return {
        id: serverType.toLowerCase(),
        name: serverType,
        version: ver,
        resources: ['search', 'stream'],
        settings: [],
        downloadsAllowed: true,
        requiresLosslessOutput: false,
        protocol: 'OPENSUBSONIC',
        capabilitiesLossless: false,
        capabilitiesHiRes: false,
        capabilitiesDolbyAtmos: false
      }
    }
  }

  // Jellyfin / Emby /System/Info/Public response
  if ('ServerName' in json && 'Id' in json && 'Version' in json) {
    return {
      id: String(json.Id ?? 'jellyfin'),
      name: String(json.ServerName ?? 'Jellyfin').trim() || 'Jellyfin',
      version: String(json.Version ?? ''),
      resources: ['search', 'stream'],
      settings: [],
      downloadsAllowed: true,
      requiresLosslessOutput: false,
      protocol: 'JELLYFIN',
      capabilitiesLossless: false,
      capabilitiesHiRes: false,
      capabilitiesDolbyAtmos: false
    }
  }

  const resources: string[] = []
  if (Array.isArray(json.resources)) {
    for (const r of json.resources) resources.push(String(r))
  }
  if (resources.length === 0) {
    const capObj = (json.capabilities && typeof json.capabilities === 'object' ? json.capabilities : json.endpoints) as Record<string, any> | undefined
    if (capObj) {
      if (capObj.search !== undefined && capObj.search !== false) resources.push('search')
      if (capObj.stream !== undefined && capObj.stream !== false) resources.push('stream')
    }
  }

  const settings: AddonSetting[] = []
  if (Array.isArray(json.settings)) {
    for (const sObj of json.settings as Record<string, any>[]) {
      if (!sObj || typeof sObj !== 'object') continue
      const key = String(sObj.key ?? '').trim()
      if (!key) continue
      const defVal = sObj.default !== undefined && sObj.default !== null ? String(sObj.default).trim() : null
      const options: string[] = []
      if (Array.isArray(sObj.options)) {
        for (const opt of sObj.options as unknown[]) {
          const v = opt && typeof opt === 'object' ? String((opt as Record<string, any>).value ?? '') : String(opt ?? '')
          if (v.trim()) options.push(v)
        }
      }
      settings.push({ key, defaultValue: defVal, options })
    }
  }

  const capObj = (json.capabilities && typeof json.capabilities === 'object' ? json.capabilities : null) as Record<string, any> | null
  let capDownloads: boolean
  if ('allowDownloads' in json && json.allowDownloads !== null) capDownloads = optFlexibleBoolean(json, 'allowDownloads', true)
  else if ('downloads' in json && json.downloads !== null) capDownloads = optFlexibleBoolean(json, 'downloads', true)
  else if (capObj && 'allowDownloads' in capObj) capDownloads = optFlexibleBoolean(capObj, 'allowDownloads', true)
  else if (capObj && 'downloads' in capObj) capDownloads = optFlexibleBoolean(capObj, 'downloads', true)
  else capDownloads = true

  const capLossless = optFlexibleBoolean(json, 'lossless', false) || (capObj ? optFlexibleBoolean(capObj, 'lossless', false) : false)
  const capHiRes =
    optFlexibleBoolean(json, 'hiRes', false) ||
    optFlexibleBoolean(json, 'hi_res', false) ||
    (capObj ? optFlexibleBoolean(capObj, 'hiRes', false) || optFlexibleBoolean(capObj, 'hi_res', false) : false)
  const capAtmos =
    optFlexibleBoolean(json, 'atmos', false) ||
    optFlexibleBoolean(json, 'dolbyAtmos', false) ||
    optFlexibleBoolean(json, 'dolby_atmos', false) ||
    (capObj ? optFlexibleBoolean(capObj, 'atmos', false) || optFlexibleBoolean(capObj, 'dolbyAtmos', false) || optFlexibleBoolean(capObj, 'dolby_atmos', false) : false)

  return {
    id: String(json.id ?? ''),
    name: String(json.name ?? ''),
    version: String(json.version ?? ''),
    resources,
    settings,
    downloadsAllowed: capDownloads,
    requiresLosslessOutput: optFlexibleBoolean(json, 'checkValidLossless', false),
    protocol: 'REST',
    capabilitiesLossless: capLossless,
    capabilitiesHiRes: capHiRes,
    capabilitiesDolbyAtmos: capAtmos
  }
}

// ── AddonTrack ────────────────────────────────────────────────────────────

export interface AddonTrack {
  id: string
  title: string
  artist: string
  album: string
  durationSec: number | null
  artworkURL: string | null
  format: string
  audioQuality: string
  streamURL: string | null
  isDolbyAtmos: boolean
  isrc: string | null
}

export function addonTrackIsHiRes(t: AddonTrack): boolean {
  if (t.isDolbyAtmos) return false
  const hay = `${t.format} ${t.audioQuality}`
  const q = t.audioQuality.trim().toLowerCase()
  return ADDON_HI_RES_QUALITY_HINT.test(hay) || q === 'max' || q === 'master'
}

export function addonTrackIsLossless(t: AddonTrack): boolean {
  if (t.isDolbyAtmos) return false
  const hay = `${t.format} ${t.audioQuality}`
  return (
    addonTrackIsHiRes(t) ||
    /flac|alac|wav|aiff|pcm|lpcm|lossless/i.test(t.format) ||
    /flac|alac|wav|aiff|pcm|lpcm|lossless/i.test(t.audioQuality) ||
    ADDON_LOSSLESS_QUALITY_HINT.test(hay)
  )
}

function optNonBlankString(json: Record<string, any>, ...keys: string[]): string {
  for (const key of keys) {
    if (!(key in json) || json[key] === null || json[key] === undefined) continue
    const value = json[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
    if (typeof value === 'number') return String(value)
  }
  return ''
}

function extractNameField(json: Record<string, any>, ...keys: string[]): string {
  for (const key of keys) {
    if (!(key in json) || json[key] === null || json[key] === undefined) continue
    const raw = json[key]
    if (typeof raw === 'string') {
      if (raw.trim()) return raw.trim()
    } else if (Array.isArray(raw)) {
      const names: string[] = []
      for (const el of raw) {
        if (typeof el === 'string' && el.trim()) names.push(el.trim())
        else if (el && typeof el === 'object') {
          const n = optNonBlankString(el as Record<string, any>, 'name', 'title', 'Name')
          if (n) names.push(n)
        }
      }
      if (names.length > 0) return names.join(', ')
    } else if (raw && typeof raw === 'object') {
      const n = optNonBlankString(raw as Record<string, any>, 'name', 'title', 'artistName', 'Name')
      if (n) return n
    }
  }
  return ''
}

export function addonTrackFromJson(json: Record<string, any>): AddonTrack {
  const num = (key: string): number => {
    const v = Number(json[key] ?? 0)
    return Number.isFinite(v) && v > 0 ? v : 0
  }
  const durMs = num('durationMs') || num('duration_ms')
  const runTimeTicks = num('RunTimeTicks')
  const durSecField = num('duration') || num('durationSec') || num('duration_sec') || num('length')
  let dur: number | null = null
  if (durMs > 0) dur = Math.max(1, Math.floor(durMs / 1000))
  else if (runTimeTicks > 0) dur = Math.max(1, Math.floor(runTimeTicks / 10_000_000))
  else if (durSecField > 0) dur = Math.max(1, Math.floor(durSecField))

  const fmt = optNonBlankString(json, 'format', 'suffix', 'codec', 'container', 'Container')
  const quality = optNonBlankString(json, 'audioQuality', 'quality', 'bitRate', 'bitrate')
  const audioMode = optNonBlankString(json, 'audioMode', 'channelLayout')
  const tagHints: string[] = []
  const tagArrays = [json.mediaMetadata?.tags, json.audioModes, json.tags]
  for (const arr of tagArrays) {
    if (Array.isArray(arr)) {
      for (const t of arr) {
        if (String(t ?? '').trim()) tagHints.push(String(t).trim())
      }
    }
  }
  const tagHintStr = tagHints.join(' ')
  const atmos = json.atmos === true || json.isDolbyAtmos === true || ADDON_ATMOS_HINT.test(`${fmt} ${quality} ${audioMode} ${tagHintStr}`)

  const id = optNonBlankString(json, 'id', 'trackId', 'track_id', 'songId', 'song_id', 'videoId', 'Id')
  const title = optNonBlankString(json, 'title', 'name', 'trackName', 'Name')
  const artist = extractNameField(json, 'artist', 'artistName', 'artists', 'Artists', 'albumArtist', 'uploader', 'author')
  const album = extractNameField(json, 'album', 'albumName', 'albumTitle', 'Album')
  const artwork =
    optNonBlankString(json, 'artworkURL', 'artworkUrl', 'albumArtworkURL', 'coverArt', 'cover', 'thumbnail', 'thumbnailUrl', 'image') || null

  return {
    id,
    title,
    artist,
    album,
    durationSec: dur,
    artworkURL: artwork,
    format: fmt,
    audioQuality: quality,
    streamURL: optNonBlankString(json, 'streamURL', 'streamUrl', 'url') || null,
    isDolbyAtmos: atmos,
    isrc: optNonBlankString(json, 'isrc', 'ISRC') || null
  }
}

// ── AddonStream ──────────────────────────────────────────────────────────

export interface AddonStream {
  url: string
  format: string
  quality: string
  streamQuality: string
  audioQuality: string
  codec: string | null
  fileCodec: string | null
  container: string | null
  containerFormat: string | null
  manifest: string | null
  manifestMimeType: string | null
  mediaType: string | null
  mimeType: string | null
  sampleRate: number | null
  bitDepth: number | null
  bitrate: number | null
  audioMode: string | null
  isEncrypted: boolean
  error: string | null
  headers: Record<string, string>
}

const KBPS_LABEL = /(\d{2,4})\s*kbps/i
const KHZ_LABEL = /([\d.]+)\s*kHz/i
const BIT_DEPTH_LABEL = /(\d{1,2})\s*-?\s*bit/i

export function streamStatedCodec(s: AddonStream): string | null {
  const c = (s.codec ?? '').trim() || (s.fileCodec ?? '').trim()
  return c ? c.toLowerCase() : null
}
export function streamStatedContainer(s: AddonStream): string | null {
  const c = (s.container ?? '').trim() || (s.containerFormat ?? '').trim()
  return c ? c.toLowerCase() : null
}
export function streamQualityText(s: AddonStream): string {
  return `${s.quality} ${s.streamQuality} ${s.audioQuality} ${s.format}`
}
export function streamSampleRateHz(s: AddonStream): number | null {
  if (s.sampleRate && s.sampleRate > 0) return s.sampleRate < 1000 ? Math.round(s.sampleRate * 1000) : Math.round(s.sampleRate)
  const m = KHZ_LABEL.exec(streamQualityText(s))
  if (m) {
    const v = Number(m[1])
    if (Number.isFinite(v) && v > 0) return Math.round(v * 1000)
  }
  return null
}
export function streamBits(s: AddonStream): number | null {
  if (s.bitDepth && s.bitDepth > 0) return Math.round(s.bitDepth)
  const m = BIT_DEPTH_LABEL.exec(streamQualityText(s))
  if (m) {
    const v = Number(m[1])
    if (v >= 8 && v <= 32) return v
  }
  return null
}
export function streamKbps(s: AddonStream): number | null {
  if (s.bitrate && s.bitrate > 0) return s.bitrate > 3000 ? Math.round(s.bitrate / 1000) : Math.round(s.bitrate)
  const m = KBPS_LABEL.exec(streamQualityText(s))
  if (m) {
    const v = Number(m[1])
    if (Number.isFinite(v)) return v
  }
  return null
}
export function streamIsDolbyAtmos(s: AddonStream): boolean {
  return ADDON_ATMOS_HINT.test(`${s.format} ${streamQualityText(s)} ${s.audioMode ?? ''} ${streamStatedCodec(s) ?? ''} ${s.mimeType ?? ''}`)
}
export function streamIsLossless(s: AddonStream): boolean {
  if (streamIsDolbyAtmos(s)) return false
  const hay = `${s.format} ${streamQualityText(s)}`
  const losslessRe = /flac|alac|wav|aiff|pcm|lpcm|lossless/i
  return (
    losslessRe.test(s.format) ||
    losslessRe.test(streamStatedCodec(s) ?? '') ||
    losslessRe.test(streamStatedContainer(s) ?? '') ||
    losslessRe.test(streamQualityText(s)) ||
    ADDON_LOSSLESS_QUALITY_HINT.test(hay) ||
    ((streamBits(s) ?? 0) >= 16 && (streamSampleRateHz(s) ?? 0) >= 44100)
  )
}
export function streamResolvedUrl(s: AddonStream): string | null {
  const direct = (s.url ?? '').trim()
  if (direct) return direct
  const rawManifest = (s.manifest ?? '').trim()
  if (!rawManifest) return null
  if (/^data:/i.test(rawManifest) || /^https?:\/\//i.test(rawManifest)) return rawManifest
  const declaredMime = [s.manifestMimeType, s.mimeType, s.mediaType]
    .map((x) => (x ?? '').trim().toLowerCase())
    .find((x) => x.includes('dash') || x.includes('mpd') || x.includes('mpegurl') || x.includes('hls')) ?? null
  if (rawManifest.startsWith('<') || /^#EXTM3U/i.test(rawManifest)) {
    const mime = declaredMime ?? (/^#EXTM3U/i.test(rawManifest) ? 'application/vnd.apple.mpegurl' : 'application/dash+xml')
    const b64 = Buffer.from(rawManifest, 'utf8').toString('base64')
    return `data:${mime};base64,${b64}`
  }
  try {
    const decoded = Buffer.from(rawManifest, 'base64').toString('utf8').trimStart()
    if (decoded.startsWith('<') || /^#EXTM3U/i.test(decoded) || declaredMime) {
      const mime = declaredMime?.includes('mpegurl') || declaredMime?.includes('hls')
        ? 'application/vnd.apple.mpegurl'
        : declaredMime?.includes('dash') || declaredMime?.includes('mpd')
          ? 'application/dash+xml'
          : /^#EXTM3U/i.test(decoded)
            ? 'application/vnd.apple.mpegurl'
            : 'application/dash+xml'
      return `data:${mime};base64,${rawManifest}`
    }
  } catch {
    // not base64
  }
  return null
}

function streamScore(candidate: AddonStream, tier: string, wantsDolbyAtmos: boolean): number {
  if (candidate.isEncrypted || (candidate.error ?? '').trim() !== '') return Number.MIN_SAFE_INTEGER
  const resolved = streamResolvedUrl(candidate)
  if (!resolved || !resolved.trim()) return Number.MIN_SAFE_INTEGER
  if (wantsDolbyAtmos && streamIsDolbyAtmos(candidate)) return 100_000 + (streamKbps(candidate) ?? 768)
  if (tier.toLowerCase() === 'low') {
    const bw = streamKbps(candidate) ?? (streamIsLossless(candidate) ? 900 : 160)
    return 10_000 - bw
  }
  if (streamIsLossless(candidate)) {
    const depth = streamBits(candidate) ?? 16
    const rate = streamSampleRateHz(candidate) ?? 44_100
    return 50_000 + depth * 100 + Math.floor(rate / 1000)
  }
  return 20_000 + (streamKbps(candidate) ?? 192)
}

const STREAM_ARRAY_KEYS = ['streams', 'sources', 'urls', 'formats', 'qualities']
const STREAM_URL_KEYS = ['url', 'streamUrl', 'streamURL', 'stream_url', 'link', 'src', 'manifest', ...STREAM_ARRAY_KEYS]

export function addonStreamFromJson(json: Record<string, any>): AddonStream {
  const encVal = json.encrypted
  const isEnc =
    typeof encVal === 'boolean'
      ? encVal
      : typeof encVal === 'string'
        ? encVal.trim() !== '' && encVal.toLowerCase() !== 'false' && encVal.toLowerCase() !== 'none'
        : false
  const resolvedUrl =
    optNonBlankString(json, 'url', 'streamUrl', 'streamURL', 'stream_url', 'link', 'src', 'manifestUrl', 'mpdUrl', 'hlsUrl') ?? ''

  const parsedHeaders: Record<string, string> = {}
  const headersObj = (json.headers && typeof json.headers === 'object' ? json.headers : json.requestHeaders && typeof json.requestHeaders === 'object' ? json.requestHeaders : json.httpHeaders && typeof json.httpHeaders === 'object' ? json.httpHeaders : null) as Record<string, any> | null
  if (headersObj) {
    for (const [k0, v0] of Object.entries(headersObj)) {
      const k = String(k0).trim()
      const v = String(v0 ?? '').trim()
      if (k && v) parsedHeaders[k] = v
    }
  }

  const numField = (...keys: string[]): number | null => {
    for (const key of keys) {
      const v = Number(json[key] ?? 0)
      if (Number.isFinite(v) && v > 0) return v
    }
    return null
  }
  const rawSampleRate = numField('sampleRate', 'sampleRateHz', 'sample_rate')
  const rawBitDepth = numField('bitDepth', 'bit_depth', 'bitsPerSample')
  let rawBitrate = numField('bitrate', 'kbps')
  if (rawBitrate != null && rawBitrate >= 20_000) rawBitrate = rawBitrate / 1000

  const str = (...keys: string[]): string | null => {
    for (const key of keys) {
      if (typeof json[key] === 'string' && json[key].trim() !== '') return json[key].trim()
    }
    return null
  }

  return {
    url: resolvedUrl,
    format: String(json.format ?? ''),
    quality: String(json.quality ?? ''),
    streamQuality: String(json.streamQuality ?? ''),
    audioQuality: String(json.audioQuality ?? ''),
    codec: str('codec'),
    fileCodec: str('fileCodec'),
    container: str('container'),
    containerFormat: str('containerFormat'),
    manifest: str('manifest'),
    manifestMimeType: str('manifestMimeType', 'manifest_mime_type'),
    mediaType: str('mediaType'),
    mimeType: str('mimeType'),
    sampleRate: rawSampleRate,
    bitDepth: rawBitDepth,
    bitrate: rawBitrate,
    audioMode: str('audioMode'),
    isEncrypted: isEnc,
    error: str('error'),
    headers: parsedHeaders
  }
}

export function addonStreamFromResponse(json: Record<string, any>, tier: string = 'lossless', wantsDolbyAtmos: boolean = false): AddonStream {
  let unwrapped = json
  const hasDirect = STREAM_URL_KEYS.some((k) => k in json && json[k] !== null && json[k] !== undefined)
  if (!hasDirect) {
    if (json.data && typeof json.data === 'object') unwrapped = json.data as Record<string, any>
    else if (json.result && typeof json.result === 'object') unwrapped = json.result as Record<string, any>
  }
  const arrayKey = STREAM_ARRAY_KEYS.find((key) => Array.isArray(unwrapped[key]) && (unwrapped[key] as unknown[]).length > 0)
  if (arrayKey) {
    const arr = unwrapped[arrayKey] as unknown[]
    const parsed: AddonStream[] = []
    for (const entry of arr) {
      if (entry && typeof entry === 'object') parsed.push(addonStreamFromJson(entry as Record<string, any>))
      else if (typeof entry === 'string' && entry.trim()) parsed.push(addonStreamFromJson({ url: entry.trim() }))
    }
    if (parsed.length > 0) {
      let best = parsed[0]
      let bestScore = streamScore(best, tier, wantsDolbyAtmos)
      for (const cand of parsed.slice(1)) {
        const score = streamScore(cand, tier, wantsDolbyAtmos)
        if (score > bestScore) {
          best = cand
          bestScore = score
        }
      }
      return best
    }
  }
  return addonStreamFromJson(unwrapped)
}
