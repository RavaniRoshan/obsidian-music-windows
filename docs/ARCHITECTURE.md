# Windows architecture

The Windows app is an Electron 45 application with three layers:

```
┌──────────────────────────── Electron main process (Node 24.24) ───────────────────────────┐
│ src/main/index.ts            app lifecycle, single instance, protocol registration        │
│ src/main/db/**                SQLite (node:sqlite) + repositories                          │
│ src/main/settings/**          SettingsStore (settings.json, Android key names)            │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ src/main/stream/StreamProxy.ts  localhost HTTP range proxy (injects source headers, CORS) │
│ src/main/sources/**             SourceRegistry, SourceResolver, TrackMatcher, QualityTier  │
│   youtube/  YouTubeMusicClient (youtubei.js) · YouTubeStreamResolver (yt-dlp + yti.js)     │
│   monochrome/ MonochromeSource · MonochromeSessionManager · MonochromeQuality · FlacInfo   │
│   jiosaavn/ JioSaavnService · JioSaavnSource                                               │
│   addon/    AddonModels · SourceFormats · AddonClient · AddonSource                        │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ src/main/lyrics/**            parsers, 16 providers, translation, repository + cache      │
│ src/main/downloads/**         DownloadManager, TagWriter (ffmpeg)                          │
│ src/main/imports/**           YouTubeImporter, SpotifyScraper/Importer, BackupManager      │
│ src/main/library/LocalScanner.ts  music-metadata scan + artwork cache                      │
│ src/main/account/YouTubeAccountManager.ts  YouTube cookie session (youtube-session.json)   │
│ src/main/windows/youtubeLogin.ts  embedded Google/YouTube Music login window                │
│ src/main/imports/YouTubeLibrarySync.ts  Liked Songs + user playlists sync                   │
│ src/main/spotify/SpotifyCanvasService.ts  sp_dc connect, token harvest, canvas lookup       │
│ src/main/shows/ArtistShowsRepository.ts  Songkick upcoming shows (JSON-LD)                  │
│ src/main/discovery/BestPartService.ts + sources/youtube/YouTubeHeatmap.ts  best-part pick   │
│ src/main/updater/autoUpdater.ts  electron-updater (GitHub Releases)                         │
│ src/main/protocols/artworkProtocol.ts  obsidian://artwork?path=… for cached cover art      │
│ src/main/windows/**           mainWindow (frameless, bounds, thumbar), tray, mediaKeys,     │
│                                 deepLinks (obsidian:// + file args + Jump List)               │
└───────────────┬──────────────────────────────────────────────────────────────────────────────┘
                │ contextBridge: window.obsidian.{invoke,on,getPathForFile,platform}
┌───────────────┴───────────────────────────── renderer (React 19 + TS) ─────────────────────┐
│ src/renderer/src/stores/    appStore · playerStore · libraryStore · lyricsStore            │
│                               downloadStore · debugHandle                                    │
│ src/renderer/src/audio/     PlayerEngine (dual <audio>, equal-power crossfade) · DspChain   │
│                               (Web Audio: 15-band EQ, PEQ, bass, surround, crossfeed, reverb, │
│                               tube, exciter, HDR, loudness, 8D LFO) · dspPresets · dspSetup │
│ src/renderer/src/components/ TitleBar · Sidebar · NowPlayingBar · FullPlayer · LyricsPanel  │
│                               DiscoveryReel · QueuePanel · TrackRow · LibraryImportBar ·      │
│                               ActiveDownloads · UpdateBanner · Toasts (Radix UI based)        │
│ src/renderer/src/pages/     Home, Search, Discover, Library, Playlist, LikedSongs, History,  │
│                               Profile, Sources, Equalizer, Artist, Album, RemotePlaylist     │
│ src/renderer/src/lib/       actions · format · track · storyCard (1080×1920 canvas) · cn      │
│ src/renderer/src/           mediaBridge (tray/MediaSession) · openRequests (deep links)      │
│ src/shared/                 types, ipc channels, settings shape, queue, lyrics, youtube,     │
│                               dsp, automix, bestPart, playlists, account, updater, openRequests│
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Key design decisions

1. **Stream proxy (`src/main/stream/StreamProxy.ts`)** — Chromium cannot attach `User-Agent` / `Origin` / `Referer` to `<audio>` requests and Web Audio requires same-origin/CORS to read the media element. The proxy listens on `127.0.0.1:<random port>`, serves registered tokens (remote URL + headers, or a local file), forwards `Range` and returns `206` with `Access-Control-Allow-Origin: *`. Every played/ downloaded stream goes through it.

2. **Audio engine (`src/renderer/src/audio/PlayerEngine.ts`)** — two `<audio>` elements (active + standby). `prepareStandby(url)` preloads the next track, `fadeToStandby(ms)` linearly crossfades volume and flips the active element. Events are forwarded only from the active element.

3. **DSP chain (`src/renderer/src/audio/DspChain.ts`)** — `MediaElementSource` for both elements → preamp → 15 peaking biquads (25 Hz…16 kHz, Q 1.4) → low-shelf bass → `StereoPannerNode` (8D LFO) → L/R splitter with right-channel delay (spatial) → dry/wet convolver reverb (generated impulse response) → waveshaper exciter → limiter → master → analyser → destination. `applyDspSettings(settings)` is called on every settings change (`dspSetup.ts`). Bit-perfect mode neutralizes all nodes (0 dB, no panning, no reverb, no exciter). Skip-silence uses the analyser RMS.

4. **Queue (`src/shared/queue.ts` + `playerStore.ts`)** — deterministic per-cycle shuffle (`shuffleOrder`, `sessionSeed`, `buildShuffledQueue`), rotation so the selected track starts the cycle, bounded vs continuous source types, repeat off/all/one, queue reorder/remove/add/play-next, checkpoint persisted in localStorage.

5. **Database (`src/main/db/`)** — `node:sqlite` `DatabaseSync`, WAL mode, foreign keys on. `schema.ts` creates the 9 Room-mirrored tables plus `local_tracks`, `local_folders`, `lyrics_cache`, `stream_cache`. Repositories are plain functions; IPC handlers call them.

6. **IPC (`src/shared/ipc.ts`, `src/preload/index.ts`)** — the renderer calls `window.obsidian.invoke(channel, payload)`; preload blocks channels not in the allow-list; main→renderer events are allow-listed in `EVENTS`. `ipcMain.handle` wrappers log and rethrow errors.

7. **YouTube stream extraction (`src/main/sources/youtube/`)**:
   - `YouTubeMusicClient` uses `youtubei.js` (`Innertube.music.*`) for search/home/artist/album/playlist/suggestions/lyrics.
   - `YouTubeStreamResolver` runs `yt-dlp.exe --no-warnings --no-playlist --skip-download -f bestaudio/best -J <watch URL>` (bundled in `resources/bin/yt-dlp.exe` in packaged builds, `tools/yt-dlp.exe` in dev), then **range-probes** the URL (`bytes=0-63` and a mid-file range, with retries) because googlevideo's first requests can 403 for ~1 s and some clients only serve the first 1 MB. `youtubei.js` client URLs are only accepted if the full-range probe passes.
   - Resolved URLs are cached 4 hours (max 48) and invalidated when the `expire` param is near.

8. **Source resolution (`src/main/sources/SourceResolver.ts`)**:
   - `resolveBestStream(settings, track, { forDownload, request })`
   - Non-YouTube sources are raced in rank order (Addon → Monochrome → JioSaavn) with a 1.5 s higher-rank grace window and a 10 s per-source budget.
   - `TrackMatcher` (port of the Android matcher) filters candidates (title/artist/duration/version/script/ISRC) and `validateCandidateStream` rejects preview URLs, manifests, too-short streams and low-bitrate lossy substitutes for lossless requests.
   - Fallback is always YouTube.
   - `Mono` session verification runs a hidden BrowserWindow on `http://tauri.localhost` (protocol-intercepted in a dedicated session) that embeds `https://monochrome.st/challenge`; the iframe broadcasts its token; main exchanges it at `POST https://apiv2.monochrome.st/session`.

