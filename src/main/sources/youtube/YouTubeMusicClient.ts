import type { Innertube } from 'youtubei.js'
import type { Track } from '../../../shared/types'
import { log } from '../../logging/logger'
import { getAccount, getActiveCookie } from '../../account/YouTubeAccountManager'
import { normalizeArtist, normalizeTitle, parseSubtitleArtistAndViews } from '../TrackNormalizer'
import type {
  MusicSearchType,
  YTAlbumResult,
  YTArtistResult,
  YTHomeFeed,
  YTPlaylistResult,
  YTSearchResults,
  YTSection,
  YTSuggestions
} from '../../../shared/youtube'

export type {
  MusicSearchType,
  YTAlbumResult,
  YTArtistResult,
  YTHomeFeed,
  YTPlaylistResult,
  YTSearchResults,
  YTSection,
  YTSuggestions
}

const TAG = 'YouTubeMusic'

export interface YTThumb {
  url?: string
  width?: number
  height?: number
}

/** Loose structural type covering both MusicResponsiveListItem and MusicTwoRowItem. */
export interface YTItemLike {
  id?: string
  item_type?: string
  title?: string | { toString(): string }
  name?: string
  subtitle?: { toString(): string } | string
  artists?: { name?: string }[]
  author?: { name?: string }
  album?: { name?: string; id?: string }
  duration?: { seconds?: number; text?: string }
  views?: string
  year?: string
  thumbnails?: YTThumb[]
  thumbnail?: YTThumb[] | { contents?: YTThumb[] }
}

// ── Client lifecycle ───────────────────────────────────────────────────────

let clientPromise: Promise<Innertube> | null = null
let clientCookieKey: string | null = null

/**
 * Returns the shared Innertube session. When a YouTube account is saved, the cookie is passed to
 * youtubei.js (which derives the SAPISIDHASH Authorization header per request), so home feed,
 * library and liked songs are personalized exactly like a signed-in YouTube Music session.
 */
export async function getInnertube(): Promise<Innertube> {
  const cookie = getActiveCookie()
  const account = getAccount()
  const cookieKey = `${cookie ? cookie.slice(0, 24) + ':' + cookie.length : 'anonymous'}|${account?.authUser ?? ''}|${account?.pageId ?? ''}`
  if (clientPromise && clientCookieKey === cookieKey) return clientPromise
  clientCookieKey = cookieKey
  clientPromise = (async () => {
    const { Innertube } = await import('youtubei.js')
    const options: Record<string, unknown> = {
      lang: 'en',
      location: 'US',
      retrieve_player: true,
      generate_session_locally: true
    }
    if (cookie) {
      options.cookie = cookie
      if (account?.visitorData) options.visitor_data = account.visitorData
      if (account?.authUser && Number(account.authUser) > 0) options.account_index = Number(account.authUser)
      if (account?.pageId) options.on_behalf_of_user = account.pageId
    }
    const yt = await Innertube.create(options as never)
    log.info(TAG, `Innertube session ready (${cookie ? 'signed in' : 'anonymous'})`)
    return yt
  })()
  clientPromise.catch(() => {
    clientPromise = null
    clientCookieKey = null
  })
  return clientPromise
}

export function resetInnertubeForTests(): void {
  clientPromise = null
  clientCookieKey = null
}

// ── Normalization (pure, unit-testable) ───────────────────────────────────

export interface YTThumb {
  url?: string
  width?: number
  height?: number
}

/** Loose structural type covering both MusicResponsiveListItem and MusicTwoRowItem. */
export interface YTItemLike {
  id?: string
  item_type?: string
  title?: string | { toString(): string }
  name?: string
  subtitle?: { toString(): string } | string
  artists?: { name?: string }[]
  author?: { name?: string }
  album?: { name?: string; id?: string }
  duration?: { seconds?: number; text?: string }
  views?: string
  year?: string
  thumbnails?: YTThumb[]
  thumbnail?: YTThumb[] | { contents?: YTThumb[] }
}

export function pickThumbnail(thumbs?: YTThumb[] | null): string | null {
  if (!thumbs || thumbs.length === 0) return null
  const valid = thumbs.filter((t) => t && typeof t.url === 'string' && t.url.length > 0)
  if (valid.length === 0) return null
  const sorted = [...valid].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  return sorted[0].url ?? null
}

