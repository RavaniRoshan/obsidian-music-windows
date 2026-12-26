export interface StorageInfo {
  userDataPath: string
  downloadsPath: string
  databaseBytes: number
  artworkBytes: number
  coversBytes: number
  logsBytes: number
  cacheBytes: number
  downloadsBytes: number
  totalUserDataBytes: number
  counts: {
    playlists: number
    playlistTracks: number
    downloads: number
    history: number
    searchHistory: number
    localTracks: number
    homeShelves: number
    lyricsCache: number
  }
}

export interface ClearCacheResult {
  freedBytes: number
  rescanScheduled: boolean
}

export interface RemoveAllDataResult {
  ok: boolean
  removed: string[]
  includeDownloads: boolean
}
