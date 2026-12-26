import type { Track } from './types'

export interface DownloadRequest {
  videoId: string
  title: string
  artist: string
  thumbnailUrl?: string | null
  album?: string | null
  durationSec?: number | null
  playlistName?: string | null
  folderId?: number | null
}

export interface DownloadProgressEvent {
  videoId: string
  status: 'PENDING' | 'DOWNLOADING' | 'COMPLETED' | 'FAILED'
  progress: number
  title: string
  error?: string
  localFilePath?: string | null
}

export interface DownloadResult {
  ok: boolean
  filePath?: string
  error?: string
}

export interface DownloadPlaylistResult {
  total: number
  completed: number
  failed: number
  cancelled: boolean
}

export interface YouTubePlaylistImportResult {
  kind: 'playlist'
  playlistId: number
  name: string
  total: number
  added: number
}

export interface YouTubeVideoImportResult {
  kind: 'video'
  track: Track
}

export type YouTubeImportResult = YouTubePlaylistImportResult | YouTubeVideoImportResult

export interface SpotifyPlaylistImportResult {
  kind: 'playlist'
  playlistId: number
  name: string
  total: number
  matched: number
  skipped: number
}

export interface SpotifyTrackImportResult {
  kind: 'track'
  track: Track
}

export type SpotifyImportResult = SpotifyPlaylistImportResult | SpotifyTrackImportResult

export interface BackupImportSummary {
  history: number
  searchHistory: number
  playlists: number
  tracks: number
  homeShelves: number
}