9. **Downloads (`src/main/downloads/`)** — `DownloadManager.downloadTrack` resolves a stream for the configured download quality, streams to `.staging`, fetches cover art, tags with `TagWriter` (ffmpeg `-c copy` + metadata + attached picture + explicit `-f` muxer), publishes to `<downloadsDir>/<playlist>/<Title - Artist>.<ext>`, and updates `downloads` + the download folder playlist. Up to 3 parallel downloads. `downloadPlaylist` runs 3 workers.

10. **Lyrics (`src/main/lyrics/`)** — `parsers.ts` implements LRC, enhanced LRC, TTML, karaoke (KRC/YRC), provider envelope unwrapping, and query cleaning; `providers.ts` implements all 16 sources; `repository.ts` runs them concurrently in priority order with word-sync preference and caches results in memory + `lyrics_cache`; `translation.ts` batches lines to Google Translate. Local `.lrc` sidecars win for local files.

11. **Imports (`src/main/imports/`)** — `YouTubeImporter` (playlists/albums/tracks via `youtubei.js`), `SpotifyScraper` + `SpotifyImporter` (embed `__NEXT_DATA__`, anonymous token, GraphQL `fetchPlaylist`, then matching each track on YouTube Music via `TrackMatcher`), `BackupManager` (Android-compatible v1 JSON).

