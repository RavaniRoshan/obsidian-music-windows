export interface YouTubeAccountPublic {
  signedIn: boolean
  name: string
  email: string
  avatarUrl: string
  needsRelogin: boolean
}

export interface YouTubeSyncResult {
  likedAdded: number
  likedTotal: number
  playlistsImported: number
  playlistsRefreshed: number
  playlistsFailed: number
  totalTracks: number
  errors: string[]
}
