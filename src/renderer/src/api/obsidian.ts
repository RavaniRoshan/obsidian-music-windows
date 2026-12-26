import { IPC } from '@shared/ipc'
import type {
  AppInfo,
  DbStats,
  DownloadRecord,
  HistoryRecord,
  LocalFolder,
  LocalTrack,
  Playlist,
  PlaylistTrack,
  ResolvedStream,
  SearchHistoryRecord,
  Track
} from '@shared/types'
import type { SettingsMap } from '@shared/settings'
import type { LyricsLine, SourceConfig } from '@shared/types'
import type { YouTubeAccountPublic, YouTubeSyncResult } from '@shared/account'
import type { ReleaseInfo, UpdateStatus } from '@shared/updater'
import type { LyricsFetchResponse } from '@shared/lyrics'
import type { IdentifiedAddon, MonochromeSessionStatus, SourceHealthResult, SourcesSnapshot } from '@shared/sources'
import type {
  DiscoverResult,
  MusicSearchType,
  YTAlbumResult,
  YTArtistResult,
  YTHomeFeed,
  YTPlaylistResult,
  YTSearchResults,
  YTSuggestions
} from '@shared/youtube'

import type { BackupImportSummary, DownloadPlaylistResult, DownloadRequest, DownloadResult, SpotifyImportResult, YouTubeImportResult } from '@shared/downloads'

function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return window.obsidian.invoke<T>(channel, payload)
}

export interface PlaylistsSnapshot {
  playlists: Playlist[]
  online: Playlist[]
  local: Playlist[]
  downloadFolders: Playlist[]
}

