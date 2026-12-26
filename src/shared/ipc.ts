/**
 * IPC channel names. Every renderer -> main call goes through `window.obsidian.invoke(channel, payload)`.
 * Main -> renderer events go through `window.obsidian.on(event, listener)`.
 */
export const IPC = {
  // App / window
  appInfo: 'app:info',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggleMaximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:isMaximized',

  // Settings
  settingsGetAll: 'settings:getAll',
  settingsSet: 'settings:set',
  settingsReset: 'settings:reset',

  // Database
  dbStats: 'db:stats',

  // Player -> shell integration (tray, title bar, notifications)
  playerNowPlaying: 'player:nowPlaying',
  appCheckUpdate: 'app:checkUpdate',
  appUpdateStatus: 'app:updateStatus',
  appUpdateCheck: 'app:updateCheck',
  appInstallUpdate: 'app:installUpdate',
  appConsumeOpenRequests: 'app:consumeOpenRequests',
  appSetLaunchAtLogin: 'app:setLaunchAtLogin',
  appStorageInfo: 'app:storageInfo',
  appClearCache: 'app:clearCache',
  appRemoveAllData: 'app:removeAllData',
  appOpenDataFolder: 'app:openDataFolder',

  // Local library
  libraryPickFolder: 'library:pickFolder',
  libraryAddFolder: 'library:addFolder',
  libraryRemoveFolder: 'library:removeFolder',
  libraryListFolders: 'library:listFolders',
  libraryScan: 'library:scan',
  libraryListTracks: 'library:listTracks',
  libraryImportFolderAsPlaylist: 'library:importFolderAsPlaylist',
  libraryImportDropped: 'library:importDropped',

  // Playlists / liked songs / history
  playlistsList: 'playlists:list',
  playlistsListTracks: 'playlists:listTracks',
  playlistsCreate: 'playlists:create',
  playlistsRename: 'playlists:rename',
  playlistsDelete: 'playlists:delete',
  playlistsAddTrack: 'playlists:addTrack',
  playlistsRemoveTrack: 'playlists:removeTrack',
  playlistsSetLiked: 'playlists:setLiked',
  playlistsLikedIds: 'playlists:likedIds',
  playlistsEnsureLikedSongs: 'playlists:ensureLikedSongs',
  playlistsTouchPlayed: 'playlists:touchPlayed',
  playlistsPickCover: 'playlists:pickCover',
  playlistsClearCover: 'playlists:clearCover',
  artistsToggleFavorite: 'artists:toggleFavorite',
  artistsFavoriteList: 'artists:favoriteList',
  historyRecord: 'history:record',
  historyList: 'history:list',
  historyClear: 'history:clear',
  searchHistoryList: 'searchHistory:list',
  searchHistoryAdd: 'searchHistory:add',
  searchHistoryRemove: 'searchHistory:remove',
  searchHistoryClear: 'searchHistory:clear',

  // YouTube account & library sync
  youtubeAccount: 'youtube:account',
  youtubeSignIn: 'youtube:signIn',
  youtubeSignOut: 'youtube:signOut',
  youtubeSyncLibrary: 'youtube:syncLibrary',

  // YouTube Music catalogue
  ytSearch: 'yt:search',
  ytSuggestions: 'yt:suggestions',
  ytHome: 'yt:home',
  ytExplore: 'yt:explore',
  ytArtist: 'yt:artist',
  ytAlbum: 'yt:album',
  ytPlaylist: 'yt:playlist',
  ytLyrics: 'yt:lyrics',
  ytUpNext: 'yt:upNext',
  ytDiscover: 'yt:discover',
  ytResolveArtist: 'yt:resolveArtist',
  ytHeatmap: 'yt:heatmap',
  ytBestPart: 'yt:bestPart',
  appSaveImage: 'app:saveImage',

  // External data
  showsForArtist: 'shows:forArtist',

  // Sources & Native Lossless
  sourcesList: 'sources:list',
  sourcesIdentify: 'sources:identify',
  sourcesAdd: 'sources:add',
  sourcesUpdate: 'sources:update',
  sourcesRemove: 'sources:remove',
  sourcesToggle: 'sources:toggle',
  sourcesReorder: 'sources:reorder',
  sourcesHealth: 'sources:health',
  monochromeStatus: 'monochrome:status',
  monochromeVerify: 'monochrome:verify',

  // Spotify Canvas
  spotifyStatus: 'spotify:status',
  spotifyConnect: 'spotify:connect',
  spotifyDisconnect: 'spotify:disconnect',
  spotifyCanvas: 'spotify:canvas',

  // Downloads
  downloadsEnqueue: 'downloads:enqueue',
  downloadsCancel: 'downloads:cancel',
  downloadsList: 'downloads:list',
  downloadsDownloadPlaylist: 'downloads:downloadPlaylist',

  // Imports / exports
  importsYouTube: 'imports:youtube',
  importsSpotify: 'imports:spotify',
  importsPickBackupFile: 'imports:pickBackupFile',
  importsImportBackup: 'imports:importBackup',
  exportBackup: 'exportBackup:save',

  // Lyrics
  lyricsFetch: 'lyrics:fetch',
  lyricsTranslate: 'lyrics:translate',

  // Streams
  streamResolve: 'stream:resolve',
  streamRelease: 'stream:release',
  streamProbeRemote: 'stream:probeRemote'
} as const

/** Main -> renderer push events. */
export const EVENTS = {
  toast: 'event:toast',
  downloadProgress: 'event:downloadProgress',
  scanProgress: 'event:scanProgress',
  settingsChanged: 'event:settingsChanged',
  trackChanged: 'event:trackChanged',
  trayCommand: 'event:trayCommand',
  youtubeAccountChanged: 'event:youtubeAccountChanged',
  updateStatus: 'event:updateStatus',
  openRequest: 'event:openRequest'
} as const