12. **Windows integration (`src/main/windows/`)** — frameless window with custom title bar, persisted bounds, taskbar thumbnail buttons, close-to-tray, tray menu with play/pause/next/prev, global media-key shortcuts, `Notification` on track change (when enabled and unfocused), `player:nowPlaying` IPC for tray tooltip/title, GitHub release check.

## Data flow of a play request

1. UI (`TrackRow` / `playTracks`) → `playerStore.setQueue(tracks, index, { sourceType })` → `loadIndex`.
2. `window.obsidian.invoke('stream:resolve', { track })` → `StreamResolver.resolveStream` → `SourceResolver.resolveBestStream` → source / YouTube extraction → `streamProxy.registerRemote(url, headers)` → returns `{ proxyUrl, token, format, sourceKind, sourceName, durationSec }`.
3. Renderer sets `engine.load(proxyUrl)` (preloads via `?`), `engine.play()`.
4. `timeupdate` → `playerStore.positionMs` → UI, lyrics highlight, crossfade trigger, history after 20 s.
5. On track end (or crossfade) → next index → step 2.

## Additional subsystems (final wave)

- **YouTube account** (`main/account/YouTubeAccountManager.ts`, `main/windows/youtubeLogin.ts`): embedded Google login window on `persist:youtube-login`; cookie capture (SAPISID); `account/account_menu` call with `SAPISIDHASH`; account saved to `<userData>/youtube-session.json`; `youtubei.js` sessions created with the cookie; library sync in `main/imports/YouTubeLibrarySync.ts`.
- **Spotify Canvas** (`main/spotify/SpotifyCanvasService.ts`, `preload/spotifyCanvas.ts`): embedded Spotify connect window → `sp_dc` cookie; hidden window harvesting `/api/token`; `clienttoken.spotify.com`; pathfinder searchTracks / REST fallback; pathfinder canvas / canvaz-cache; video shown in `FullPlayer` via `playerStore.canvasUrl`.
- **AutoMix** (`shared/automix.ts`, `PlayerEngine.fadeToStandby`, `playerStore.crossfadePlanFor`): TrackAnalyzer-style analysis, AutomixPlanner policy, equal-power curves, cue, tempo match; toggles in Profile.
- **Discovery reel** (`shared/bestPart.ts`, `main/discovery/BestPartService.ts`, `pages/DiscoverPage.tsx`, `components/DiscoveryReel.tsx`, `lib/storyCard.ts`): heatmap/chorus/fallback best part, lyric previews, best-part playback, story card PNG.
- **HLS/DASH** (`stream/StreamProxy.ts` `serveTranscode`, `playback/StreamResolver.ts`): ffmpeg decodes manifests; `data:` manifests materialized under `<userData>/tmp`.
- **Shell hardening** (`main/windows/deepLinks.ts`, `main/updater/autoUpdater.ts`, `main/ipc/validate.ts`, `main/index.ts`): `obsidian://` protocol, file associations, Jump List, launch at login, auto-update, Media Session API, permission handler, crash logging, IPC payload validation.
- **CI / release** (`.github/workflows/ci.yml`, `.github/workflows/release.yml`).