export const api = {
  appInfo: () => invoke<AppInfo>(IPC.appInfo),
  window: {
    minimize: () => invoke<void>(IPC.windowMinimize),
    toggleMaximize: () => invoke<boolean>(IPC.windowToggleMaximize),
    close: () => invoke<void>(IPC.windowClose),
    isMaximized: () => invoke<boolean>(IPC.windowIsMaximized)
  },
  settings: {
    getAll: () => invoke<SettingsMap>(IPC.settingsGetAll),
    set: (key: string, value: unknown) => invoke<SettingsMap>(IPC.settingsSet, { key, value }),
    reset: (keys?: string[]) => invoke<SettingsMap>(IPC.settingsReset, { keys })
  },
  dbStats: () => invoke<DbStats>(IPC.dbStats),
  player: {
    reportNowPlaying: (payload: { title: string | null; artist: string | null; isPlaying: boolean; artworkPath: string | null; notify: boolean }) =>
      invoke<boolean>(IPC.playerNowPlaying, payload)
  },
  checkUpdate: () => invoke<ReleaseInfo>(IPC.appCheckUpdate),
  consumeOpenRequests: () => invoke<import('@shared/openRequests').OpenRequest[]>(IPC.appConsumeOpenRequests),
  storage: {
    info: () => invoke<import('@shared/data').StorageInfo>(IPC.appStorageInfo),
    clearCache: () => invoke<import('@shared/data').ClearCacheResult>(IPC.appClearCache),
    removeAllData: (includeDownloads: boolean, relaunch: boolean = true) =>
      invoke<import('@shared/data').RemoveAllDataResult>(IPC.appRemoveAllData, { includeDownloads, relaunch }),
    openDataFolder: () => invoke<boolean>(IPC.appOpenDataFolder)
  },
  saveImage: (dataUrl: string, defaultName?: string, saveToDownloads?: boolean) =>
    invoke<string | null>(IPC.appSaveImage, { dataUrl, defaultName, saveToDownloads: saveToDownloads === true }),
  setLaunchAtLogin: (enabled: boolean) => invoke<boolean>(IPC.appSetLaunchAtLogin, { enabled }),
  update: {
    status: () => invoke<UpdateStatus>(IPC.appUpdateStatus),
    check: () => invoke<UpdateStatus>(IPC.appUpdateCheck),
    install: () => invoke<boolean>(IPC.appInstallUpdate)
  },
  library: {
    pickFolder: () => invoke<string | null>(IPC.libraryPickFolder),
    addFolder: (folderPath: string) => invoke<LocalFolder[]>(IPC.libraryAddFolder, { folderPath }),
    removeFolder: (folderPath: string) => invoke<LocalFolder[]>(IPC.libraryRemoveFolder, { folderPath }),
    listFolders: () => invoke<LocalFolder[]>(IPC.libraryListFolders),
    scan: (force = false) => invoke<{ total: number; added: number; skipped: number; removed: number; errors: number }>(IPC.libraryScan, { force }),
    listTracks: () => invoke<LocalTrack[]>(IPC.libraryListTracks),
    importFolderAsPlaylist: (folderPath: string, name?: string) =>
      invoke<{ playlistId: number; added: number }>(IPC.libraryImportFolderAsPlaylist, { folderPath, name }),
    importDropped: (paths: string[]) =>
      invoke<{ addedFolders: string[]; scan: { total: number; added: number; skipped: number; removed: number; errors: number } }>(IPC.libraryImportDropped, { paths })
  },
  playlists: {
    list: () => invoke<PlaylistsSnapshot>(IPC.playlistsList),
    listTracks: (playlistId: number) => invoke<PlaylistTrack[]>(IPC.playlistsListTracks, { playlistId }),
    create: (name: string) => invoke<number>(IPC.playlistsCreate, { name }),
    rename: (id: number, name: string) => invoke<Playlist | null>(IPC.playlistsRename, { id, name }),
    remove: (id: number) => invoke<boolean>(IPC.playlistsDelete, { id }),
    addTrack: (playlistId: number, track: Track) => invoke<number>(IPC.playlistsAddTrack, { playlistId, track }),
    removeTrack: (playlistId: number, videoId?: string, trackId?: number) =>
      invoke<boolean>(IPC.playlistsRemoveTrack, { playlistId, videoId, trackId }),
    setLiked: (videoId: string, title: string, artist: string, thumbnailUrl: string | null | undefined, liked: boolean) =>
      invoke<boolean>(IPC.playlistsSetLiked, { videoId, title, artist, thumbnailUrl, liked }),
    likedIds: () => invoke<string[]>(IPC.playlistsLikedIds),
    ensureLikedSongs: () => invoke<number>(IPC.playlistsEnsureLikedSongs),
    touchPlayed: (id: number) => invoke<boolean>(IPC.playlistsTouchPlayed, { id }),
    pickCover: (playlistId: number) => invoke<{ playlistId: number; customCoverUri: string } | null>(IPC.playlistsPickCover, { playlistId }),
    clearCover: (playlistId: number) => invoke<{ playlistId: number; customCoverUri: null }>(IPC.playlistsClearCover, { playlistId }),
    toggleFavoriteArtist: (artistName: string, thumbnailUrl?: string | null) =>
      invoke<{ isFavorite: boolean; playlistId: number | null }>(IPC.artistsToggleFavorite, { artistName, thumbnailUrl }),
    favoriteArtists: () => invoke<Playlist[]>(IPC.artistsFavoriteList)
  },
  history: {
    record: (entry: { videoId: string; title: string; uploader: string; thumbnailUrl: string; source?: string }) =>
      invoke<boolean>(IPC.historyRecord, entry),
    list: (limit?: number) => invoke<HistoryRecord[]>(IPC.historyList, { limit }),
    clear: () => invoke<boolean>(IPC.historyClear)
  },
  searchHistory: {
    list: () => invoke<SearchHistoryRecord[]>(IPC.searchHistoryList),
    add: (entry: { videoId: string; title: string; uploader: string; thumbnailUrl: string }) =>
      invoke<boolean>(IPC.searchHistoryAdd, entry),
    remove: (videoId: string) => invoke<boolean>(IPC.searchHistoryRemove, { videoId }),
    clear: () => invoke<boolean>(IPC.searchHistoryClear)
  },
  spotify: {
    status: () => invoke<{ connected: boolean; canvasEnabled: boolean }>(IPC.spotifyStatus),
    connect: () => invoke<boolean>(IPC.spotifyConnect),
    disconnect: () => invoke<boolean>(IPC.spotifyDisconnect),
    canvas: (track: { videoId?: string; title: string; artist: string; album?: string | null }) => invoke<{ url: string | null }>(IPC.spotifyCanvas, { track })
  },
  youtube: {
    account: () => invoke<YouTubeAccountPublic>(IPC.youtubeAccount),
    signIn: () => invoke<YouTubeAccountPublic | null>(IPC.youtubeSignIn),
    signOut: () => invoke<YouTubeAccountPublic>(IPC.youtubeSignOut),
    syncLibrary: (force?: boolean) => invoke<YouTubeSyncResult>(IPC.youtubeSyncLibrary, { force: force === true })
  },
  yt: {
    search: (query: string, filter: MusicSearchType = 'all') => invoke<YTSearchResults>(IPC.ytSearch, { query, filter }),
    suggestions: (query: string) => invoke<YTSuggestions>(IPC.ytSuggestions, { query }),
    home: () => invoke<YTHomeFeed>(IPC.ytHome),
    explore: () => invoke<YTHomeFeed>(IPC.ytExplore),
    artist: (browseId: string) => invoke<YTArtistResult>(IPC.ytArtist, { browseId }),
    album: (browseId: string) => invoke<YTAlbumResult>(IPC.ytAlbum, { browseId }),
    playlist: (browseId: string) => invoke<YTPlaylistResult>(IPC.ytPlaylist, { browseId }),
    lyrics: (videoId: string) => invoke<string | null>(IPC.ytLyrics, { videoId }),
    upNext: (videoId: string, limit?: number) => invoke<Track[]>(IPC.ytUpNext, { videoId, limit }),
    resolveArtist: (name: string) => invoke<Track | null>(IPC.ytResolveArtist, { name }),
    heatmap: (videoId: string) => invoke<import('@shared/bestPart').Heatmap | null>(IPC.ytHeatmap, { videoId }),
    bestPart: (track: Track) => invoke<import('@shared/bestPart').BestPartStart>(IPC.ytBestPart, { track }),
    discover: (options: { seedVideoId?: string | null; seedTitle?: string | null; seedArtist?: string | null; seedThumbnailUrl?: string | null; limit?: number } = {}) => invoke<DiscoverResult>(IPC.ytDiscover, options),
    shows: (artistName: string) => invoke<import('@shared/shows').ArtistShowsResult | null>(IPC.showsForArtist, { artistName })
  },
  sources: {
    list: () => invoke<SourcesSnapshot>(IPC.sourcesList),
    identify: (url: string) => invoke<IdentifiedAddon>(IPC.sourcesIdentify, { url }),
    add: (url: string, label?: string) => invoke<SourceConfig>(IPC.sourcesAdd, { url, label }),
    update: (config: SourceConfig) => invoke<SourceConfig | null>(IPC.sourcesUpdate, { config }),
    remove: (id: string) => invoke<SourceConfig[]>(IPC.sourcesRemove, { id }),
    toggle: (id: string, enabled: boolean) => invoke<SourceConfig[]>(IPC.sourcesToggle, { id, enabled }),
    reorder: (ids: string[]) => invoke<string[]>(IPC.sourcesReorder, { ids }),
    health: (config: SourceConfig) => invoke<SourceHealthResult>(IPC.sourcesHealth, { config })
  },
  monochrome: {
    status: () => invoke<MonochromeSessionStatus>(IPC.monochromeStatus),
    verify: (interactive: boolean) => invoke<MonochromeSessionStatus>(IPC.monochromeVerify, { interactive })
  },
  lyrics: {
    fetch: (track: Track, forceSource?: string | null, prioritizeSyllableSync?: boolean) =>
      invoke<LyricsFetchResponse>(IPC.lyricsFetch, { track, forceSource: forceSource ?? null, prioritizeSyllableSync }),
    translate: (lines: LyricsLine[], language: string) =>
      invoke<{ lines: LyricsLine[]; sourceLanguage?: string; error?: string | null }>(IPC.lyricsTranslate, { lines, language })
  },
  stream: {
    resolve: (track: Track) => invoke<ResolvedStream>(IPC.streamResolve, { track }),
    release: (token: string) => invoke<boolean>(IPC.streamRelease, { token }),
    probeRemote: (url: string, headers?: Record<string, string>) =>
      invoke<{ proxyUrl: string; token: string }>(IPC.streamProbeRemote, { url, headers })
  },
  downloads: {
    list: () => invoke<DownloadRecord[]>(IPC.downloadsList),
    enqueue: (request: DownloadRequest) => invoke<DownloadResult>(IPC.downloadsEnqueue, { request }),
    cancel: (videoId: string) => invoke<boolean>(IPC.downloadsCancel, { videoId }),
    downloadPlaylist: (playlistId: number, name: string) =>
      invoke<DownloadPlaylistResult>(IPC.downloadsDownloadPlaylist, { playlistId, name })
  },
  imports: {
    youtube: (input: string) => invoke<YouTubeImportResult>(IPC.importsYouTube, { input }),
    spotify: (input: string) => invoke<SpotifyImportResult>(IPC.importsSpotify, { input }),
    pickBackupFile: () => invoke<{ filePath: string; content: string } | null>(IPC.importsPickBackupFile),
    importBackup: (content: string) => invoke<BackupImportSummary>(IPC.importsImportBackup, { content })
  },
  exportBackup: () => invoke<string | null>(IPC.exportBackup),
  openExternal: (url: string) => invoke<boolean>('app:openExternal', { url }),
  events: {
    on: (channel: string, listener: (payload: unknown) => void) => window.obsidian.on(channel, listener)
  }
}
