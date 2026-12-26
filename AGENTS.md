# AGENTS.md — Obsidian Music for Windows

Onboarding document for a fresh agent picking up this project. It records everything important from the
original porting session: how the app is put together, how to build and test it, where data lives, what
is done, and the traps we already hit.

> On a case-insensitive Windows filesystem this file is also `agent.md`.

---

## 1. What this project is

| | |
|---|---|
| Product | **Obsidian Music for Windows** — a full Windows desktop music player |
| Location | `C:\Users\shiva\Obsidian-Music-Desktop` |
| Upstream | [Varun7009/Obsidian-Music](https://github.com/Varun7009/Obsidian-Music) (Android, Kotlin/Compose, GPL-3.0), v3.5.4, versionCode 18, commit `4fb343803a59d0837329b1170f4e1032d7decd79` (510 Kotlin files, 178,626 lines) |
| License | **GPL-3.0** (`LICENSE`). Attribution in `NOTICE.md`. Must stay GPL-3.0 with notices. |
| Repo | https://github.com/RavaniRoshan/obsidian-music-windows (**public**, `main`, remote `git@github.com:RavaniRoshan/obsidian-music-windows.git`) |
| Website | https://ravaniroshan.github.io/obsidian-music-windows/ (GitHub Pages, source in `website/`) |
| Releases | https://github.com/RavaniRoshan/obsidian-music-windows/releases (latest: **v3.7.1**) |
| Design system | `design.md` ("Obsidian Glass") |
| App version | `3.7.1` in `package.json` (read with `app.getVersion()`; the IPC fallback reads the same package version) |

The Windows app is a **from-scratch TypeScript/Electron/React implementation** of the Android app's
feature set (no Kotlin code was copied), but it is a derivative of its design/behaviour and keeps the
GPL-3.0 license and attribution.

---

## 2. Tech stack

- **Shell:** Electron 45.8.2 (Chromium 156, Node 24.24), `electron-vite` 6, Vite 8, TypeScript 5.9.
- **UI (renderer):** React 19, Tailwind CSS 4 (`@tailwindcss/vite`), Radix UI (`radix-ui` 1.10: Dialog, Switch, Tooltip, DropdownMenu, ContextMenu), Motion 15 (`motion/react`), Zustand 5, lucide-react.
- **Main process:** Node 24 built-ins (`node:sqlite` `DatabaseSync`, `node:crypto`, `node:http`, `node:child_process`), `youtubei.js` 18.3.0, `music-metadata` 13.8.0, `ffmpeg-static` 5.3.0, `electron-updater` 6.8.
- **YouTube stream extraction:** bundled **`yt-dlp.exe`** (2026.12.12) sidecar primary, `youtubei.js` clients as verified fallback.
- **Packaging:** electron-builder 26 (NSIS installer + portable exe).
- **Tests:** Vitest 5 (unit/integration), Playwright 1.66 (Electron E2E), Python Playwright (website, `npm run test:site`).

---

## 3. Quick commands

```bash
cd C:\Users\shiva\Obsidian-Music-Desktop

# One-time setup (after fresh clone / npm install)
node node_modules/electron/install.js      # Electron 45 has NO postinstall script
npm run fetch:ytdlp                        # downloads tools/yt-dlp.exe (git-ignored)

npm run dev            # electron-vite dev (hot reload)
npm run build          # builds out/main, out/preload, out/renderer
npm run typecheck      # tsc --noEmit for tsconfig.node.json and tsconfig.web.json
npm run lint           # eslint .
npm run test           # Vitest unit/integration (offline, mock servers)
npm run test:live      # Vitest live network tests (YouTube, JioSaavn, Monochrome, lyrics, imports, Songkick)
npm run test:e2e       # Playwright Electron E2E
npm run test:site      # Python Playwright website test (needs Python playwright)
npm run package        # build + dist/ObsidianMusic-<ver>-x64.exe + dist/ObsidianMusic-<ver>-portable.exe + latest.yml
npm run verify:installer   # silent install → check files → launch → silent uninstall
npm run icons          # regenerates build/icon.ico + resources/*.png
node scripts/capture-screenshots.mjs  # re-captures website/assets/screenshots/*.png from the running app
```

`npm run test:e2e` on a fresh machine: Playwright's Electron support uses the installed Electron binary; no
browser download is needed.
`npm run test:site` needs `pip install playwright` and a Chromium (`python -m playwright install chromium`;
the cache at `%LOCALAPPDATA%\ms-playwright` may already have one).

Environment variables used by tests and runtime:

| Variable | Purpose |
|---|---|
| `OBSIDIAN_USER_DATA` | Overrides Electron `userData` (all E2E tests use a temp dir). Without it: `%APPDATA%\Obsidian Music`. |
| `OBSIDIAN_SKIP_LIVE_E2E=1` | Skips live-network E2E specs (used by CI). Also disables E2E retries. |
| `OBSIDIAN_MONOCHROME_TOKEN` | Optional Monochrome session token for the conditional live lossless test. |
| `PAXSENIX_API_KEY` | Optional key for the PaxSenix Spotify/Musixmatch lyric providers. |
| `YTDLP_URL` | URL override for `npm run fetch:ytdlp`. |
| `OBSIDIAN_FFMPEG_PATH` | Use an absolute path to another FFmpeg executable, such as a system build when testing on Linux. |

---

## 4. Repository map

```
Obsidian-Music-Desktop/
  package.json  electron.vite.config.ts  electron-builder.yml  eslint.config.js
  vitest.config.ts  vitest.live.config.ts  playwright.config.ts
  tsconfig.json  tsconfig.node.json  tsconfig.web.json
  design.md  AGENTS.md  README.md  CHANGELOG.md  NOTICE.md  LICENSE
  design.md                           # design system (Obsidian Glass)
  build/icon.ico, icon.png           # app icon
  build/installer.nsh                # NSIS customUnInstall prompts (remove app data / downloads)
  resources/icon.png, tray.png, thumbar-*.png   # runtime shell icons
  scripts/build-icon.mjs, build-ui-icons.mjs, fetch-ytdlp.mjs, capture-screenshots.mjs, verify-installer.mjs
  tools/yt-dlp.exe                    # git-ignored, downloaded by fetch:ytdlp; bundled via electron-builder extraResources
  tasks/                               # planning docs (plan.md, plan-final-wave.md, todo.md)
  docs/                                # REVERSE_ENGINEERING.md, FEATURE_MAP_FULL.md, FEATURE_PARITY.md,
                                       # ARCHITECTURE.md, SOURCES.md, VERIFICATION.md, RELEASE_NOTES_v*.md
  website/                             # GitHub Pages site (index.html, styles.css, script.js, assets/)
  tests/
    fixtures/audio/*.mp3|flac|opus|m4a|ogg   # 5 fixtures (mp3/flac/m4a have embedded cover)
    fixtures/downloads/{source.webm, cover.jpg, atmos.m4a}   # E-AC-3 5.1 fixture
    unit/*.test.ts                     # 33 Vitest files, 395 tests
    live/*.test.ts                     # 4 Vitest files, 23 live tests
    e2e/*.spec.ts                      # 15 Playwright specs, 30 tests
    site/test_site.py, run_site_test.py   # Python Playwright website test
  src/
    shared/                            # types + constants shared by main & renderer
      types.ts      # AppInfo, Track, SourceConfig, Playlist, PlaylistTrack, DownloadRecord, HistoryRecord, LocalTrack, LyricsLine…
      settings.ts   # SettingsMap interface (91+ keys, Android SharedPreferences names)
      ipc.ts        # IPC channel names + EVENTS (event:toast, event:downloadProgress, event:scanProgress,
                     # event:settingsChanged, event:trackChanged, event:trayCommand, event:youtubeAccountChanged,
                     # event:updateStatus, event:openRequest)
      youtube.ts    # YTSearchResults, YTHomeFeed, YTArtistResult, YTAlbumResult, YTPlaylistResult, YTSuggestions, DiscoverResult
      sources.ts    # AddonManifest, AddonSetting, AddonProtocol, MonochromeSessionStatus, IdentifiedAddon, SourcesSnapshot, SourceHealthResult
      lyrics.ts     # LYRICS_SOURCES (16), OFFERED_LYRICS_SOURCES, DEFAULT_LYRICS_ORDER, LyricsFetchResponse…
      lyricsModels.ts # wordsFromRuns, withInstrumentalGaps, withBackgroundVocals, activeLineIndex, revealedChars…
      dsp.ts        # PEQ (16 bands), DEVICE_PROFILES, DBFB_MODES, PULTEC_FREQUENCIES, LOUDNESS, SBC, SBC_CONDITIONING_CURVE_DB
      automix.ts    # AUTOMIX constants, synthesizeTrackAnalysis, gain curves, planAutomixTransition
      bestPart.ts   # BEST_PART constants, parseHeatmap, peakMs, chorusMs, snapToLyricLine, fallbackMs, pickBestPart
      queue.ts       # QueueSourceType, isBoundedSourceType, canContinueWithRadio, shuffleOrder, sessionSeed, buildShuffledQueue
      playlists.ts  # PLAYLIST_SORT_OPTIONS, sortPlaylistTracks, favorite-artist tag helpers
      account.ts     # YouTubeAccountPublic, YouTubeSyncResult
      updater.ts     # UpdateStatus, ReleaseInfo
      openRequests.ts # OpenRequest
      data.ts        # StorageInfo, ClearCacheResult, RemoveAllDataResult
      downloads.ts   # DownloadRequest, DownloadResult, DownloadProgressEvent, import result types
      translationLanguages.ts # 133 languages generated from Android TranslationLanguages.kt
    preload/
      index.ts        # contextBridge → window.obsidian.{invoke,on,getPathForFile,platform}; allow-lists IPC + EVENTS
      challenge.ts    # Monochrome challenge bridge → ipcRenderer.send('monochrome-challenge:event')
      spotifyCanvas.ts# Spotify token harvest bridge → ipcRenderer.send('spotify-token:payload')
    main/
      index.ts        # app lifecycle: setName, AUMID, setPath(userData), installObsidianFetch/installObsidianDns,
                      # registerArtworkScheme, single instance lock, whenReady → openDatabase, SettingsStore, seedFirstRunData,
                      # streamProxy.start, artwork handler, monochrome session, spotify canvas, registerIpc, createMainWindow,
                      # scheduleStartupWarmup, createTray, registerMediaKeys, initAutoUpdater, setupJumpList, permission handlers,
                      # crash/child-process logging, before-quit cleanup
      paths.ts       # getUserDataDir, getDbPath, getDownloadsDir, getDefaultDownloadsDir, ensureDir
      logging/logger.ts  # log.{debug,info,warn,error} to console + <userData>/logs/obsidian.log (guard: no path → console only)
      settings/defaults.ts  # DEFAULT_SETTINGS (all keys), normalizeSettings
      settings/SettingsStore.ts  # JSON store settings.json: getAll/get/set/setMany/reset + 'changed' events
      db/connection.ts  # node:sqlite DatabaseSync openDatabase/getDb/closeDatabase, WAL, foreign keys, user_version migration
      db/schema.ts      # SCHEMA_SQL (13 tables), SCHEMA_VERSION = 1
      db/repositories/playlists.ts  # playlists, playlist_tracks, liked songs, download folders, sync helpers
      db/repositories/localTracks.ts # local_tracks, local_folders
      db/repositories/misc.ts      # downloads, history, search_history, caches (lyrics_cache, stream_cache), home shelves, dbStats
      sources/types.ts  # MusicSource { configId, kind, displayName, health(), search(), stream() }, SourceCandidate, StreamRequest, SourceStream
      sources/QualityTier.ts # AudioQualityTier { STANDARD 1, HIGH 2, LOSSLESS 3, HI_RES_LOSSLESS 4 }, qualityTierOf, isBetterQuality, parseStreamFormatFromMime
      sources/TrackNormalizer.ts # normalizeTitle, normalizeArtist, createTrackKey, parseSubtitleArtistAndViews, formatViews (port of TrackNormalizer.kt)
      sources/TrackMatcher.ts    # queries, ranked, scoreCandidate, isPreviewUrl, cleanTitle, extractAlteredVersions, primaryArtist… (port)
      sources/SourceRegistry.ts  # SOURCE_RANK (addon 0, monochrome 1, jiosaavn 2, youtube 3), parse/serialize addons, activeForPlayback/Downloads, identifySource, CRUD
      sources/SourceResolver.ts  # requestForSettings, resolveBestStream, resolveFromSources (ranked racing, 1.5 s grace, 10 s budget),
                     # validateCandidateStream, matchAndStream, formatQualityLabel
      sources/youtube/YouTubeMusicClient.ts   # getInnertube (with cookie account), searchYouTubeMusic, getSuggestions, getHomeFeed,
                     # getExplore, getArtist, getAlbum, getPlaylist (with continuation), getLyricsFromYouTubeMusic, getYouTubeVideoTrack,
                     # getUpNextTracks, pickTopResult, normalizeItem, normalizeHomeSections
      sources/youtube/YouTubeStreamResolver.ts # yt-dlp primary + youtubei.js fallback, range probes with retries, cache (4 h, 48 entries)
      sources/youtube/YouTubeHeatmap.ts       # youtubei.js heat_map → Heatmap
      sources/youtube/YouTubeDiscover.ts      # getDiscoverTracks (up-next of current/last history track → home → search)
      sources/youtube/YouTubeSource.ts        # YouTube as MusicSource
      sources/monochrome/MonochromeConstants.ts  # API bases, session endpoint, challenge URL, User-Agent 'ObsidianMusic/3.5.4 (Android)', challenge HTML
      sources/monochrome/MonochromeQuality.ts    # 5 tiers + fallback chains
      sources/monochrome/MonochromeSource.ts     # search/stream/probe/format inference
      sources/monochrome/MonochromeSessionManager.js # hidden/visible BrowserWindow challenge at http://tauri.localhost; POST /session
      sources/jiosaavn/JioSaavnService.ts   # search, details, decryptSaavnUrl (pure JS DES), selectBestSaavnStream, cooldown
      sources/jiosaavn/des.ts               # pure-JS DES-ECB (encrypt/decrypt + PKCS#5)
      sources/jiosaavn/JioSaavnSource.ts    # MusicSource wrapper
      sources/addon/AddonModels.ts          # manifest/track/stream parsing, capability inference, stream URL resolution
      sources/addon/SourceFormats.ts        # identifyAddonSource (manifest.json, /, /info, /health, subsonic ping, Jellyfin info, /search probe)
      sources/addon/AddonClient.ts          # manifest, settingsFor, matchTier, search, stream (REST/OpenSubsonic/Jellyfin)
      sources/addon/AddonSource.ts          # MusicSource wrapper, format inference
      sources/audio/FlacInfo.ts             # parseFlacStreamInfo (STREAMINFO)
      playback/StreamResolver.ts            # resolveStream: local → completed download from disk → online (proxy registration, transcode for Atmos/HLS/DASH)
      lyrics/http.ts, parsers.ts, providers.ts, repository.ts, translation.ts, models.ts
      downloads/TagWriter.ts                # ffmpeg tagging (mp3/flac/m4a/ogg/opus), probeWithFfmpeg (ffprobe → ffmpeg -i fallback)
      downloads/DownloadManager.ts          # DownloadManager class: downloadTrack, downloadPlaylist, cancel, cancelAll, metered check, staging, tagging, DB update
      imports/YouTubeImporter.ts            # parseYouTubeInput, importYouTubeLink
      imports/SpotifyScraper.ts             # parseSpotifyTarget, resolveSpotifyTarget, scrapeSpotify (embed __NEXT_DATA__, token, GraphQL fetchPlaylist)
      imports/SpotifyImporter.ts            # importSpotifyLink, matchSpotifyTrackToYouTube
      imports/YouTubeLibrarySync.ts         # collectMusicNodes, browseAllMusicPages, getUserLikedSongs, getUserPlaylists, syncYouTubeLibrary
      imports/BackupManager.ts              # exportBackupJson / importBackupJson (Android v1 JSON)
      library/LocalScanner.ts               # AUDIO_EXTENSIONS, localTrackId, scanFile (music-metadata), scanAllFolders, waitForActiveScan, isScanActive
      protocols/artworkProtocol.ts          # obsidian://artwork?path=… (only userData/artwork & userData/covers)
      stream/StreamProxy.ts                 # localhost HTTP proxy: registerRemote/registerFile/registerTranscode, Range support, CORS, /health, /challenge
      network/ObsidianDns.ts                # IPv4-first, caches, DoH fallback, sinkhole detection; patches dns.lookup/dns.promises.lookup
      network/NetworkCost.ts                # Windows WinRT network cost via PowerShell (metered detection)
      home/HomeCache.ts                     # cacheHomeFeed / loadCachedHomeFeed
      bootstrap/firstRunBootstrap.ts        # seedFirstRunData, renewMonochromeIfNeeded, scheduleStartupWarmup, cancelStartupWarmup
      data/DataManagement.ts                # getStorageInfo, clearAppCache, removeAllAppData, dirSize
      data/dataLifecycle.ts                 # setDataRemovalInProgress / isDataRemovalInProgress
      discovery/BestPartService.ts          # getBestPartForTrack (heatmap → lyrics chorus → fallback), cache
      shows/ArtistShowsRepository.ts        # Songkick search + JSON-LD MusicEvent → ArtistShow list, cache 64
      spotify/SpotifyCanvasService.ts       # connectSpotify, getCanvasUrl, token harvest, client token, pathfinder search/canvas, canvaz protobuf
      account/YouTubeAccountManager.ts      # cookie helpers (hasApiSid, extractSapisid, generateSapisidHash, buildCookieHeader,
                     # parseAccountMenuJson), account file youtube-session.json, save/markExpired/signOut
      updater/autoUpdater.ts                # electron-updater wiring, getUpdateStatus, checkForUpdates, installUpdate
      windows/mainWindow.ts                 # frameless BrowserWindow, persisted bounds, thumbar buttons, close-to-tray, resourcePath
      windows/tray.ts                       # tray icon/menu/tooltip, now-playing
      windows/mediaKeys.ts                  # globalShortcut MediaPlayPause/NextTrack/PreviousTrack/Stop
      windows/youtubeLogin.ts               # openYouTubeLoginWindow, fetchAccountMenu, signOutYouTube, YTCFG_PROBE, parseYtcfgProbe
      windows/deepLinks.ts                  # parseOpenRequests, handleOpenRequestArgv, consumePendingOpenRequests, registerProtocolClient, setupJumpList
      ipc/register.ts                        # all ipcMain.handle channels (settings, library, playlists, history, search history,
                     # youtube account/sync, yt catalogue, shows, spotify canvas, lyrics, downloads, imports, app info/update/storage…)
      ipc/validate.ts                       # requireString, optionalString, requireFiniteNumber, requireStringArray, requireObject
    renderer/src/
      main.tsx, App.tsx, index.css
      api/obsidian.ts        # typed window.obsidian wrapper (api.*)
      audio/PlayerEngine.ts  # two <audio> elements (obsidian-audio, obsidian-audio-standby), fadeToStandby(opts {equalPower,incomingRate,cueMs})
      audio/DspChain.ts      # Web Audio graph (see below)
      audio/dspPresets.ts    # presets/constants + dspConfigFromSettings
      audio/dspSetup.ts      # installDsp(): initDspGraph + subscribe to settings → applyDspSettings
      stores/appStore.ts, playerStore.ts, libraryStore.ts, lyricsStore.ts, downloadStore.ts, debugHandle.ts
      mediaBridge.ts         # tray/title/media session bridge; installs Media Session API handlers
      openRequests.ts        # obsidian:// and file open request handling
      lib/actions.ts, format.ts, track.ts, cn.ts, storyCard.ts
      components/ui.tsx       # TooltipProvider, Tooltip, IconButton, Pill, Toggle, Modal, DropdownMenu, ContextMenu,
                                # EmptyState, Spinner, SectionTitle, PlayPauseBars, Kbd
      components/TitleBar.tsx, Sidebar.tsx (collapsible), NowPlayingBar.tsx, FullPlayer.tsx, LyricsPanel.tsx,
      components/QueuePanel.tsx, TrackRow.tsx, BrowseCard.tsx, Artwork.tsx, AddToPlaylistDialog.tsx,
      components/LibraryImportBar.tsx, ActiveDownloads.tsx, UpdateBanner.tsx, AccountDialog.tsx, StorageManager.tsx, Toasts.tsx
      pages/HomePage.tsx, SearchPage.tsx, DiscoverPage.tsx, LibraryPage.tsx, PlaylistPage.tsx, LikedSongsPage.tsx,
      pages/HistoryPage.tsx, ProfilePage.tsx, SourcesPage.tsx, EqualizerPage.tsx, ArtistPage.tsx, AlbumPage.tsx, RemotePlaylistPage.tsx
```

---

## 5. Data locations and storage

| Data | Location |
|---|---|
| userData | `%APPDATA%\Obsidian Music\` (Electron `app.getPath('userData')`, name set with `app.setName('Obsidian Music')`) |
| SQLite DB | `<userData>\obsidian.db` (+ `-wal`, `-shm`) |
| Settings | `<userData>\settings.json` (JSON; Android SharedPreferences key names) |
| YouTube session | `<userData>\youtube-session.json` (cookie, name, email, avatarUrl, authUser, pageId, visitorData, needsRelogin) |
| Logs | `<userData>\logs\obsidian.log` |
| Artwork cache | `<userData>\artwork\` (extracted local cover art) |
| Playlist covers | `<userData>\covers\cover-<playlistId>.<ext>` |
| Temp / manifests | `<userData>\tmp\` |
| Chromium data | `<userData>\Cache`, `Code Cache`, `GPUCache`, `Local Storage`, `Partitions` … |
| Login sessions (cookies) | Electron partitions `persist:youtube-login`, `persist:spotify-canvas` |
| Queue checkpoint | renderer localStorage key `obsidian.playerCheckpoint.v2` (in the Chromium profile) |
| Downloads | `%USERPROFILE%\Music\Obsidian\` by default (setting `download_directory`, else `app.getPath('music') + '\Obsidian'`), per-playlist subfolders |
| Updater cache | `%LOCALAPPDATA%\obsidian-music-updater` (electron-updater `updaterCacheDirName`) |

`OBSIDIAN_USER_DATA` env var overrides userData (tests use it).
`MUSIC` folder auto-detection: on first bootstrap, if the system Music folder contains audio (excluding the downloads folder) it is added as a local folder.

### SQLite schema (`src/main/db/schema.ts`, `PRAGMA user_version = 1`)

`playlists`, `playlist_tracks`, `tracks`, `playlist_track_cross_ref`, `downloads`, `history`, `search_history`,
`home_shelves`, `home_tracks`, `local_tracks`, `local_folders`, `lyrics_cache`, `stream_cache`.
Tables mirror the Android Room v15 entity columns (camelCase names) plus desktop-specific tables.

### Settings (highlights from `src/shared/settings.ts`)

`appearance_theme_mode` (dark|light|system), `reduced_effects`, `classic_mini_player_dock`, `sidebar_collapsed`,
`show_canvas`, `show_canvas_in_lyrics`, `prioritize_spotify_canvas`, `spotify_canvas_auto_hide`,
`live_background_enabled`, `immersive_mode_enabled`, `audio_quality_wifi` (LOSSLESS default), `audio_quality_cellular`,
`dolby_atmos` (true), `bit_perfect_mode` (true!), `output_pcm_mode` (PCM_16), `skip_silence_enabled`,
`playback_shuffle_enabled`, `playback_speed`, `crossfade_enabled` (true), `crossfade_duration` (5), `automix_enabled` (false),
`automix_analysis_enabled` (true), `automix_transition_time` (8), `spatial_audio_enabled`, `audio_8d_enabled`,
`audio_8d_speed_hz` (0.125), `audio_8d_depth` (0.88), `audio_reverb_enabled`, `audio_reverb_preset` (ROOM),
`audio_reverb_room` (0.56), `audio_reverb_damping` (0.48), `audio_reverb_mix` (0.25), `synced_lyrics`, `lyrics_blur`,
`prioritize_syllable_sync`, `lyrics_sources`, `lyrics_source_order`, `translation_language`, `lyrics_style` (Dynamic),
`download_quality` (LOSSLESS), `download_wifi_only` (true), `download_directory`, `jiosaavn_enabled` (**true** since
bootstrap wave), `addon_sources_json`, `monochrome_focus_quality` (HI_RES_LOSSLESS), `monochrome_session_token`,
`monochrome_session_expires_sec`, `spotify_spdc_token`, all EQ/DSP keys (`master_enabled`, `band_gains` (15),
`selected_preset`, `saved_custom_presets`, `peq_enabled`, `peq_bands` (16), `device_type` (General), `device_quality_tier` (0.6),
`pre_gain`, `post_gain`, `analog_bass_*`, `dbfb_mode`, `hi_res_enabled`, `surround_mode`, `tube_warmth_*`, `hdr_dynamics_enabled`,
`hdr_mode`, `loudness_*`, `crossfeed_*`, `harmonic_exciter_*`, `sbc_mode_enabled`, `mobile_bass_*`…),
`close_to_tray` (true), `show_os_notifications` (true), `launch_at_login` (false), `onboarding_complete`,
`bootstrap_version` (2), `last_youtube_sync_at`, `local_folders`, `window_bounds`, `last_playlist_sort`.

Unknown keys passed to `settings:set` are rejected (`Unknown setting: …`).

---

## 6. Architecture in one minute

- **Main process** owns all data (SQLite, settings, files), networking (YouTube, Monochrome, JioSaavn, Addon, lyrics, Songkick, Spotify Canvas, GitHub updater), downloads/tagging, stream proxy, account sessions, tray/media keys/deep links.
- **Renderer** owns UI + audio playback (two `<audio>` elements + Web Audio graph) and talks to main through `window.obsidian.invoke(channel, payload)`; main pushes events via `window.obsidian.on(event, cb)` (allow-listed in `src/preload/index.ts`).
- **StreamProxy** (`src/main/stream/StreamProxy.ts`) is a localhost HTTP server with random port and 24-byte random tokens. URLs:
  - `/audio/<token>` — serves a registered remote URL (forwarding Range, injecting source headers like `User-Agent`/`Origin`/`Referer`, adding CORS `*`), a local file, or an ffmpeg-transcoded stream (WAV; used for Dolby Atmos E-AC-3/AC-3/AC-4 and HLS/DASH manifests).
  - `/health` → `{"ok":true}`; `/challenge` → Monochrome challenge wrapper HTML.
- **Audio graph** (`DspChain.ts`): `MediaElementAudioSourceNode` (both `<audio>` elements) → preamp → 15 peaking bands (25 Hz–16 kHz, Q 1.4) → bass low-shelf → bassCut peaking → DBFB low-shelf → 16 PEQ bands → StereoPanner (8D LFO) → L/R splitter + right-channel delay (spatial) → surround M/S matrix → crossfeed matrix → loudness low/high shelves → Hi-Res high shelf → 15 SBC conditioning bands → dry / convolver+wet → mixBus → (SBC band-split compressor or direct) → tube warmth waveshaper → exciter waveshaper → HDR compressor → limiter → master → analyser → destination.
  - `dspConfigFromSettings(settings)` in `dspPresets.ts` maps settings → `DspConfig`; `applyDspSettings(settings)` updates the graph.
  - Bit-perfect mode neutralizes all DSP (bands 0 dB, no panning/reverb/exciter/SBC, pre/post gain 0).
- **Queue & playback** (`playerStore.ts`): queue + originalQueue + index + sourceType + cycle + sessionNonce; deterministic shuffle cycles (`shuffleOrder`, `sessionSeed`), repeat off/all/one; `next()` appends radio tracks via `yt:upNext` when the queue ends for continuous sessions (`canContinueWithRadio`: SEARCH, HOME_FEED, SINGLE_TRACK, DISCOVER, PLAYLIST, REMOTE_PLAYLIST). Crossfade uses a prepared next stream (`preparedNext`), `crossfadePlanFor` picks plain linear crossfade or AutoMix equal-power plan, then `engine.fadeToStandby(...)`. History is recorded after 20 s of playback. Checkpoint persisted to localStorage.
- **Sources** (`SourceRegistry` rank order): addon (0) → monochrome (1) → jiosaavn (2) → youtube (3, always on). `resolveBestStream(settings, track, { forDownload, request })`: for lossless/Dolby requests it races non-YouTube sources (`resolveFromSources`, 1.5 s higher-rank grace, 10 s per-source budget), validates candidates (no preview URLs, duration > 45 s, quality gates, manifests allowed for playback only), then falls back to YouTube.
- **YouTube catalog**: `youtubei.js` `Innertube.music.*` with WEB_REMIX client context (`location: 'US'`, `lang: 'en'`), cookie-authenticated when signed in.
- **YouTube streams**: `YouTubeStreamResolver.resolveYouTubeStream(videoId)` → `yt-dlp.exe --no-warnings --no-playlist --skip-download -f bestaudio/best -J <watch URL>` → range probe (`bytes=0-63` + mid-file, retries [0,400,800,1200,1800,2500] ms for head and [0,600,1000,1500,2000] ms for mid) → cache 4 h / 48 entries. Fallback youtubei.js clients `IOS, ANDROID_VR, ANDROID, WEB, MWEB, YTMUSIC` only accepted if the full-range probe passes.
- **Monochrome**: catalog `https://apiv2.monochrome.st/catalog/search/tracks?q=&limit=`, listen `https://apiv2.monochrome.st/listen/<id>?q=lossless|high|low&s=<session>[&n=1]`, default `https://apiv2.monochrome.st/default/track/<id>?s=<session>`, session `POST https://apiv2.monochrome.st/session {"token":…}` → `{session, expires}`, challenge iframe `https://monochrome.st/challenge` (posts `{type:'monochrome-challenge', state, token}` only to `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost` parents → the app serves the wrapper at `http://tauri.localhost` through `session.fromPartition('monochrome-challenge').protocol.handle('http')`).
- **JioSaavn**: `https://www.jiosaavn.com/api.php?__call=search.getResults…` / `song.getDetails…`, DES key `38346591`, `_320` rendition rewrite when `320kbps == "true"`.
- **Addon**: manifest probing (`/manifest.json`, `/`, `/info`, `/health`, `/rest/ping.view?f=json`, `/System/Info/Public`, `/search?q=test`), protocols REST / OPENSUBSONIC / JELLYFIN, search + stream endpoint mappings.
- **Lyrics** (`src/main/lyrics/`): 16 providers in order LRC_RED, BINI_LYRICS, BETTER_LYRICS, BETTER_LYRICS_PORTATO, PAXSENIX, PAXSENIX_SPOTIFY, PAXSENIX_MUSIXMATCH, LYRICS_PLUS, UNISON, YOUTUBE_TRANSCRIPT, YOUTUBE_MUSIC, MEGALOBIZ (hidden), KUGOU, LRCLIB, MUSIXMATCH, GENIUS. Parsers: LRC, enhanced LRC, TTML, karaoke (KRC/YRC), provider JSON envelopes. Repository starts providers concurrently, returns first word-synced result (or first line-synced when `prioritize_syllable_sync` is off), caches in memory + `lyrics_cache`, translates via `translate.googleapis.com/translate_a/single` (batches ≤ 3200 chars, markers, 2 parallel). Local `.lrc` sidecars return as `LOCAL`.
- **Downloads** (`DownloadManager`): `downloadTrack` → metered check when `download_wifi_only` → resolve stream for download quality → stream to `<downloads>/.staging` → fetch artwork → ffmpeg tags/cover (`TagWriter.embedTags`, `-c copy`, explicit muxer, attached_pic) → publish to `<downloads>/<folder>/<Title - Artist>.<ext>` → update `downloads` + download-folder playlist. 3 concurrent. `downloadPlaylist` runs 3 workers. Completed downloads are served from disk before any source lookup (`StreamResolver.getCompletedDownloadFile`).
- **Imports**: YouTube links (`YouTubeImporter`), Spotify links (`SpotifyScraper`+`SpotifyImporter`: embed `__NEXT_DATA__` → anonymous token → GraphQL `fetchPlaylist` → match each track via YouTube search + `TrackMatcher`), local folders, JSON backup (`BackupManager`, Android v1 format), drag & drop.
- **Self-reliance** (`firstRunBootstrap.ts`): `seedFirstRunData` (sync, before window): dirs, Liked Songs, Downloads folder, Music folder auto-detect (when `bootstrap_version < 2` and no local folders), `bootstrap_version = 2`. `scheduleStartupWarmup` (after window): incremental local scan, YouTube Music home cache prefetch (1.5 s), Monochrome renewal (3 s), YouTube library auto-sync if signed in and `last_youtube_sync_at` older than 24 h (5 s), periodic Monochrome renewal every 10 min (unref'd). `cancelStartupWarmup()` awaits/cancels everything before data removal.
- **Data removal**: `removeAllAppData(settings, { includeDownloads })` in `DataManagement.ts`: set `dataRemovalInProgress` flag (blocks HomeCache, LocalScanner, YouTubeLibrarySync writes), `cancelStartupWarmup()`, `waitForActiveScan()`, delete all DB rows + VACUUM, clear Electron storage/caches in default + login partitions, remove settings.json/youtube-session.json/artwork/covers/tmp/logs (+ downloads if requested). `register.ts` also calls `downloadManager.cancelAll()` and relaunches the app after 300 ms unless `relaunch: false`.
- **Security**: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, CSP in `src/renderer/index.html`, `will-navigate` + `setWindowOpenHandler` guards (https only → shell.openExternal), permission handler allows only `media`, `fullscreen`, `clipboard-sanitized-write`, artwork protocol restricted to `<userData>/artwork` and `<userData>/covers`, IPC payload validators (`src/main/ipc/validate.ts`), `app:openExternal` https only.
- **Windows shell**: frameless window + custom title bar (`TitleBar.tsx`), tray (`windows/tray.ts`), global media keys (`windows/mediaKeys.ts`), taskbar thumbnail buttons (`setThumbarButtons`), notifications on track change (Electron `Notification`), close-to-tray (`close_to_tray`), launch at login (`setLoginItemSettings`), Jump List tasks, `obsidian://` protocol + audio file associations, Media Session API in `mediaBridge.ts`.

---

## 7. Tests — what exists and how it works

| Suite | Command | Count | Notes |
|---|---|---:|---|
| Unit/integration | `npm run test` | 33 files, 395 tests | Offline; uses real temp SQLite DBs, local HTTP mock servers, ffmpeg fixtures; `vi.mock('electron')` for main modules |
| Live network | `npm run test:live` | 4 files, 23 tests | `tests/live/sources.live.test.ts` (11), `lyrics.live.test.ts` (6), `imports.live.test.ts` (4), `shows.live.test.ts` (2). 1 conditional Monochrome test skips without `OBSIDIAN_MONOCHROME_TOKEN` |
| E2E | `npm run test:e2e` | 25 spec files, 30 tests | Playwright `_electron.launch` against `out/main/index.js` (production build) |
| Website | `npm run test:site` | 34 checks | Python Playwright (`tests/site/test_site.py`), desktop 1440×1000 + mobile 390×844 |
| Installer | `npm run verify:installer` | — | Silent install to temp dir → verify files → launch → silent uninstall |

E2E specs: `smoke`, `localPlayback`, `account`, `animations`, `atmos`, `automix`, `dataManagement`, `discover`, `dspExtras`, `equalizer`, `firstRun`, `hls`, `home`, `keyboardDeepLinks`, `library`, `libraryExtras`, `lyrics` (2), `packaged`, `queue` (3), `radio`, `reel`, `shellIntegration`, `sidebar`, `sources`, `youtube` (2).

- E2E pattern: `_electron.launch({ args: ['.'], cwd: projectRoot, env: { ...process.env, OBSIDIAN_USER_DATA: tempDir, NODE_ENV: 'production' } })`, then `firstWindow()`; use IPC via `window.evaluate(() => window.obsidian.invoke(...))`.
- Debug hooks exposed in the renderer: `window.__obsidianStores` (`app`, `library`, `player`, `lyrics`, `downloads`), `window.__obsidianAudio` (`getEngine`, `getDspGraph`, `getDspRms`, `getCurrentDspConfig`), `window.__obsidianDebug` (`buildStoryCardDataUrl`).
- Live-network E2E specs call `test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', …)` (youtube, home, discover, reel, radio, keyboardDeepLinks, account, firstRun, packaged). CI sets `OBSIDIAN_SKIP_LIVE_E2E=1` because YouTube blocks GitHub runner IPs.
- `playwright.config.ts`: `workers: 1`, `timeout: 90_000`, `retries: 1` when not skipping live.
- Fixtures: `tests/fixtures/audio` = Tone One.mp3, Tone Two.flac, Tone Three.opus, Tone Four.m4a, Tone Five.ogg (mp3/flac/m4a embed cover art; opus/ogg do not). `tests/fixtures/downloads` = source.webm (Opus), cover.jpg, atmos.m4a (E-AC-3 5.1 448 kbps, 6 s).

---

## 8. Hard-won lessons / gotchas (read before changing things)

1. **File writes and commands in the same tool batch run in parallel.** Many times a command ran before a file written in the same message existed (`No tests found`, `can't open file`). Always write files first, then run commands in a later message.
2. **Heredoc escaping is dangerous with Python/JS.** `\n`, `\r\n`, `\U`, `\\` in `python - <<'PYEOF'` strings get mangled (literal newlines in regexes, `\U` unicode errors, lost backslashes). Prefer writing a `.py`/`.cjs` script with the Write tool, or use `chr(92)`/`String.fromCharCode(92)`.
3. **Electron 45's package has no `postinstall`** — after `npm install` you must run `node node_modules/electron/install.js` to get `node_modules/electron/dist/electron.exe`.
4. **Electron vs Node crypto (DES):** Node 24's OpenSSL has `des-ede3-ecb` but not `des-ecb`; Electron 45's BoringSSL has `des-ecb` but not `des-ede3-ecb`. JioSaavn therefore uses the pure-JS `src/main/sources/jiosaavn/des.ts` (verified against FIPS vector `85e813540f0ab405`).
5. **YouTube stream URLs:** `youtubei.js` `IOS` client URLs only serve the first 1 MB; fresh googlevideo URLs often return 403 for ~1 s; googlevideo rate-limits repeated requests and 504s. The resolver uses the bundled `yt-dlp.exe` (full-range URLs), retries probes, and prefers a head-valid yt-dlp URL over the capped fallback.
6. **YouTube rate limiting makes live tests flaky** (empty search filter results, 504 thumbnails). Search retries once (`searchFilteredWithRetry`), suggestions IPC has a 10 s timeout, live E2E specs ignore 429/5xx "Failed to load resource" console errors, and CI skips live specs.
7. **Google sign-in in Electron** works when the window uses a clean Chrome UA (no `Electron/x`). It cannot be automated in tests. The login window title becomes the Google page title ("YouTube"), so find the window by URL (`webContents.getURL().startsWith('https://accounts.google.com')`), never by title. Use timeouts around `electronApp.evaluate` in live-network tests.
8. **Monochrome challenge** posts messages only to `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost` parents. The app intercepts `http://tauri.localhost` in the challenge session and serves the wrapper there. Cloudflare Turnstile sometimes completes silently and sometimes requires clicking "Verify you are human".
9. **Spotify Canvas** `/api/token` returns HTTP 400 to plain server-side requests; the token must be harvested from the web player inside a hidden BrowserWindow with the user's `sp_dc` cookie (preload `spotifyCanvas.ts` forwards `/api/token` responses; main exchanges them and mints a client token). Needs a real Spotify login.
- **`fetch(new Request(...))` broke when overriding global fetch with npm `undici`.** The native `Request` is from Node's built-in undici copy. We removed the dependency and patch `dns.lookup` / `dns.promises.lookup` instead (Node's built-in fetch calls the patched `dns.lookup`, verified).
- **Startup order:** `app.setPath('userData', OBSIDIAN_USER_DATA)` must run before anything logs (the logger caches the file stream on first write). `installObsidianFetch()` (dns patch) now runs after it.
11. **`app.getVersion()`** is the single source for the app version (package.json). Fallback constants exist in `DataManagement.ts` and `register.ts`; update all three when bumping.
12. **First-run bootstrap and tests:** Bootstrap seeds Liked Songs and the Downloads folder, so tests that count playlists must account for it (e.g. "1 playlists" not "0 playlists"). JioSaavn is on by default; YouTube-specific tests must disable it via `settings:set { key: 'jiosaavn_enabled', value: false }` to force YouTube.
13. **Data removal race:** background warm-up (home cache, YouTube auto-sync, scan) and renderer `yt:home` requests can write after data deletion. Guarded by `dataLifecycle.ts` (`isDataRemovalInProgress`), `cancelStartupWarmup()`, `waitForActiveScan()`, and `downloadManager.cancelAll()`.
14. **ffprobe is not shipped** with `ffmpeg-static` (only `ffmpeg.exe`), and CI runners have no system ffprobe. `TagWriter.probeWithFfmpeg` tries the sibling/system ffprobe then parses `ffmpeg -i` stderr (`parseFfmpegInputOutput`).
15. **In `electron-builder`:** set `electronDist: node_modules/electron/dist` to avoid re-downloading Electron (GitHub release downloads occasionally fail with `ECONNRESET`). Packaging takes ~4 minutes (portable 7z compression is the slow part). `tools/yt-dlp.exe` is bundled via `extraResources` → `resources/bin/yt-dlp.exe`; `ffmpeg-static` is unpacked via `asarUnpack` (TagWriter replaces `app.asar` with `app.asar.unpacked` when packaged).
16. **NSIS uninstaller:** `build/installer.nsh` defines `!macro customUnInstall` with `MessageBox MB_YESNO … /SD IDNO` prompts for `%APPDATA%\Obsidian Music`, `%LOCALAPPDATA%\obsidian-music-updater` and `%USERPROFILE%\Music\Obsidian`. It skips prompts when `--updated` is passed (auto-update) or when `${Silent}`. The uninstaller deletes files asynchronously — poll for removal. `deleteAppDataOnUninstall: false`.
17. **Packaging needs yt-dlp:** `npm run fetch:ytdlp` (downloads `tools/yt-dlp.exe`; it is git-ignored).
18. **Radix refactor:** `IconButton` now uses Radix Tooltip + `aria-label` (no `title` attribute). E2E must use `getByRole('button', { name })` rather than `getByTitle`. TrackRow play buttons and BrowseCard still have `title` attributes (`Play <title>`, `Open <title>`). Radix Tooltip content can stay in the DOM (closed/open), so scope tooltip assertions (`getByRole('tooltip', { hasText: … })`).
19. **Ambiguous selectors:** scope nav buttons to `window.getByRole('navigation')`, avoid `getByText('Tracks')` (Library has "Local tracks"), prefer `getByRole('heading', { name })`.
20. **Sidebar collapse:** `sidebar_collapsed` setting; `[data-testid="sidebar"]` has `data-collapsed="true|false"`; nav buttons keep `aria-label`s; collapsed nav items are wrapped in Radix Tooltip.
21. **`npm run test:site`:** Python Playwright needs `pip install playwright` and a Chromium (cache may exist from Node Playwright). The test runner starts its own HTTP server on a random port (`tests/site/run_site_test.py`) — no need for `with_server.py`, although that works too.
22. **Git Bash `/tmp` is not the same as Windows Python's `/tmp`** — use project-relative paths or `os.tmpdir()`.
23. **Console encoding:** Python on this machine defaults to cp1252; set `PYTHONIOENCODING=utf-8` when printing non-ASCII (e.g. `Ł`).
24. **`release-assets.githubusercontent.com`** (GitHub release asset download host) is sometimes reset by the network here; `curl -4` works when IPv6 routes fail. Uploads via `gh release create` work.
25. **Git identity:** `Ravani Roshan <153442693+RavaniRoshan@users.noreply.github.com>`, set locally (`git config user.name/email`), remote uses SSH.

---

## 9. Release process

1. Bump `version` in `package.json` (+ the IPC fallback reads the same package version, and `tests/e2e/packaged.spec.ts` expectation).
2. Add a `CHANGELOG.md` entry and `docs/RELEASE_NOTES_v<version>.md`.
3. Update `README.md` latest-release line and `website/index.html` version, asset names, sizes and SHA-256 hashes (hashes are computed after packaging: `sha256sum dist/ObsidianMusic-<ver>-x64.exe dist/ObsidianMusic-<ver>-portable.exe`).
4. Ensure `tools/yt-dlp.exe` exists (`npm run fetch:ytdlp`).
5. `npm run typecheck && npm run lint && npm run test && npm run test:live && npm run test:e2e && npm run test:site`
6. `npm run package` → `dist/ObsidianMusic-<ver>-x64.exe`, `dist/ObsidianMusic-<ver>-portable.exe`, `dist/latest.yml`, `dist/…blockmap`, `dist/win-unpacked/`.
7. `npm run verify:installer` and `npx playwright test tests/e2e/packaged.spec.ts`.
8. Commit + push `main` (a website change triggers the `Deploy website to GitHub Pages` workflow).
9. Tag and release:
   ```bash
   git tag -a v<ver> -m "Obsidian Music for Windows v<ver>"
   git push origin v<ver>
   gh release create v<ver> dist/ObsidianMusic-<ver>-x64.exe dist/ObsidianMusic-<ver>-portable.exe dist/latest.yml dist/ObsidianMusic-<ver>-x64.exe.blockmap \
     --repo RavaniRoshan/obsidian-music-windows --title "Obsidian Music for Windows v<ver>" --notes-file docs/RELEASE_NOTES_v<ver>.md
   ```
10. Verify: `gh release view v<ver> --json assets`, `curl -4 -sL https://ravaniroshan.github.io/obsidian-music-windows/` and `curl -4 -sL https://github.com/…/releases/download/v<ver>/latest.yml`.

The `electron-updater` config reads `latest.yml` from GitHub Releases (`publish: { provider: github, owner: RavaniRoshan, repo: obsidian-music-windows }` in `electron-builder.yml`).

---

## 10. Current feature status

Implemented (see `docs/FEATURE_MAP_FULL.md` for the full H2H table):
- YouTube Music catalogue (search, suggestions, home, artist, album, playlist, lyrics, up-next, heatmap), anonymous or signed in.
- YouTube account sign-in + Liked Songs & playlists sync.
- Sources: Addon (REST/OpenSubsonic/Jellyfin), Native Lossless (Monochrome), JioSaavn, YouTube; quality ladder, TrackMatcher, ranked racing, fallbacks.
- Dolby Atmos transcode playback, HLS/DASH transcode playback.
- Local library, playlists, liked songs, favorite artists, downloads with tags + offline-first playback, imports (YouTube/Spotify/folder/JSON), drag & drop.
- 16 lyrics providers, parsers, word-level animation, 4 styles, translation, sidecar `.lrc`, caching.
- DSP: 15-band EQ + 8 presets + custom presets, 16-band PEQ, pre/post gain, Pultec bass boost/cut/freq, DBFB, device profiles, 8D, reverb (6 presets + sliders), spatial, crossfeed, Surround+, tube warmth, exciter, HDR dynamics, loudness contour, Hi-Res mode, SBC conditioning, skip silence, bit-perfect bypass, output precision setting.
- Queue cycles/shuffle/repeat/radio continuation; crossfade; AutoMix; sleep timer; playback speed.
- Discover page + Discovery reel (best part, lyric preview, story card PNG).
- Spotify Canvas artwork (requires Spotify login), Songkick artist shows.
- Windows shell: tray, media keys, taskbar buttons, notifications, close-to-tray, launch at login, Jump List, deep links, file associations, Media Session API, auto-update.
- Self-reliant first-run bootstrap; data & storage manager; uninstall data-removal prompts.
- Design system in `design.md`; Radix UI + Motion; collapsible sidebar.

Not ported (documented in `docs/FEATURE_MAP_FULL.md` §K): Android-only surfaces (widgets, Android Auto, lock-screen controls, Instagram share intent, APK updater, haptics, storage permissions, battery optimisation prompt, Android speech voice search, deep-link intent filters), Spotify Canvas live lookup (needs a Spotify login), Monochrome Turnstile verification (may need a human click), and the Android canvas-rendered fluid/kinetic lyric effects (reproduced in DOM/CSS).

---

## 11. Known flaky/live behaviors

- `npm run test:live`: YouTube search filters can return empty under rate limiting, googlevideo can 403 fresh URLs, Songkick pages vary. Re-run usually passes.
- `tests/e2e/youtube.spec.ts` and other live specs depend on YouTube being reachable and unthrottled; `curl -4` sometimes helps where IPv6 is flaky.
- Monochrome session verification depends on Cloudflare Turnstile (silent pass is intermittent; interactive click may be rejected in automated environments).
- Google sign-in page (`accounts.google.com`) occasionally fails with `ERR_FAILED` (network) or shows a consent/security check.
- The `shellIntegration.spec.ts` live GitHub release check needs GitHub API access.
- The uninstaller removes files asynchronously (poll).

---

## 12. Documentation index

| File | Content |
|---|---|
| `docs/REVERSE_ENGINEERING.md` | Upstream Android app analysis (architecture, DB, sources, lyrics, DSP, downloads, UI, second-wave integrations) |
| `docs/FEATURE_MAP_FULL.md` | Exhaustive H2H feature table (A–N) with Android evidence, Windows implementation and status |
| `docs/FEATURE_PARITY.md` | Older summary parity table |
| `docs/ARCHITECTURE.md` | Windows app architecture and subsystems |
| `docs/SOURCES.md` | Every endpoint/protocol (YouTube Music, Monochrome, JioSaavn, Addon, 16 lyrics providers, Spotify scraper, Songkick, update check) |
| `docs/VERIFICATION.md` | Test inventory, final results, installer verification, website verification, live acceptance checklist |
| `design.md` | Design system (Obsidian Glass) incl. marketing website design |
| `CHANGELOG.md`, `docs/RELEASE_NOTES_v*.md` | Release history |
| `README.md` | Public readme |
| `tasks/plan.md`, `tasks/plan-final-wave.md`, `tasks/todo.md` | Planning docs from the port |
| `website/` | GitHub Pages marketing/download site |

---

## 13. Possible next improvements

- **Theming:** accent picker (presets + custom hex + "artwork color" palette extraction), AMOLED vs soft dark, density/type scale, lyrics font/size, glass transparency slider, theme JSON import/export.
- **UI/UX:** command palette (Ctrl+K), shortcuts overlay (`?`), resizable sidebar (drag), drag & drop reorder for playlists/queue, multi-select bulk actions, virtualized lists (>50 items), library grid/list views, album/artist grouping, onboarding wizard, i18n, History "most listened" charts.
- **GPU/performance:** Electron already uses the GPU process for compositing/rasterization/blur/video. Add a "Hardware acceleration" toggle + `app.getGPUFeatureStatus()` display, consider `--enable-gpu-rasterization`/`--ignore-gpu-blocklist` diagnostics, AudioWorklet for custom DSP, thumbnail resizing/caching, lazy page chunks. Web Audio DSP is native C++ on the audio thread, not GPU.
- **Audio:** output device picker (`HTMLAudioElement.setSinkId`), gapless playback, ReplayGain/loudness normalization, real BPM analysis for AutoMix, seekable transcoded streams (`ffmpeg -ss`), lyrics offset control, waveform seek bar.
- **Library/data:** tag editor for local files, M3U import/export, folder watcher, smart playlists, duplicate detection, scheduled JSON backups, Last.fm scrobbling.
- **Sources:** YouTube moods & genres Explore page, write actions to YouTube playlists, Spotify Liked Songs import, suggested public addons, manual Monochrome token fallback.
- **Distribution:** code-signing certificate (removes SmartScreen warning), winget manifest, Scoop bucket, update channels, per-page error boundaries, GPU/network "doctor" diagnostics.
