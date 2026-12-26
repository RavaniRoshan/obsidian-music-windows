import type { Track } from './types'

export type MusicSearchType = 'all' | 'song' | 'video' | 'album' | 'artist' | 'playlist'

export interface YTSearchResults {
  query: string
  topResult: Track | null
  songs: Track[]
  videos: Track[]
  albums: Track[]
  artists: Track[]
  playlists: Track[]
  all: Track[]
}

export interface YTSection {
  id: string
  title: string
  subtitle: string
  tracks: Track[]
}

export interface YTHomeFeed {
  chips: string[]
  sections: YTSection[]
  fromCache?: boolean
  error?: string
}

export interface YTArtistResult {
  name: string
  thumbnailUrl: string | null
  sections: YTSection[]
}

export interface YTAlbumResult {
  title: string
  artist: string
  thumbnailUrl: string | null
  year: string | null
  tracks: Track[]
}

export interface YTPlaylistResult {
  title: string
  author: string
  thumbnailUrl: string | null
  tracks: Track[]
}

export interface YTSuggestions {
  queries: string[]
  songs: Track[]
}

export interface DiscoverResult {
  seed: Track | null
  tracks: Track[]
  origin: 'seed' | 'home' | 'search'
}
