import { BrowserWindow, Notification, app, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { version as packageVersion } from '../../../package.json'
import { EVENTS, IPC } from '../../shared/ipc'
import type { AppInfo, LocalFolder, PlaylistTrack, ResolvedStream, Track } from '../../shared/types'
import { dbStats, listDownloads, listHistory, listSearchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory, clearHistory, recordPlay } from '../db/repositories/misc'
import { listLocalFolders, listLocalTracks, addLocalFolder, removeLocalFolder, deleteLocalTracksNotUnder, getLocalTrack } from '../db/repositories/localTracks'
import {
  addTrack,
  createPlaylist,
  isLocalId,
  deletePlaylist,
  ensureLikedSongs,
  getPlaylist,
  likedVideoIds,
  listDownloadFolders,
  listLocalPlaylists,
  listOnlinePlaylists,
  listPlaylists,
  listTracks,
  removeTrack,
  removeTrackById,
  renamePlaylist,
  setLiked,
  touchPlaylistPlayed,
  updatePlaylistCustomCover
} from '../db/repositories/playlists'
import { log } from '../logging/logger'
import { setBroadcast } from '../events'
import { requireString, requireStringArray, requireObject, optionalString } from './validate'
import { DEFAULT_SETTINGS } from '../settings/defaults'
import { getDbPath, getDownloadsDir, getUserDataDir } from '../paths'
import {
  activeForPlayback,
  addAddonConfig,
  buildAllConfigs,
  healthForConfig,
  identifySource,
  parseAddonConfigs,
  removeAddonConfig,
  reorderAddonConfigs,
  updateAddonConfig
} from '../sources/SourceRegistry'
import { getMonochromeSessionStatus, verifyMonochromeSession } from '../sources/monochrome/MonochromeSessionManager'
import { connectSpotify, disconnectSpotify, getCanvasUrl, getSpotifyStatus } from '../spotify/SpotifyCanvasService'
import { scanAllFolders, type ScanProgress } from '../library/LocalScanner'
import { resolveStream } from '../playback/StreamResolver'
import { getDiscoverTracks } from '../sources/youtube/YouTubeDiscover'
import { clearAppCache, getStorageInfo, removeAllAppData } from '../data/DataManagement'
import { cacheHomeFeed, loadCachedHomeFeed } from '../home/HomeCache'
import { getHeatmapForVideo } from '../sources/youtube/YouTubeHeatmap'
import { getBestPartForTrack } from '../discovery/BestPartService'
import { artistFavoriteTag } from '../../shared/playlists'
import { searchYouTubeMusic as searchArtistCatalog } from '../sources/youtube/YouTubeMusicClient'
import { checkForUpdates, getUpdateStatus, installUpdate } from '../updater/autoUpdater'
import { showsForArtist } from '../shows/ArtistShowsRepository'
import { refreshTrayMenu, updateTrayNowPlaying } from '../windows/tray'
import { consumePendingOpenRequests } from '../windows/deepLinks'
import { fetchLyrics } from '../lyrics/repository'
import { translateLyrics } from '../lyrics/translation'
import { DownloadManager, type DownloadRequest } from '../downloads/DownloadManager'
import { importYouTubeLink } from '../imports/YouTubeImporter'
import { syncYouTubeLibrary } from '../imports/YouTubeLibrarySync'
import { getAccountPublic } from '../account/YouTubeAccountManager'
import { openYouTubeLoginWindow, signOutYouTube } from '../windows/youtubeLogin'
import { importSpotifyLink } from '../imports/SpotifyImporter'
import { exportBackupJson, importBackupJson } from '../imports/BackupManager'
import {
  getAlbum,
  getArtist,
  getExplore,
  getHomeFeed,
  getLyricsFromYouTubeMusic,
  getPlaylist as getYouTubePlaylist,
  getSuggestions,
  getUpNextTracks,
  searchYouTubeMusic,
  type MusicSearchType
} from '../sources/youtube/YouTubeMusicClient'
import type { SettingsStore } from '../settings/SettingsStore'
import { streamProxy } from '../stream/StreamProxy'

export interface IpcDeps {
  settings: SettingsStore
  getMainWindow: () => BrowserWindow | null
}

function appVersion(): string {
  try {
    return app.getVersion()
  } catch {
    return packageVersion
  }
}

function formatHistoryTimestamp(ms: number): string {
  const d = new Date(ms)
  return d.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function registerIpc(deps: IpcDeps): void {
  const { settings, getMainWindow } = deps
  const downloadManager = new DownloadManager(settings)

  const broadcast = (channel: string, payload: unknown): void => {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
  setBroadcast(broadcast)

  const handle = (channel: string, fn: (payload: any) => unknown): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (_event, payload) => {
      try {
        return await fn(payload)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        log.warn('IPC', `${channel} failed: ${message}`)
        throw new Error(message)
      }
    })
  }

  // ── App & window ────────────────────────────────────────────────────────
  handle(IPC.appInfo, (): AppInfo => ({
    name: 'Obsidian Music',
    version: appVersion(),
    platform: process.platform,
    userDataPath: getUserDataDir(),
    dbPath: getDbPath(),
    streamProxyPort: streamProxy.getPort(),
    downloadsDir: getDownloadsDir(settings.getAll()),
    androidVersion: '3.5.4 (versionCode 18, commit 4fb34380)'
  }))
  handle(IPC.windowMinimize, () => {
    getMainWindow()?.minimize()
  })
  handle(IPC.windowToggleMaximize, () => {
    const win = getMainWindow()
    if (!win) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  handle(IPC.windowClose, () => {
    getMainWindow()?.close()
  })
  handle(IPC.windowIsMaximized, () => getMainWindow()?.isMaximized() ?? false)

  // ── Player integration (tray tooltip, window title, OS notifications) ──
  handle(
    IPC.playerNowPlaying,
    ({ title, artist, isPlaying, artworkPath, notify }: { title?: string | null; artist?: string | null; isPlaying?: boolean; artworkPath?: string | null; notify?: boolean }) => {
      updateTrayNowPlaying({ title: title ?? null, artist: artist ?? null, isPlaying: isPlaying === true })
      refreshTrayMenu(getMainWindow, () => app.quit())
      const win = getMainWindow()
      if (win && !win.isDestroyed()) {
        win.setTitle(title ? `${title}${artist ? ' — ' + artist : ''} · Obsidian Music` : 'Obsidian Music')
        if (notify === true && title && settings.get('show_os_notifications') === true && !win.isFocused()) {
          try {
            const iconPath = artworkPath && fs.existsSync(artworkPath) ? artworkPath : path.join(__dirname, '../../resources/icon.png')
            new Notification({ title, body: artist || 'Obsidian Music', icon: iconPath }).show()
          } catch (error) {
            log.warn('Notification', `Could not show notification: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      }
      return true
    }
  )
  handle(IPC.appUpdateStatus, () => getUpdateStatus())
  handle(IPC.appConsumeOpenRequests, () => consumePendingOpenRequests())
  handle(IPC.appSetLaunchAtLogin, ({ enabled }: { enabled: boolean }) => {
    const on = enabled === true
    try {
      app.setLoginItemSettings({ openAtLogin: on })
    } catch (error) {
      log.warn('IPC', `setLoginItemSettings failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    settings.set('launch_at_login', on)
    return on
  })
  handle(IPC.appUpdateCheck, () => checkForUpdates())
  handle(IPC.appInstallUpdate, () => installUpdate())
  handle(IPC.appCheckUpdate, async () => {
    const res = await fetch('https://api.github.com/repos/RavaniRoshan/obsidian-music-windows/releases/latest', {
      headers: { 'User-Agent': 'ObsidianMusic-Windows', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(12_000)
    })
    if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`)
    const json = (await res.json()) as Record<string, any>
    return {
      tagName: String(json.tag_name ?? ''),
      name: String(json.name ?? ''),
      htmlUrl: String(json.html_url ?? ''),
      publishedAt: String(json.published_at ?? ''),
      body: String(json.body ?? '').slice(0, 2000)
    }
  })

  // ── Settings ────────────────────────────────────────────────────────────
  handle(IPC.settingsGetAll, () => settings.getAll())
  handle(IPC.settingsSet, ({ key, value }: { key: string; value: unknown }) => {
    if (typeof key !== 'string' || !(key in DEFAULT_SETTINGS)) throw new Error(`Unknown setting: ${String(key)}`)
    const next = settings.set(key as never, value as never)
    broadcast(EVENTS.settingsChanged, { key, value })
    return next
  })
  handle(IPC.settingsReset, ({ keys }: { keys?: string[] } = {}) => {
    const next = settings.reset(keys)
    broadcast(EVENTS.settingsChanged, { key: '*', value: null })
    return next
  })

  // ── Data & storage management ─────────────────────────────────────────
  handle(IPC.appStorageInfo, () => getStorageInfo(settings))
  handle(IPC.appClearCache, () => clearAppCache(settings))
  handle(IPC.appRemoveAllData, async ({ includeDownloads, relaunch }: { includeDownloads?: boolean; relaunch?: boolean } = {}) => {
    downloadManager.cancelAll()
    const result = await removeAllAppData(settings, { includeDownloads: includeDownloads === true })
    if (relaunch !== false) {
      setTimeout(() => {
        try {
          app.relaunch()
        } catch (error) {
          log.warn('IPC', `app.relaunch failed: ${error instanceof Error ? error.message : String(error)}`)
        }
        app.exit(0)
      }, 300)
    }
    return result
  })
  handle(IPC.appOpenDataFolder, async () => {
    const err = await shell.openPath(getUserDataDir())
    return err === ''
  })

  // ── Database stats ─────────────────────────────────────────────────────
  handle(IPC.dbStats, () => dbStats())

  // ── Local library ──────────────────────────────────────────────────────
  handle(IPC.libraryPickFolder, async () => {
    const win = getMainWindow()
    const result = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Choose a folder',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  const syncFoldersSetting = (): LocalFolder[] => {
    const folders = listLocalFolders()
    settings.set('local_folders', folders.map((f) => f.path))
    return folders
  }

  handle(IPC.libraryAddFolder, ({ folderPath }: { folderPath: string }) => {
    requireString(folderPath, 'folderPath', 1000)
    if (!folderPath || !fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
      throw new Error(`Not a folder: ${folderPath}`)
    }
    addLocalFolder(folderPath)
    return syncFoldersSetting()
  })
  handle(IPC.libraryRemoveFolder, ({ folderPath }: { folderPath: string }) => {
    requireString(folderPath, 'folderPath', 1000)
    removeLocalFolder(folderPath)
    const folders = syncFoldersSetting()
    deleteLocalTracksNotUnder(folders.map((f) => f.path))
    return folders
  })
  handle(IPC.libraryListFolders, () => listLocalFolders())

  let scanInFlight: Promise<{ total: number; added: number; skipped: number; removed: number; errors: number }> | null = null
  handle(IPC.libraryScan, ({ force }: { force?: boolean } = {}) => {
    if (scanInFlight) return scanInFlight
    scanInFlight = scanAllFolders(
      (progress: ScanProgress) => broadcast(EVENTS.scanProgress, progress),
      force === true
    ).finally(() => {
      scanInFlight = null
    })
    return scanInFlight
  })
  handle(IPC.libraryListTracks, () => listLocalTracks())
  handle(IPC.libraryImportDropped, async ({ paths: droppedPaths }: { paths: string[] }) => {
    requireStringArray(droppedPaths, 'paths', 1000)
    const folders = listLocalFolders().map((f) => f.path)
    const addedFolders: string[] = []
    for (const raw of droppedPaths ?? []) {
      try {
        const p = path.resolve(String(raw))
        const stat = fs.statSync(p)
        let dir: string | null = null
        if (stat.isDirectory()) dir = p
        else if (stat.isFile() && ['.mp3', '.m4a', '.flac', '.ogg', '.opus', '.wav', '.aac', '.webm'].includes(path.extname(p).toLowerCase())) dir = path.dirname(p)
        if (!dir) continue
        if (!folders.some((f) => f.toLowerCase() === dir!.toLowerCase()) && !addedFolders.some((f) => f.toLowerCase() === dir!.toLowerCase())) {
          addLocalFolder(dir)
          addedFolders.push(dir)
        }
      } catch {
        // ignore missing / unreadable dropped paths
      }
    }
    if (addedFolders.length > 0) syncFoldersSetting()
    const scan = await scanAllFolders((progress: ScanProgress) => broadcast(EVENTS.scanProgress, progress))
    return { addedFolders, scan }
  })
  handle(IPC.libraryImportFolderAsPlaylist, ({ folderPath, name }: { folderPath: string; name?: string }) => {
    const root = path.resolve(folderPath).toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')
    const tracks = listLocalTracks().filter((t) => {
      const p = path.resolve(t.path).toLowerCase().replace(/\\/g, '/')
      return p === root || p.startsWith(root + '/')
    })
    if (tracks.length === 0) throw new Error('No audio files found in that folder')
    const playlistName = (name ?? path.basename(folderPath)).trim() || 'Local playlist'
    const id = createPlaylist(playlistName)
    tracks.forEach((t, index) => {
      addTrack(id, {
        videoId: t.id,
        title: t.title,
        artist: t.artist,
        thumbnailUrl: '',
        durationSec: t.durationSec,
        sourcePosition: index
      })
    })
    return { playlistId: id, added: tracks.length }
  })

  // ── Playlists ───────────────────────────────────────────────────────────
  handle(IPC.playlistsList, () => ({
    playlists: listPlaylists(),
    online: listOnlinePlaylists(),
    local: listLocalPlaylists(),
    downloadFolders: listDownloadFolders()
  }))
  handle(IPC.playlistsListTracks, ({ playlistId }: { playlistId: number }) => listTracks(playlistId))
  handle(IPC.playlistsCreate, ({ name }: { name: string }) => {
    requireString(name, 'name', 300)
    const clean = (name ?? '').trim()
    if (!clean) throw new Error('Playlist name cannot be empty')
    return createPlaylist(clean)
  })
  handle(IPC.playlistsRename, ({ id, name }: { id: number; name: string }) => {
    requireString(name, 'name', 300)
    const clean = (name ?? '').trim()
    if (!clean) throw new Error('Playlist name cannot be empty')
    renamePlaylist(id, clean)
    return getPlaylist(id)
  })
  handle(IPC.playlistsDelete, ({ id }: { id: number }) => {
    const playlist = getPlaylist(id)
    if (!playlist) throw new Error('Playlist not found')
    if (playlist.isLikedSongs) throw new Error('Liked Songs cannot be deleted')
    deletePlaylist(id)
    return true
  })
  handle(IPC.playlistsAddTrack, ({ playlistId, track }: { playlistId: number; track: Track }) => {
    return addTrack(playlistId, {
      videoId: track.videoId,
      title: track.title,
      artist: track.artist,
      thumbnailUrl: track.thumbnailUrl ?? '',
      durationSec: track.durationSec ?? null
    })
  })
  handle(IPC.playlistsRemoveTrack, ({ playlistId, videoId, trackId }: { playlistId: number; videoId?: string; trackId?: number }) => {
    if (trackId != null) removeTrackById(trackId)
    else if (videoId) removeTrack(playlistId, videoId)
    return true
  })
  handle(IPC.playlistsSetLiked, ({ videoId, title, artist, thumbnailUrl, liked }: { videoId: string; title: string; artist: string; thumbnailUrl?: string | null; liked: boolean }) => {
    return setLiked(videoId, title, artist, thumbnailUrl, liked)
  })
  handle(IPC.playlistsLikedIds, () => likedVideoIds())
  handle(IPC.playlistsEnsureLikedSongs, () => ensureLikedSongs())
  handle(IPC.playlistsTouchPlayed, ({ id }: { id: number }) => {
    touchPlaylistPlayed(id)
    return true
  })
  handle(IPC.playlistsPickCover, async ({ playlistId }: { playlistId: number }) => {
    const win = getMainWindow()
    const result = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Choose a playlist cover image',
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const sourcePath = result.filePaths[0]
    const ext = path.extname(sourcePath).toLowerCase() || '.jpg'
    const coversDir = path.join(getUserDataDir(), 'covers')
    fs.mkdirSync(coversDir, { recursive: true })
    const target = path.join(coversDir, `cover-${playlistId}${ext}`)
    fs.copyFileSync(sourcePath, target)
    // Remove an older cover with a different extension
    for (const otherExt of ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']) {
      const other = path.join(coversDir, `cover-${playlistId}${otherExt}`)
      if (other.toLowerCase() !== target.toLowerCase() && fs.existsSync(other)) {
        try {
          fs.rmSync(other, { force: true })
        } catch {
          // ignore
        }
      }
    }
    updatePlaylistCustomCover(playlistId, target)
    return { playlistId, customCoverUri: target }
  })
  handle(IPC.playlistsClearCover, ({ playlistId }: { playlistId: number }) => {
    updatePlaylistCustomCover(playlistId, null)
    return { playlistId, customCoverUri: null }
  })
  handle(IPC.artistsToggleFavorite, ({ artistName, thumbnailUrl }: { artistName: string; thumbnailUrl?: string | null }) => {
    requireString(artistName, 'artistName', 300)
    const clean = artistName.trim()
    if (!clean) throw new Error('Artist name is empty')
    const tag = artistFavoriteTag(clean)
    const existing = listPlaylists().find((p) => p.spotifyPlaylistId === tag)
    if (existing) {
      deletePlaylist(existing.id)
      return { isFavorite: false, playlistId: null as number | null }
    }
    const id = createPlaylist(`${clean} (Artist)`, { spotifyPlaylistId: tag, coverArtUrl: thumbnailUrl ?? null })
    return { isFavorite: true, playlistId: id as number | null }
  })
  handle(IPC.artistsFavoriteList, () => listPlaylists().filter((p) => p.spotifyPlaylistId?.startsWith('artist:') ?? false))

  // ── History ────────────────────────────────────────────────────────────
  handle(IPC.historyRecord, ({ videoId, title, uploader, thumbnailUrl, source }: { videoId: string; title: string; uploader: string; thumbnailUrl: string; source?: string }) => {
    const now = Date.now()
    recordPlay({ videoId, title, uploader, thumbnailUrl, timestampMs: now, timestampStr: formatHistoryTimestamp(now), lastSource: source ?? 'home' })
    return true
  })
  handle(IPC.historyList, ({ limit }: { limit?: number } = {}) => listHistory(limit ?? 200))
  handle(IPC.historyClear, () => {
    clearHistory()
    return true
  })

  // ── Search history ─────────────────────────────────────────────────────
  handle(IPC.searchHistoryList, () => listSearchHistory())
  handle(IPC.searchHistoryAdd, ({ videoId, title, uploader, thumbnailUrl }: { videoId: string; title: string; uploader: string; thumbnailUrl: string }) => {
    addSearchHistory({ videoId, title, uploader, thumbnailUrl })
    return true
  })
  handle(IPC.searchHistoryRemove, ({ videoId }: { videoId: string }) => {
    removeSearchHistory(videoId)
    return true
  })
  handle(IPC.searchHistoryClear, () => {
    clearSearchHistory()
    return true
  })

  // ── YouTube account & library sync ────────────────────────────────────
  handle(IPC.youtubeAccount, () => getAccountPublic())
  handle(IPC.youtubeSignIn, () => openYouTubeLoginWindow(getMainWindow()))
  handle(IPC.youtubeSignOut, async () => {
    await signOutYouTube()
    return getAccountPublic()
  })
  handle(IPC.youtubeSyncLibrary, async ({ force }: { force?: boolean } = {}) => {
    const res = await syncYouTubeLibrary({ force: force === true })
    settings.set('last_youtube_sync_at', Date.now())
    return res
  })

  // ── YouTube Music catalogue ──────────────────────────────────────────
  handle(IPC.ytSearch, ({ query, filter }: { query: string; filter?: MusicSearchType }) =>
    searchYouTubeMusic(query, filter ?? 'all')
  )
  handle(IPC.ytSuggestions, ({ query }: { query: string }) => withTimeout(getSuggestions(query), { queries: [], songs: [] }, 10_000))
  handle(IPC.ytHome, async () => {
    try {
      const feed = await getHomeFeed()
      cacheHomeFeed(feed)
      return { ...feed, fromCache: false }
    } catch (error) {
      const cached = loadCachedHomeFeed()
      if (cached) {
        return { ...cached, error: error instanceof Error ? error.message : String(error) }
      }
      throw error
    }
  })
  handle(IPC.ytExplore, () => getExplore())
  handle(IPC.ytArtist, ({ browseId }: { browseId: string }) => getArtist(browseId))
  handle(IPC.ytAlbum, ({ browseId }: { browseId: string }) => getAlbum(browseId))
  handle(IPC.ytPlaylist, ({ browseId }: { browseId: string }) => getYouTubePlaylist(browseId))
  handle(IPC.ytLyrics, ({ videoId }: { videoId: string }) => getLyricsFromYouTubeMusic(videoId))
  handle(IPC.ytUpNext, ({ videoId, limit }: { videoId: string; limit?: number }) => getUpNextTracks(videoId, limit ?? 25))
  handle(IPC.ytDiscover, (options: { seedVideoId?: string | null; seedTitle?: string | null; seedArtist?: string | null; seedThumbnailUrl?: string | null; limit?: number } = {}) => getDiscoverTracks(options))
  handle(IPC.ytHeatmap, ({ videoId }: { videoId: string }) => {
    requireString(videoId, 'videoId', 100)
    return getHeatmapForVideo(videoId)
  })
  handle(IPC.ytBestPart, ({ track }: { track: Track }) => {
    const obj = requireObject(track, 'track')
    requireString(obj.videoId, 'track.videoId', 300)
    requireString(obj.title, 'track.title', 1000)
    requireString(obj.artist, 'track.artist', 1000)
    return getBestPartForTrack(track, settings)
  })
  handle(IPC.appSaveImage, async ({ dataUrl, defaultName, saveToDownloads }: { dataUrl: string; defaultName?: string; saveToDownloads?: boolean }) => {
    requireString(dataUrl, 'dataUrl', 30_000_000)
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!match) throw new Error('Expected a PNG data URL')
    const buf = Buffer.from(match[1], 'base64')
    const safeName = (defaultName ?? `obsidian-story-${Date.now()}.png`).replace(/[\\/:*?"<>|]/g, '_')
    const dir = path.join(getDownloadsDir(settings.getAll()), 'Stories')
    let filePath: string
    if (saveToDownloads === true) {
      fs.mkdirSync(dir, { recursive: true })
      filePath = path.join(dir, safeName)
    } else {
      const win = getMainWindow()
      const result = await dialog.showSaveDialog(win ?? undefined!, {
        title: 'Save story card',
        defaultPath: path.join(dir, safeName),
        filters: [{ name: 'PNG image', extensions: ['png'] }]
      })
      if (result.canceled || !result.filePath) return null
      filePath = result.filePath
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, buf)
    return filePath
  })
  handle(IPC.ytResolveArtist, async ({ name }: { name: string }) => {
    requireString(name, 'name', 300)
    const res = await searchArtistCatalog(name.trim(), 'artist')
    return res.artists[0] ?? null
  })
  handle(IPC.showsForArtist, ({ artistName }: { artistName: string }) => showsForArtist(artistName))

  // ── Sources & Native Lossless ─────────────────────────────────────────
  handle(IPC.sourcesList, () => ({
    configs: buildAllConfigs(settings.getAll()),
    monochrome: getMonochromeSessionStatus(),
    activePlaybackKinds: activeForPlayback(settings).map((s) => s.kind)
  }))
  handle(IPC.sourcesIdentify, async ({ url }: { url: string }) => {
    requireString(url, 'url', 2000)
    const identified = await identifySource(url)
    return identified
  })
  handle(IPC.sourcesAdd, ({ url, label }: { url: string; label?: string }) => {
    requireString(url, 'url', 2000)
    optionalString(label, 'label', 200)
    const identified = identifySource(url)
    return identified.then(({ config }) => {
      const toSave = { ...config, label: (label ?? '').trim() || config.label }
      const added = addAddonConfig(settings, toSave)
      broadcast(EVENTS.settingsChanged, { key: 'addon_sources_json', value: null })
      return added
    })
  })
  handle(IPC.sourcesUpdate, ({ config }: { config: any }) => {
    const updated = updateAddonConfig(settings, {
      ...config,
      id: String(config?.id ?? ''),
      kind: 'addon',
      label: String(config?.label ?? ''),
      baseUrl: String(config?.baseUrl ?? ''),
      enabled: config?.enabled !== false,
      allowDownloads: config?.allowDownloads !== false,
      checkValidLossless: config?.checkValidLossless === true,
      supportsLossless: config?.supportsLossless === true,
      supportsHiRes: config?.supportsHiRes === true,
      supportsDolbyAtmos: config?.supportsDolbyAtmos === true,
      customHeaders: config?.customHeaders && typeof config.customHeaders === 'object' ? config.customHeaders : {}
    })
    broadcast(EVENTS.settingsChanged, { key: 'addon_sources_json', value: null })
    return updated
  })
  handle(IPC.sourcesRemove, ({ id }: { id: string }) => {
    const remaining = removeAddonConfig(settings, id)
    broadcast(EVENTS.settingsChanged, { key: 'addon_sources_json', value: null })
    return remaining
  })
  handle(IPC.sourcesToggle, ({ id, enabled }: { id: string; enabled: boolean }) => {
    if (id === 'jiosaavn') {
      settings.set('jiosaavn_enabled', enabled === true)
      broadcast(EVENTS.settingsChanged, { key: 'jiosaavn_enabled', value: enabled })
      return buildAllConfigs(settings.getAll())
    }
    if (id === 'youtube') return buildAllConfigs(settings.getAll())
    if (id === 'monochrome') {
      // Native Lossless is enabled by selecting the Native Lossless quality tier
      settings.set('audio_quality_wifi', enabled ? 'MONOCHROME_LOSSLESS' : 'LOSSLESS')
      broadcast(EVENTS.settingsChanged, { key: 'audio_quality_wifi', value: settings.get('audio_quality_wifi') })
      return buildAllConfigs(settings.getAll())
    }
    const target = parseAddonConfigs(settings.getAll()).find((c) => c.id === id)
    if (target) {
      updateAddonConfig(settings, { ...target, enabled: enabled === true })
    }
    broadcast(EVENTS.settingsChanged, { key: 'addon_sources_json', value: null })
    return buildAllConfigs(settings.getAll())
  })
  handle(IPC.sourcesReorder, ({ ids }: { ids: string[] }) => {
    const reordered = reorderAddonConfigs(settings, ids ?? [])
    broadcast(EVENTS.settingsChanged, { key: 'addon_sources_json', value: null })
    return reordered.map((c) => c.id)
  })
  handle(IPC.sourcesHealth, ({ config }: { config: any }) => healthForConfig(config, settings))
  handle(IPC.monochromeStatus, () => getMonochromeSessionStatus())
  handle(IPC.monochromeVerify, ({ interactive }: { interactive?: boolean } = {}) =>
    verifyMonochromeSession({ interactive: interactive === true, parent: getMainWindow() ?? undefined })
  )

  // ── Downloads ──────────────────────────────────────────────────────────
  handle(IPC.downloadsEnqueue, ({ request }: { request: DownloadRequest }) => downloadManager.downloadTrack(request))
  handle(IPC.downloadsCancel, ({ videoId }: { videoId: string }) => downloadManager.cancelDownload(videoId))
  handle(IPC.downloadsList, () => listDownloads())
  handle(IPC.downloadsDownloadPlaylist, ({ playlistId, name }: { playlistId: number; name: string }) =>
    downloadManager.downloadPlaylist(playlistId, name)
  )

  // ── Imports / exports ──────────────────────────────────────────────────
  handle(IPC.importsYouTube, ({ input }: { input: string }) => importYouTubeLink(input))
  handle(IPC.importsSpotify, ({ input }: { input: string }) => importSpotifyLink(input))
  handle(IPC.importsPickBackupFile, async () => {
    const win = getMainWindow()
    const result = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Choose an Obsidian JSON backup',
      filters: [{ name: 'JSON backup', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const filePath = result.filePaths[0]
    const content = fs.readFileSync(filePath, 'utf8')
    return { filePath, content }
  })
  handle(IPC.importsImportBackup, ({ content }: { content: string }) => importBackupJson(content))
  handle(IPC.exportBackup, async () => {
    const win = getMainWindow()
    const dateStr = new Date().toISOString().slice(0, 10)
    const result = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Export Obsidian data',
      defaultPath: path.join(getDownloadsDir(settings.getAll()), `obsidian-backup-${dateStr}.json`),
      filters: [{ name: 'JSON backup', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return null
    fs.mkdirSync(path.dirname(result.filePath), { recursive: true })
    fs.writeFileSync(result.filePath, exportBackupJson(), 'utf8')
    return result.filePath
  })

  // ── Lyrics ─────────────────────────────────────────────────────────────
  handle(
    IPC.lyricsFetch,
    async ({ track, forceSource, prioritizeSyllableSync }: { track: Track; forceSource?: string | null; prioritizeSyllableSync?: boolean }) => {
      const all = settings.getAll()
      let localPath: string | null = null
      if (isLocalId(track.videoId) || track.isLocal) localPath = getLocalTrack(track.videoId)?.path ?? track.localPath ?? null
      return fetchLyrics({
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        durationMs: Math.max(0, Math.round((track.durationSec ?? 0) * 1000)),
        album: track.album ?? null,
        isrc: track.isrc ?? null,
        sources: all.lyrics_sources,
        order: all.lyrics_source_order,
        prioritizeSyllableSync: prioritizeSyllableSync ?? all.prioritize_syllable_sync,
        localPath,
        forceSource: forceSource ?? null
      })
    }
  )
  handle(IPC.lyricsTranslate, async ({ lines, language }: { lines: import('../../shared/types').LyricsLine[]; language: string }) => {
    requireString(language, 'language', 20)
    if (!Array.isArray(lines)) throw new Error('lines must be an array')
    if (lines.length > 5000) throw new Error('Too many lyric lines')
    const result = await translateLyrics(lines, language)
    if (!result) return { lines, error: 'Translation unavailable' }
    return { lines: result.lines, sourceLanguage: result.sourceLanguage }
  })

  // ── Spotify Canvas ─────────────────────────────────────────────────────
  handle(IPC.spotifyStatus, () => getSpotifyStatus())
  handle(IPC.spotifyConnect, () => connectSpotify(getMainWindow()))
  handle(IPC.spotifyDisconnect, () => disconnectSpotify())
  handle(IPC.spotifyCanvas, ({ track }: { track: { videoId?: string; title: string; artist: string; album?: string | null } }) => {
    requireString(track?.title, 'track.title', 1000)
    requireString(track?.artist, 'track.artist', 1000)
    return getCanvasUrl(track)
  })

  // ── Streams ────────────────────────────────────────────────────────────
  handle(IPC.streamResolve, async ({ track }: { track: Track }): Promise<ResolvedStream> => {
    const obj = requireObject(track, 'track')
    requireString(obj.videoId, 'track.videoId', 300)
    optionalString(obj.title, 'track.title', 1000)
    optionalString(obj.artist, 'track.artist', 1000)
    return resolveStream(settings, track)
  })
  handle(IPC.streamRelease, ({ token }: { token: string }) => {
    streamProxy.release(token)
    return true
  })
  handle(IPC.streamProbeRemote, ({ url, headers }: { url: string; headers?: Record<string, string> }) => {
    const token = streamProxy.registerRemote(url, headers ?? {})
    return { proxyUrl: `${streamProxy.baseUrl}/audio/${token}`, token }
  })

  // ── Misc ────────────────────────────────────────────────────────────────
  handle('app:openExternal', ({ url }: { url: string }) => {
    if (/^https:\/\//i.test(url)) {
      void shell.openExternal(url)
      return true
    }
    return false
  })
  handle('app:listDownloads', () => listDownloads())
  handle('app:playlistTracks', ({ playlistId }: { playlistId: number }): PlaylistTrack[] => listTracks(playlistId))
}

/** Resolves with the promise result, or with `fallback` after `ms` milliseconds. */
function withTimeout<T>(promise: Promise<T>, fallback: T, ms: number): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      log.warn('IPC', `Request timed out after ${ms} ms; using fallback`)
      resolve(fallback)
    }, ms)
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(fallback)
      }
    )
  })
}
