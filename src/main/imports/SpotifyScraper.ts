/**
 * Port of Android core/data/repository/SpotifyScraper.kt.
 * 100% anonymous public Spotify scraper: embed page __NEXT_DATA__ + anonymous embed token +
 * pathfinder GraphQL fetchPlaylist for full playlists.
 */
import { log } from '../logging/logger'

const TAG = 'SpotifyScraper'

export const SPOTIFY_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
export const PLAYLIST_QUERY_HASH = '91d4c2bc3e0cd1bc672281c4f1f59f43ff55ba726ca04a45810d99bd091f3f0e'

export type SpotifyEntityType = 'playlist' | 'album' | 'track'

export interface SpotifyTarget {
  type: SpotifyEntityType
  id: string
  canonicalUrl: string
}

export interface ScrapedTrack {
  title: string
  artist: string
  allArtists: string
  album: string
  durationSec: number
  isExplicit: boolean | null
  coverArtUrl: string | null
  spotifyUri: string
  orderIndex: number
  isrc: string | null
  unavailable: boolean
}

export interface ScrapedSpotifyResult {
  title: string
  author: string | null
  coverArtUrl: string | null
  target: SpotifyTarget
  tracks: ScrapedTrack[]
  verifiedEnd: boolean
}

/** Parses a Spotify URI or web URL (with optional intl prefix / embed). Returns null if not Spotify. */
export function parseSpotifyTarget(rawInput: string | null | undefined): SpotifyTarget | null {
  if (!rawInput) return null
  const trimmed = rawInput.trim()
  const uri = /^spotify:(playlist|album|track):([a-zA-Z0-9]{22})$/i.exec(trimmed)
  if (uri) {
    const type = uri[1].toLowerCase() as SpotifyEntityType
    const id = uri[2]
    return { type, id, canonicalUrl: `https://open.spotify.com/${type}/${id}` }
  }
  const url = /^(?:https?:\/\/)?open\.spotify\.com\/(?:[a-zA-Z]{2,5}-[a-zA-Z]{2,5}\/)?(?:embed\/)?(playlist|album|track)\/([a-zA-Z0-9]{22})\/?(?:[?#].*)?$/i.exec(trimmed)
  if (url) {
    const type = url[1].toLowerCase() as SpotifyEntityType
    const id = url[2]
    return { type, id, canonicalUrl: `https://open.spotify.com/${type}/${id}` }
  }
  return null
}

export function isSpotifyInput(raw: string): boolean {
  const t = (raw ?? '').trim()
  return (
    /^(?:https?:\/\/)?(?:open\.spotify\.com|spotify\.(?:app\.)?link)\//i.test(t) ||
    /^spotify:/i.test(t) ||
    (t.length === 22 && /^[a-zA-Z0-9]+$/.test(t))
  )
}

/** Resolves spotify.link short links by following up to 5 redirects. */
export async function resolveSpotifyTarget(rawInput: string | null | undefined): Promise<SpotifyTarget | null> {
  const trimmed = (rawInput ?? '').trim()
  if (!trimmed) return null
  const direct = parseSpotifyTarget(trimmed)
  if (direct) return direct
  if (!/spotify\.(?:app\.)?link\//i.test(trimmed)) return null
  let current = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  for (let i = 0; i < 5; i++) {
    let url: URL
    try {
      url = new URL(current)
    } catch {
      return null
    }
    if (url.protocol !== 'https:' || !['spotify.link', 'spotify.app.link'].includes(url.hostname.toLowerCase()) || url.port !== '') {
      return null
    }
    let res: Response
    try {
      res = await fetch(current, { redirect: 'manual', headers: { 'User-Agent': SPOTIFY_USER_AGENT } })
    } catch {
      return null
    }
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString()
      const parsed = parseSpotifyTarget(current)
      if (parsed) return parsed
    } else {
      return null
    }
  }
  return null
}

function jsonText(obj: Record<string, any> | null | undefined, key: string): string | null {
  if (!obj) return null
  const v = obj[key]
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t && t !== 'null' ? t : null
}

export function extractNextDataJson(html: string): Record<string, any> | null {
  const m = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html ?? '')
  if (!m) return null
  const jsonStr = (m[1] ?? '').trim()
  if (!jsonStr.startsWith('{')) return null
  try {
    return JSON.parse(jsonStr) as Record<string, any>
  } catch {
    return null
  }
}

export function extractAccessTokenRegex(html: string): string | null {
  const m = /"accessToken"\s*:\s*"([^"]+)"/.exec(html ?? '')
  return m ? m[1] : null
}