function thumbnailsOf(item: YTItemLike): YTThumb[] {
  if (Array.isArray(item.thumbnails) && item.thumbnails.length > 0) return item.thumbnails
  if (Array.isArray(item.thumbnail)) return item.thumbnail
  if (item.thumbnail && !Array.isArray(item.thumbnail) && Array.isArray(item.thumbnail.contents)) return item.thumbnail.contents
  return []
}

export function parseViewCount(raw?: string | null): number | null {
  if (!raw) return null
  const m = /([\d.,]+)\s*([KMB])?/i.exec(raw.replace(/,/g, ''))
  if (!m) return null
  const base = Number(m[1])
  if (!Number.isFinite(base)) return null
  const mult = (m[2] ?? '').toUpperCase()
  const value = mult === 'B' ? base * 1e9 : mult === 'M' ? base * 1e6 : mult === 'K' ? base * 1e3 : base
  return Math.round(value)
}

export function inferItemType(id: string, declared?: string | null): string {
  const t = (declared ?? '').toLowerCase()
  if (t === 'library_artist') return 'artist'
  if (t === 'song' || t === 'video' || t === 'album' || t === 'artist' || t === 'playlist' || t === 'podcast_show') return t
  if (id.startsWith('MPRE') || id.startsWith('OLAK')) return 'album'
  if (id.startsWith('UC') || id.startsWith('FE')) return 'artist'
  if (id.startsWith('VLPL') || id.startsWith('PL')) return 'playlist'
  return 'song'
}

function textOf(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof (value as { toString?: () => string }).toString === 'function') {
    const s = (value as { toString: () => string }).toString()
    return s === '[object Object]' ? '' : s
  }
  return ''
}

/** Normalizes a MusicResponsiveListItem / MusicTwoRowItem into our Track model. */
export function normalizeItem(item: YTItemLike | null | undefined): Track | null {
  if (!item) return null
  const id = (item.id ?? '').trim()
  if (!id) return null
  const type = inferItemType(id, item.item_type)
  let title = textOf(item.title).trim()
  if (!title) title = (item.name ?? '').trim()
  if (!title) return null

  let artist = ''
  if (Array.isArray(item.artists) && item.artists.length > 0) {
    artist = item.artists
      .map((a) => (a?.name ?? '').trim())
      .filter((n) => n.length > 0)
      .join(', ')
  }
  if (!artist) artist = (item.author?.name ?? '').trim()
  if (!artist && item.subtitle) {
    const parsed = parseSubtitleArtistAndViews(textOf(item.subtitle))
    if (parsed.artist) artist = parsed.artist
  }

  const durationSec = typeof item.duration?.seconds === 'number' && item.duration.seconds > 0 ? item.duration.seconds : null
  const thumbnailUrl = pickThumbnail(thumbnailsOf(item))
  const views = parseViewCount(item.views)

  return {
    videoId: id,
    title,
    artist,
    album: item.album?.name ?? null,
    durationSec,
    thumbnailUrl,
    type,
    views
  }
}

