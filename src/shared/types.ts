/**
 * Shared domain types used by the main process, preload bridge and renderer.
 * Mirrors the Kotlin models of the Android app (com.varun.obsidian).
 */

export type SourceKind = 'addon' | 'monochrome' | 'jiosaavn' | 'youtube'

export type AudioQuality = 'LOW' | 'MEDIUM' | 'HIGH' | 'LOSSLESS' | 'MONOCHROME_LOSSLESS'

export type DownloadQuality = 'STANDARD' | 'HIGH' | 'LOSSLESS' | 'MONOCHROME_LOSSLESS'

export type SourceRequestTier = 'lossless' | 'high' | 'medium' | 'low'

/** A playable / browsable item (a song, video, album, artist or playlist). */
export interface Track {
  /** Stable id: YouTube videoId for online tracks, `local:<hash>` for local files. */
  videoId: string
  title: string
  artist: string
  album?: string | null
  durationSec?: number | null
  thumbnailUrl?: string | null
  /** Cached artwork file path (local files). */
  artworkPath?: string | null
  /** True when the track is a local file on disk. */
  isLocal?: boolean
  localPath?: string | null
  /** 'song' | 'video' | 'album' | 'artist' | 'playlist' */
  type?: string
  browseId?: string | null
  views?: number | null
  isOfficial?: boolean
  isrc?: string | null
}

export interface StreamFormat {
  codec?: string | null
  kbps?: number | null
  sampleRateHz?: number | null
  bitDepth?: number | null
  channels?: number | null
  isLossless?: boolean | null
  isDolbyAtmos?: boolean
}

/** The result of resolving a playable stream for a track. */
export interface ResolvedStream {
  /** Local proxy URL the <audio> element can load. */
  proxyUrl: string
  /** Opaque token identifying the proxy entry. */
  token: string
  format: StreamFormat
  sourceKind: SourceKind | 'local'
  sourceName: string
  /** Host of the upstream URL (for diagnostics; never includes query params). */
  urlHost?: string | null
  belowRequest?: boolean
  durationSec?: number | null
}

export interface SourceConfig {
  id: string
  kind: SourceKind
  label: string
  baseUrl: string
  enabled: boolean
  allowDownloads: boolean
  checkValidLossless: boolean
  supportsLossless: boolean
  supportsHiRes: boolean
  supportsDolbyAtmos: boolean
  customHeaders: Record<string, string>
}

export interface Playlist {
  id: number
  name: string
  isLikedSongs: boolean
  isDownloadFolder: boolean
  coverArtUrl: string | null
  trackCount: number
  spotifyPlaylistId: string | null
  syncState: string
  syncProgress: number
  syncTotal: number
  lastPlayedTimestamp: number
  customCoverUri: string | null
}

export interface PlaylistTrack {
  id: number
  playlistId: number
  videoId: string
  title: string
  artist: string
  thumbnailUrl: string
  timestamp: number
  occurrence: number
  sourcePosition: number
  recordingLanguage: string | null
  durationSec: number | null
}

export interface DownloadRecord {
  videoId: string
  title: string
  artist: string
  thumbnailUrl: string
  localArtworkPath: string | null
  localFilePath: string | null
  progress: number
  status: 'PENDING' | 'DOWNLOADING' | 'COMPLETED' | 'FAILED'
  addedAt: number
}

export interface HistoryRecord {
  videoId: string
  title: string
  uploader: string
  thumbnailUrl: string
  timestampMs: number
  timestampStr: string
  playCount: number
  lastSource: string
}

export interface SearchHistoryRecord {
  videoId: string
  title: string
  uploader: string
  thumbnailUrl: string
  timestampMs: number
}

export interface LocalTrack {
  id: string
  path: string
  title: string
  artist: string
  album: string | null
  albumArtist: string | null
  durationSec: number | null
  trackNo: number | null
  discNo: number | null
  year: string | null
  genre: string | null
  artworkPath: string | null
  fileSize: number
  mtimeMs: number
  addedAt: number
}

export interface HomeShelf {
  id: string
  title: string
  subtitle: string
  tracks: Track[]
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  userDataPath: string
  dbPath: string
  streamProxyPort: number
  downloadsDir: string
  androidVersion: string
}

export interface DbStats {
  playlists: number
  playlistTracks: number
  downloads: number
  history: number
  searchHistory: number
  localTracks: number
  homeShelves: number
  lyricsCache: number
}

export interface LocalFolder {
  path: string
  addedAt: number
  lastScanAt: number | null
  trackCount?: number
}

export interface LyricsWord {
  startMs: number
  endMs: number
  text: string
}

export interface LyricsLine {
  timeMs: number
  text: string
  words?: LyricsWord[]
  sungUntilMs?: number | null
  translatedText?: string | null
  isBackground?: boolean
}

export interface LyricsResult {
  source: string
  sourceLabel: string
  lines: LyricsLine[]
  fromCache?: boolean
}