export function extractSessionToken(nextDataJson: Record<string, any> | null, html: string): string | null {
  const jsonToken =
    nextDataJson?.props?.pageProps?.state?.settings?.session?.accessToken
  if (typeof jsonToken === 'string' && jsonToken.trim()) return jsonToken.trim()
  return extractAccessTokenRegex(html)
}

export function parseSpotifyRow(
  row: Record<string, any> | null | undefined,
  index: number,
  cover: string | null = null,
  album: string | null = null,
  fallbackArtist: string | null = null
): ScrapedTrack {
  const item = row ?? {}
  const uri = jsonText(item, 'uri') ?? ''
  const type = jsonText(item, '__typename') ?? jsonText(item, 'type')
  const rawTitle = ((jsonText(item, 'name') ?? jsonText(item, 'title') ?? '') + '').replace(/\u00A0/g, ' ').trim()
  const unavailable =
    row == null ||
    (type != null && type.toLowerCase() !== 'track') ||
    (uri !== '' && !uri.startsWith('spotify:track:')) ||
    rawTitle === ''

  const artistsArr: Record<string, any>[] | null = Array.isArray(item.artists)
    ? item.artists
    : Array.isArray(item.artists?.items)
      ? item.artists.items
      : null
  const names: string[] = []
  for (const a of artistsArr ?? []) {
    const name = (jsonText(a, 'name') ?? jsonText(a?.profile, 'name') ?? '').replace(/\u00A0/g, ' ').trim()
    if (name && !names.includes(name)) names.push(name)
  }
  const credits = names.length > 0 ? names.join(', ') : ((jsonText(item, 'subtitle') ?? fallbackArtist ?? '') + '').replace(/\u00A0/g, ' ').trim()

  let duration = 0
  if (item.trackDuration && typeof item.trackDuration.totalMilliseconds === 'number') duration = item.trackDuration.totalMilliseconds
  else if (typeof item.duration_ms === 'number') duration = item.duration_ms
  else if (typeof item.duration === 'number') duration = item.duration

  let explicit: boolean | null = null
  if (typeof item.isExplicit === 'boolean') explicit = item.isExplicit
  else if (typeof item.explicit === 'boolean') explicit = item.explicit
  else if (item.contentRating?.label === 'EXPLICIT') explicit = true
  else if (item.contentRating?.label === 'CLEAN') explicit = false

  const disc = item.albumOfTrack ?? item.album ?? null
  const coverFromItem =
    disc?.coverArt?.sources?.[0]?.url ?? (Array.isArray(item.coverArt?.sources) ? item.coverArt.sources[0]?.url : null) ?? null

  return {
    title: rawTitle,
    artist: names[0] ?? credits,
    allArtists: credits,
    album: ((jsonText(disc, 'name') ?? album ?? '') + '').replace(/\u00A0/g, ' ').trim(),
    durationSec: Math.round((duration || 0) / 1000),
    isExplicit: explicit,
    coverArtUrl: coverFromItem ?? cover,
    spotifyUri: uri,
    orderIndex: index,
    isrc: jsonText(item, 'isrc') ?? jsonText(item.external_ids, 'isrc'),
    unavailable
  }
}