function normalizeList(items: unknown[]): Track[] {
  const out: Track[] = []
  const seen = new Set<string>()
  for (const raw of items) {
    const track = normalizeItem(raw as YTItemLike)
    if (!track) continue
    const key = `${track.videoId}:${track.type}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(track)
  }
  return out
}

function shelfItems(search: unknown): unknown[] {
  const contents = (search as { contents?: unknown[] })?.contents ?? []
  for (const section of contents) {
    const s = section as { type?: string; contents?: unknown[] }
    if (s?.type === 'MusicShelf' && Array.isArray(s.contents)) return s.contents
  }
  // Fallback: filtered search may expose a single shelf directly
  for (const section of contents) {
    const s = section as { contents?: unknown[] }
    if (Array.isArray(s?.contents) && s.contents.length > 0) return s.contents
  }
  return []
}

export function pickTopResult(query: string, songs: Track[]): Track | null {
  if (songs.length === 0) return null
  const q = normalizeTitle(query) || query.toLowerCase().trim()
  const qArtist = normalizeArtist(query)
  const tokens = q.split(/\s+/).filter(Boolean)
  const scored = songs.map((song, index) => {
    const title = normalizeTitle(song.title)
    const artist = normalizeArtist(song.artist)
    let score = 0
    if (title && title === q) score += 100
    else if (title && (q.includes(title) || title.includes(q))) score += 50
    if (artist && qArtist && (qArtist.includes(artist) || artist.includes(qArtist))) score += 30
    const hay = `${title} ${artist}`
    score += tokens.filter((t) => hay.includes(t)).length * 5
    score += (song.views ?? 0) > 0 ? Math.min(10, Math.log10((song.views ?? 1) + 1)) : 0
    score -= index * 0.01
    return { song, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.song ?? null
}

// ── Search ────────────────────────────────────────────────────────────────

type YTClient = Awaited<ReturnType<typeof getInnertube>>

async function searchFiltered(yt: YTClient, query: string, type: Exclude<MusicSearchType, 'all'>): Promise<Track[]> {
  const res = await yt.music.search(query, { type })
  return normalizeList(shelfItems(res))
}

/** Retries a filtered search once when it fails or comes back empty (YouTube occasionally rate-limits). */
async function searchFilteredWithRetry(yt: YTClient, query: string, type: Exclude<MusicSearchType, 'all'>): Promise<Track[]> {
  try {
    const first = await searchFiltered(yt, query, type)
    if (first.length > 0) return first
  } catch (error) {
    log.debug(TAG, `Search ${type} failed, retrying: ${error instanceof Error ? error.message : String(error)}`)
  }
  await new Promise((resolve) => setTimeout(resolve, 350))
  return await searchFiltered(yt, query, type)
}

export async function searchYouTubeMusic(query: string, type: MusicSearchType = 'all'): Promise<YTSearchResults> {
  const q = (query ?? '').trim()
  const empty: YTSearchResults = { query: q, topResult: null, songs: [], videos: [], albums: [], artists: [], playlists: [], all: [] }
  if (!q) return empty

  const yt = await getInnertube()

  if (type !== 'all') {
    const items = await searchFilteredWithRetry(yt, q, type)
    const out: YTSearchResults = { ...empty, all: items }
    if (type === 'song') {
      out.songs = items
      out.topResult = items[0] ?? null
    } else if (type === 'video') out.videos = items
    else if (type === 'album') out.albums = items
    else if (type === 'artist') out.artists = items
    else if (type === 'playlist') out.playlists = items
    return out
  }

  const settled = await Promise.allSettled([
    searchFilteredWithRetry(yt, q, 'song'),
    searchFilteredWithRetry(yt, q, 'video'),
    searchFilteredWithRetry(yt, q, 'album'),
    searchFilteredWithRetry(yt, q, 'artist'),
    searchFilteredWithRetry(yt, q, 'playlist')
  ])
  const pick = (r: PromiseSettledResult<Track[]>): Track[] => (r.status === 'fulfilled' ? r.value : [])
  const songs = pick(settled[0])
  const videos = pick(settled[1])
  const albums = pick(settled[2])
  const artists = pick(settled[3])
  const playlists = pick(settled[4])

  if (settled.every((r) => r.status === 'rejected')) {
    throw (settled[0] as PromiseRejectedResult).reason
  }

  return {
    query: q,
    topResult: pickTopResult(q, songs),
    songs,
    videos,
    albums,
    artists,
    playlists,
    all: [...songs, ...videos, ...albums, ...artists, ...playlists]
  }
}

export async function getSuggestions(query: string): Promise<YTSuggestions> {
  const q = (query ?? '').trim()
  if (!q) return { queries: [], songs: [] }
  const yt = await getInnertube()
  const sections = await yt.music.getSearchSuggestions(q)
  const queries: string[] = []
  const songs: Track[] = []
  for (const section of sections ?? []) {
    const contents = ((section as { contents?: unknown[] })?.contents ?? []) as unknown[]
    for (const raw of contents) {
      const item = raw as { type?: string; suggestion?: { text?: string } } & YTItemLike
      if (item?.type === 'SearchSuggestion' && item.suggestion?.text) {
        queries.push(item.suggestion.text)
      } else if (item?.type === 'MusicResponsiveListItem') {
        const track = normalizeItem(item)
        if (track) songs.push(track)
      }
    }
  }
  return {
    queries: Array.from(new Set(queries)).slice(0, 10),
    songs: songs.slice(0, 6)
  }
}

// ── Home / artist / album / playlist ─────────────────────────────────────

function sectionIdFromTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

export function normalizeHomeSections(sections: unknown[]): YTSection[] {
  const out: YTSection[] = []
  const used = new Set<string>()
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i] as { type?: string; header?: { title?: { toString(): string } }; contents?: unknown[] }
    if (s?.type !== 'MusicCarouselShelf') continue
    const title = textOf(s.header?.title).trim()
    if (!title) continue
    const tracks = normalizeList(Array.isArray(s.contents) ? s.contents : [])
    if (tracks.length === 0) continue
    let id = sectionIdFromTitle(title) || `section-${i}`
    while (used.has(id)) id = `${id}-${i}`
    used.add(id)
    out.push({ id, title, subtitle: '', tracks })
  }
  return out
}

export async function getHomeFeed(): Promise<YTHomeFeed> {
  const yt = await getInnertube()
  const home = await yt.music.getHomeFeed()
  const sections = normalizeHomeSections((home.sections ?? []) as unknown[])
  const chips = ((home.filters ?? []) as unknown[]).map((c) => textOf(c)).filter((c) => c.length > 0)
  return { chips, sections }
}

export async function getExplore(): Promise<YTHomeFeed> {
  const yt = await getInnertube()
  const explore = await yt.music.getExplore()
  const sections = normalizeHomeSections((explore.sections ?? []) as unknown[])
  const chips = ((explore.top_buttons ?? []) as unknown[])
    .map((b) => textOf((b as { text?: unknown })?.text))
    .filter((c) => c.length > 0)
  return { chips, sections }
}

export async function getArtist(browseId: string): Promise<YTArtistResult> {
  const yt = await getInnertube()
  const artist = await yt.music.getArtist(browseId)
  const header = artist.header as unknown as { title?: unknown; thumbnail?: { contents?: YTThumb[] } | YTThumb[] } | undefined
  const name = textOf(header?.title).trim()
  let thumb: string | null = null
  if (Array.isArray(header?.thumbnail)) thumb = pickThumbnail(header?.thumbnail)
  else if (header?.thumbnail && !Array.isArray(header.thumbnail)) thumb = pickThumbnail(header.thumbnail.contents)
  const sections: YTSection[] = []
  for (const section of (artist.sections ?? []) as unknown[]) {
    const s = section as { type?: string; header?: { title?: unknown }; contents?: unknown[] }
    const title = textOf(s?.header?.title).trim() || (s?.type === 'MusicShelf' ? 'Top songs' : 'Tracks')
    const tracks = normalizeList(Array.isArray(s?.contents) ? s.contents : [])
    if (tracks.length === 0) continue
    sections.push({ id: sectionIdFromTitle(title) || 'section', title, subtitle: '', tracks })
  }
  return { name: name || 'Artist', thumbnailUrl: thumb, sections }
}

export async function getAlbum(browseId: string): Promise<YTAlbumResult> {
  const yt = await getInnertube()
  const album = await yt.music.getAlbum(browseId)
  const header = album.header as unknown as { title?: unknown; subtitle?: unknown; strapline_text_one?: unknown; thumbnail?: { contents?: YTThumb[] } | YTThumb[] } | undefined
  const title = textOf(header?.title).trim() || 'Album'
  const artist = textOf(header?.subtitle).trim() || textOf(header?.strapline_text_one).trim()
  let thumb: string | null = null
  if (Array.isArray(header?.thumbnail)) thumb = pickThumbnail(header?.thumbnail)
  else if (header?.thumbnail && !Array.isArray(header.thumbnail)) thumb = pickThumbnail(header.thumbnail.contents)
  const tracks = normalizeList((album.contents ?? []) as unknown[]).map((t) => ({
    ...t,
    album: t.album ?? title,
    artist: t.artist || artist
  }))
  return { title, artist, thumbnailUrl: thumb, year: null, tracks }
}

export async function getPlaylist(browseId: string): Promise<YTPlaylistResult> {
  const yt = await getInnertube()
  let pl = await yt.music.getPlaylist(browseId)
  const header = pl.header as unknown as { title?: unknown; subtitle?: unknown; strapline_text_one?: unknown; thumbnail?: { contents?: YTThumb[] } | YTThumb[] } | undefined
  const title = textOf(header?.title).trim() || 'Playlist'
  const author = textOf(header?.subtitle).trim() || textOf(header?.strapline_text_one).trim()
  let thumb: string | null = null
  if (Array.isArray(header?.thumbnail)) thumb = pickThumbnail(header?.thumbnail)
  else if (header?.thumbnail && !Array.isArray(header.thumbnail)) thumb = pickThumbnail(header.thumbnail.contents)

  const rawItems: unknown[] = [...((pl.items ?? pl.contents ?? []) as unknown[])]
  // Follow continuation pages (large playlists are paginated).
  let pages = 0
  while (pl.has_continuation && pages < 30) {
    try {
      pl = await pl.getContinuation()
    } catch (error) {
      log.warn(TAG, `Playlist continuation failed: ${error instanceof Error ? error.message : String(error)}`)
      break
    }
    rawItems.push(...((pl.items ?? pl.contents ?? []) as unknown[]))
    pages++
  }
  const tracks = normalizeList(rawItems.filter((x) => (x as { item_type?: string })?.item_type !== undefined || (x as { id?: string })?.id))
  return { title, author, thumbnailUrl: thumb, tracks }
}

export async function getLyricsFromYouTubeMusic(videoId: string): Promise<string | null> {
  const yt = await getInnertube()
  const shelf = await yt.music.getLyrics(videoId)
  const text = textOf(shelf?.description).trim()
  return text.length > 0 ? text : null
}

/** Loads basic metadata for a single video (used for single-track imports). */
export async function getYouTubeVideoTrack(videoId: string): Promise<Track | null> {
  const yt = await getInnertube()
  const info = await yt.getBasicInfo(videoId, { client: 'IOS' as never })
  const bi = info.basic_info as { title?: string; author?: string; duration?: number; thumbnail?: { url?: string; width?: number; height?: number }[] } | undefined
  const title = (bi?.title ?? '').trim()
  if (!title) return null
  const thumbs = (bi?.thumbnail ?? []).map((t) => ({ url: t.url, width: t.width, height: t.height }))
  return {
    videoId,
    title,
    artist: (bi?.author ?? '').trim() || 'Unknown Artist',
    album: null,
    durationSec: typeof bi?.duration === 'number' && bi.duration > 0 ? bi.duration : null,
    thumbnailUrl: pickThumbnail(thumbs),
    type: 'song'
  }
}

/** Tracks YouTube Music suggests after `videoId` (radio continuation). */
export async function getUpNextTracks(videoId: string, limit: number = 25): Promise<Track[]> {
  const yt = await getInnertube()
  const panel = await yt.music.getUpNext(videoId)
  const out: Track[] = []
  for (const raw of (panel.contents ?? []) as unknown[]) {
    let item = raw as Record<string, any>
    if (item?.type === 'PlaylistPanelVideoWrapper') {
      item = (item.primary as Record<string, any>) ?? (item.counterpart?.[0]?.original_video as Record<string, any>) ?? item
    }
    const id = String(item?.video_id ?? '').trim()
    if (!id || id === videoId) continue
    const title = textOf(item?.title).trim()
    if (!title) continue
    const artists = Array.isArray(item?.artists)
      ? (item.artists as { name?: string }[]).map((a) => (a?.name ?? '').trim()).filter((n) => n.length > 0)
      : []
    const artist = artists.join(', ') || String(item?.author ?? '').trim()
    const thumbs = Array.isArray(item?.thumbnail)
      ? (item.thumbnail as { url?: string; width?: number; height?: number }[]).map((t) => ({ url: t.url, width: t.width, height: t.height }))
      : []
    out.push({
      videoId: id,
      title,
      artist,
      album: null,
      durationSec: typeof item?.duration?.seconds === 'number' ? item.duration.seconds : null,
      thumbnailUrl: pickThumbnail(thumbs),
      type: 'song'
    })
    if (out.length >= limit) break
  }
  return out
}