export function parseSpotifyNextData(target: SpotifyTarget, root: Record<string, any>): ScrapedSpotifyResult {
  const state = root?.props?.pageProps?.state ?? {}
  const data = state.data ?? {}
  const entity = data.entity ?? {}
  const rawTitle = (entity.name || entity.title || 'Untitled') as string
  const author = (typeof entity.subtitle === 'string' && entity.subtitle.trim()) || null
  let coverUrl: string | null = null
  const vis = entity.visualIdentity ?? data.visualIdentity
  const images = vis?.image
  if (Array.isArray(images) && images.length > 0) {
    coverUrl = images[images.length - 1]?.url ?? images[0]?.url ?? null
  }
  const expectedUri = `spotify:${target.type}:${target.id}`
  if (jsonText(entity, 'uri') && jsonText(entity, 'uri') !== expectedUri) {
    throw new Error('Incorrect Spotify source.')
  }
  if (target.type === 'track') {
    const track = parseSpotifyRow(entity, 0, coverUrl, null, author)
    return { title: rawTitle, author, coverArtUrl: coverUrl, target, tracks: [{ ...track, spotifyUri: expectedUri }], verifiedEnd: true }
  }
  const alternate = entity.tracks
  const rawItems: unknown[] | null =
    (Array.isArray(entity.trackList) && entity.trackList.length > 0 ? entity.trackList : null) ??
    (Array.isArray(alternate?.items) ? alternate.items : null) ??
    (Array.isArray(entity.trackList) ? entity.trackList : null)
  if (!rawItems) throw new Error('Missing Spotify entries')
  const tracks: ScrapedTrack[] = rawItems.map((rowRaw, i) => {
    const row = rowRaw as Record<string, any> | null
    const track = row && row.track != null ? (row.track as Record<string, any>) : row
    const isAlbum = target.type === 'album'
    return parseSpotifyRow(track, i, coverUrl, isAlbum ? rawTitle : null, isAlbum ? author : null)
  })
  const totals = [
    typeof entity.totalCount === 'number' ? entity.totalCount : -1,
    typeof entity.trackCount === 'number' ? entity.trackCount : -1,
    typeof entity.totalTracks === 'number' ? entity.totalTracks : -1,
    typeof alternate?.total === 'number' ? alternate.total : -1
  ]
  const total = Math.max(...totals)
  if (tracks.length === 0 && total !== 0) throw new Error('Empty Spotify preview')
  const verified =
    total === tracks.length && entity.hasNextPage !== true && jsonText(alternate, 'next') == null
  return { title: rawTitle, author, coverArtUrl: coverUrl, target, tracks, verifiedEnd: verified }
}

async function fetchHtml(urlString: string): Promise<string> {
  const res = await fetch(urlString, {
    headers: {
      'User-Agent': SPOTIFY_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9'
    },
    signal: AbortSignal.timeout(20_000)
  })
  if (res.status === 404) throw new Error(`Spotify ${urlString.split('/').pop() ?? ''} was not found or is private.`)
  if (!res.ok) throw new Error(`Failed to connect to Spotify (HTTP ${res.status}).`)
  return await res.text()
}

async function fetchAnonymousEmbedToken(): Promise<string | null> {
  try {
    const res = await fetch('https://open.spotify.com/get_access_token?reason=transport&productType=embed', {
      headers: { 'User-Agent': SPOTIFY_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000)
    })
    if (res.status !== 200) return null
    const body = await res.text()
    if (!body.trimStart().startsWith('{')) return null
    const json = JSON.parse(body) as { accessToken?: string }
    return json.accessToken?.trim() || null
  } catch {
    return null
  }
}

async function readSpotifyPages(fetchPage: (offset: number) => Promise<Record<string, any>>): Promise<ScrapedTrack[]> {
  const tracks: ScrapedTrack[] = []
  let expected: number | null = null
  const seenEntries = new Set<string>()
  while (true) {
    const offset = tracks.length
    const page = await fetchPage(offset)
    const total = typeof page.totalCount === 'number' ? page.totalCount : -1
    const items = page.items
    if (!Array.isArray(items)) throw new Error('Missing Spotify page')
    const pageOffset = typeof page.offset === 'number' ? page.offset : offset
    if (
      pageOffset !== offset ||
      total < 0 ||
      (expected !== null && expected !== total) ||
      items.length > total - offset ||
      (items.length === 0 && offset < total)
    ) {
      throw new Error('Incomplete or changed Spotify playlist. Try syncing again.')
    }
    expected = total
    for (let i = 0; i < items.length; i++) {
      const row = items[i] as Record<string, any> | null
      const uid = jsonText(row, 'uid')
      if (uid) {
        if (seenEntries.has(uid)) throw new Error('Repeated Spotify page')
        seenEntries.add(uid)
      }
      const track = row?.itemV2?.data ?? null
      tracks.push(parseSpotifyRow(track, offset + i))
    }
    if (tracks.length >= total) break
  }
  return tracks
}

async function fetchPlaylistViaGraphQL(
  target: SpotifyTarget,
  token: string,
  fallbackTitle: string | null,
  fallbackCover: string | null,
  embedUrl: string
): Promise<ScrapedSpotifyResult> {
  let playlistTitle = fallbackTitle ?? 'Spotify Playlist'
  let coverUrl = fallbackCover
  let accessToken = token
  let refreshed = false
  let revision: string | null = null

  const tracks = await readSpotifyPages(async (offset) => {
    const variables = JSON.stringify({ uri: `spotify:playlist:${target.id}`, offset, limit: 100 })
    const extensions = JSON.stringify({ persistedQuery: { version: 1, sha256Hash: PLAYLIST_QUERY_HASH } })
    const queryUrl =
      'https://api-partner.spotify.com/pathfinder/v1/query?operationName=fetchPlaylist' +
      `&variables=${encodeURIComponent(variables)}&extensions=${encodeURIComponent(extensions)}`
    let parsed: Record<string, any> | null = null
    for (let attempt = 0; attempt <= 2; attempt++) {
      const res = await fetch(queryUrl, {
        redirect: 'manual',
        headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': SPOTIFY_USER_AGENT },
        signal: AbortSignal.timeout(20_000)
      })
      const code = res.status
      const retryAfter = res.headers.get('retry-after')
      if (code === 200) {
        try {
          parsed = (await res.json()) as Record<string, any>
        } catch {
          parsed = null
        }
        break
      }
      if (attempt === 2) break
      if (code === 401 && !refreshed) {
        refreshed = true
        let fresh: string | null = null
        try {
          const html = await fetchHtml(embedUrl)
          fresh = extractSessionToken(extractNextDataJson(html), html)
        } catch {
          fresh = null
        }
        fresh = fresh ?? (await fetchAnonymousEmbedToken())
        if (!fresh || fresh === accessToken) break
        accessToken = fresh
      } else if (code === 429 || (code >= 500 && code <= 599)) {
        const wait = retryAfter == null ? 1 << attempt : Number(retryAfter)
        if (!Number.isFinite(wait) || wait < 0 || wait > 10) break
        await new Promise((r) => setTimeout(r, wait * 1000))
      } else {
        throw new Error(`Spotify playlist request failed (HTTP ${code}).`)
      }
    }
    const playlist = parsed?.data?.playlistV2
    if (!playlist) throw new Error(`Unable to fetch Spotify page at entry ${offset + 1}.`)
    if ((Array.isArray(parsed?.errors) && parsed!.errors.length > 0) || (jsonText(playlist, 'uri') && jsonText(playlist, 'uri') !== `spotify:playlist:${target.id}`)) {
      throw new Error('Spotify playlist response was incomplete.')
    }
    const version = jsonText(playlist, 'revisionId')
    if (revision !== null && revision !== version) throw new Error('Playlist changed while importing.')
    revision = version
    playlistTitle = jsonText(playlist, 'name') ?? playlistTitle
    const imgUrl = playlist.images?.items?.[0]?.sources?.[0]?.url
    if (typeof imgUrl === 'string' && imgUrl) coverUrl = imgUrl
    if (!playlist.content) throw new Error('Missing Spotify playlist contents.')
    return playlist.content as Record<string, any>
  })
  return { title: playlistTitle, author: 'Spotify', coverArtUrl: coverUrl, target, tracks, verifiedEnd: true }
}

/** Scrapes public metadata + tracks from Spotify anonymously. */
export async function scrapeSpotify(target: SpotifyTarget): Promise<ScrapedSpotifyResult> {
  const embedUrl = `https://open.spotify.com/embed/${target.type}/${target.id}`
  const html = await fetchHtml(embedUrl)
  const nextData = extractNextDataJson(html)
  log.info(TAG, `Fetched Spotify embed for ${target.type}/${target.id} (nextData=${!!nextData})`)

  if (nextData) {
    try {
      const preview = parseSpotifyNextData(target, nextData)
      if (preview.verifiedEnd || target.type !== 'playlist') return preview
      const token = extractSessionToken(nextData, html) ?? (await fetchAnonymousEmbedToken())
      if (!token) return preview
      try {
        return await fetchPlaylistViaGraphQL(target, token, preview.title, preview.coverArtUrl, embedUrl)
      } catch (error) {
        if (preview.tracks.length === 0) throw error
        return preview
      }
    } catch (error) {
      log.warn(TAG, `Unable to parse embed metadata: ${error instanceof Error ? error.message : String(error)}`)
      if (target.type === 'track') throw error
    }
  }

  if (target.type === 'playlist') {
    const token = extractAccessTokenRegex(html) ?? (await fetchAnonymousEmbedToken())
    if (token) {
      const titleMatch = /<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i.exec(html)
      const coverMatch = /<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i.exec(html)
      const title = titleMatch?.[1]?.trim() || null
      const cover = coverMatch?.[1]?.trim() || null
      return await fetchPlaylistViaGraphQL(target, token, title, cover, embedUrl)
    }
  }

  throw new Error(`Could not retrieve tracks from this Spotify ${target.type}. Ensure the link is public and active.`)
}
