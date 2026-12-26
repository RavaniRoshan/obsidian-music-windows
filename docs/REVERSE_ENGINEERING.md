# Reverse-engineering report: Obsidian Music (Android)

This is the analysis of the upstream Android app that the Windows port is based on.
Every claim below comes from the cloned source at
`C:\Users\shiva\Obsidian-Music` (commit `4fb343803a59d0837329b1170f4e1032d7decd79`,
tag `V3.5.4`, 2026-12-23, GPL-3.0).

## 1. Identity and build

| Item | Value | Evidence |
|---|---|---|
| Repository | `https://github.com/Varun7009/Obsidian-Music` | `README.md` |
| Version | `3.5.4`, `versionCode = 18` | `app/build.gradle.kts:32-33`, `update.json` |
| Namespace / applicationId | `com.varun.obsidian` | `app/build.gradle.kts:26,29` |
| SDK | minSdk 24, targetSdk 35, compileSdk 36 | `app/build.gradle.kts:27-31` |
| Language / build | Kotlin 2.0.20, AGP 8.9.1, KSP 2.0.20-1.0.25, JDK 17 | `gradle/libs.versions.toml` |
| UI | Jetpack Compose (BOM 2026.03.01), Material 3, Haze 1.6.0 (glass blur), Cupertino icons | `gradle/libs.versions.toml`, `app/build.gradle.kts` |
| Playback | AndroidX Media3 1.10.1 (ExoPlayer, HLS, DASH, Session) | `gradle/libs.versions.toml:17,47-52` |
| Storage | Room 2.6.1, database `AppDatabase` v15 | `core/data/local/AppDatabase.kt:22` |
| DI | Dagger Hilt 2.51.1 | `gradle/libs.versions.toml:18` |
| Networking | OkHttp 4.12.0, Retrofit 2.9.0, jsoup 1.18.1, org.json | `app/build.gradle.kts:212-221` |
| Extractors | `com.github.maxrave-dev:PipePipeExtractor:c3139c584d`, `BravePipeExtractor:v0.26.3` (NewPipe forks) | `app/build.gradle.kts:209-210` |
| Native | libFLAC via NDK 27.0.12077973 + CMake 3.22.1 (`app/src/main/cpp`) | `app/build.gradle.kts:37,106-111` |
| Size | 510 Kotlin files under `app/src`, 178,626 lines of Kotlin; 131 unit test files under `app/src/test` | `find`/`wc` on the clone |

## 2. Package map (`app/src/main/java/com/varun/obsidian`)

| Package / file | Lines | Purpose |
|---|---:|---|
| `MainActivity.kt` | 996 | Entry activity, Compose NavHost (16 routes), bottom nav, full-player morph overlay |
| `ObsidianApplication.kt` | 261 | App startup: logger, PoToken bridge, Monochrome session manager, WorkManager, image loader |
| `core/playback/ObsidianPlaybackService.kt` | 4,622 | Media3 `MediaSessionService`: ExoPlayer, streaming pipeline, crossfade, DSP hooks, equalizer session |
| `core/music/MusicService.kt` | 3,244 | YouTube Music InnerTube client: search, home, artist, album, playlist, suggestions, lyrics, up-next, recommendations |
| `core/playback/CrossfadeEngine.kt` | 2,603 | Dual-player crossfade + AutoMix execution |
| `core/data/repository/AudioStreamRepository.kt` | 1,842 | Stream resolution ladder, caching, failure cooldowns, local file handling |
| `core/playback/PlaybackController.kt` | 1,721 | UI-facing playback state, service connection, history, sleep timer |
| `core/download/AudioTagWriter.kt` | 1,559 | Pure-Kotlin tag writer for FLAC / MP3 ID3v2.3 / MP4-M4A / OGG-Opus / WebM→Ogg remux |
| `core/download/DownloadManager.kt` | 1,450 | Download queue, metadata enrichment, SAF file publishing, playlist/folder bookkeeping |
| `core/playback/TransitionPlanner.kt` | 1,229 | AutoMix transition planning |
| `core/data/local/UserPreferencesManager.kt` | 1,193 | All SharedPreferences settings (keys mirrored in the Windows `SettingsStore`) |
| `core/sources/YouTubeInnertubeResolver.kt` | 1,601 | Direct InnerTube player calls with rotating clients + PoToken |
| `core/sources/ObsidianPoTokenBridge.kt` | 709 | BotGuard PoToken minting in a WebView (JNN API) |
| `core/sources/SourceResolver.kt` | 657 | Quality tiers, ranked source racing, substitution, upgrades, cooldowns |
| `core/sources/SourceRegistry.kt` | 415 | Source configs, active source lists, addon CRUD |
| `core/sources/TrackMatcher.kt` | 533 | Track identity matching + search query generation |
| `core/sources/QualityUpgrade.kt` | 642 | Background quality upgrade bookkeeping |
| `core/sources/addon/AddonClient.kt` | 894 | Addon HTTP client: manifest, search, stream, cooldowns |
| `core/sources/addon/AddonModels.kt` | 593 | Manifest / track / stream models + JSON parsing |
| `core/sources/addon/AddonSource.kt` | 582 | Addon source implementation |
| `core/sources/monochrome/MonochromeSource.kt` | 569 | Native Lossless (Monochrome) search/stream/probing |
| `core/sources/monochrome/MonochromeSessionManager.kt` | 635 | Turnstile challenge in WebView, session exchange, auto-renewal |
| `core/sources/jiosaavn/JioSaavnService.kt` | 200 | JioSaavn web API + DES decryption |
| `core/data/AppDataBackupManager.kt` | 301 | JSON backup export/import (schema version 1) |
| `core/playback/ChunkedDataSource.kt` | 439 | Bounded-range chunked HTTP data source for CDN streams |
| `core/data/lyrics/**` | 3,097 (23 files) | 16 lyrics providers, LRC/KRC/TTML/ProviderLyrics parsers, translation |
| `features/**` | — | Screens: home, search, library, liked songs, playlist, history, profile/settings, equalizer, sources, about, album, artist, remote playlist, category, discovery, onboarding, splash, widgets |

## 3. Data model (Room database v15)

`core/data/local/AppDatabase.kt` declares 9 entities (version 15, `exportSchema = false`):

| Table | Entity | Key columns |
|---|---|---|
| `playlists` | `PlaylistEntity` | `id` (auto), `name`, `isLikedSongs`, `isDownloadFolder`, `coverArtUrl`, `trackCount`, `spotifyPlaylistId` (also holds `yt:` / `spotify:` / `artist:` source tags), `syncState`, `syncProgress`, `syncTotal`, `lastPlayedTimestamp`, `customCoverUri` |
| `playlist_tracks` | `PlaylistTrackEntity` | `id`, `playlistId` FK CASCADE, `videoId`, `title`, `artist`, `thumbnailUrl`, `timestamp`, `occurrence` (0 = user-added, >0 = source row), `sourcePosition`, `recordingLanguage`; unique `(playlistId, videoId, occurrence)` |
| `tracks` | `TrackEntity` | `id`, `title`, `artist`, `thumbnailUrl`, `spotifyTrackId` unique, `videoId` |
| `playlist_track_cross_ref` | `PlaylistTrackCrossRef` | `playlistId`, `trackId`, `orderIndex` |
| `downloads` | `DownloadEntity` | `videoId` PK, `title`, `artist`, `thumbnailUrl`, `localArtworkPath`, `localFilePath`, `progress`, `status` (`PENDING/DOWNLOADING/COMPLETED/FAILED`), `addedAt` |
| `history` | `HistoryEntity` | `videoId` PK, `title`, `uploader`, `thumbnailUrl`, `timestampMs`, `timestampStr`, `playCount`, `lastSource` |
| `search_history` | `SearchHistoryEntity` | `videoId` PK, `title`, `uploader`, `thumbnailUrl`, `timestampMs` |
| `home_shelves` | `HomeShelfEntity` | `id` PK, `title`, `subtitle`, `displayOrder` |
| `home_tracks` | `HomeTrackEntity` | PK `(videoId, shelfId)`, `title`, `artist`, `thumbnailUrl`, `durationSeconds`, `isOfficial`, `type`, `browseId`, `displayOrder` |

Local tracks are identified by `videoId` prefixes `content:`, `file:`, `/`, `local:` (see `PlaylistDao.kt` queries and `AudioStreamRepository.isLocalMediaId`).

Backup JSON (`core/data/AppDataBackupManager.kt`): `{ "version": 1, "exportedAt", "appName": "Obsidian", "history": [...], "searchHistory": [...], "homeShelves": [...], "homeTracks": [...], "playlists": [{ "name", "isLikedSongs", "spotifyPlaylistId", "coverArtUrl", "customCoverUri", "tracks": [...] }] }`.

## 4. The four source types

`core/sources/SourceKind.kt` ranks them: `ADDON(0)`, `MONOCHROME(1)` ("Native Lossless"), `JIOSAAVN(2)`, `YOUTUBE(3)` ("YouTube Music"). `SourceRegistry.kt` instantiates active sources in that order.

### 4.1 YouTube Music (always enabled)

- **Catalogue** via `https://music.youtube.com/youtubei/v1/{search,browse,next,music/get_search_suggestions}` with client `WEB_REMIX` (client id `67`, version `1.20260707.12.00`) — see `MusicService.kt:109-111, 628, 1227, 1392, 1898, 2046, 2209`.
- **Search filter params** (`core/music/SearchFilter.kt`): All `null`, Songs `EgWKAQIIAWoKEAkQChAFEAMQBA==`, Videos `EgWKAQIQAWoKEAkQChAFEAMQBA==`, Albums `EgWKAQIYAWoKEAkQChAFEAMQBA==`, Artists `EgWKAQIgAWoKEAkQChAFEAMQBA==`, Playlists `EgWKAQIoAWoKEAkQChAFEAMQBA==`.
- **Streams** via `YouTubeInnertubeResolver.kt` (own InnerTube `/player` calls with rotating clients `ANDROID_VR`, `IOS`, `ANDROID_MUSIC`, `ANDROID`, `WEB_REMIX`, `WEB`, `TV`…; per-client media headers) with a fallback to NewPipe/PipePipeExtractor (`YouTubeSource.kt`). BotGuard PoTokens are minted in a WebView by `ObsidianPoTokenBridge.kt` (JNN Create/GenerateIT + BotGuard JS).
- **Auth** is optional cookie-based (`UserAccountManager` → `SAPISIDHASH` header).

### 4.2 Monochrome — "Native Lossless" (rank 1)

Implemented in `core/sources/monochrome/`:

- Search: `GET https://apiv2.monochrome.st/catalog/search/tracks?q=<query>&limit=<1..25>`
- Listen: `GET https://apiv2.monochrome.st/listen/<id>?q=lossless|high|low&s=<session>[&n=1]`
- Default track URL: `GET https://apiv2.monochrome.st/default/track/<id>?s=<session>`
- Session exchange: `POST https://apiv2.monochrome.st/session` with `{"token": "<turnstile token>"}` → `{"session", "expires"}`
- Challenge page: `https://monochrome.st/challenge` in an iframe; it posts `{type:'monochrome-challenge', state:'interactive'|'done'|'error', token}` to the parent.
- Focus tiers (`MonochromeQuality.kt`): `HI_RES_LOSSLESS`, `LOSSLESS`, `DOLBY_ATMOS` (`DOLBY_ATMOS_EAC3_HIGH`), `HIGH` (AAC 320), `LOW` (AAC 96) with fallback chains, e.g. HI_RES → LOSSLESS → HIGH → LOW.
- Stream probing: `Range: bytes=0-63`, inspect content type and magic bytes, parse FLAC STREAMINFO (`core/audio/AudioQuality.kt:57` `FlacStreamInfoParser`) for sample rate / channels / bit depth.
- User-Agent: `ObsidianMusic/3.5.4 (Android)`.
- Session storage: SharedPreferences `monochrome_session_token`, `monochrome_session_expires_sec`; auto-renew 120 s before expiry, safety margin 60 s.

### 4.3 JioSaavn (rank 2, disabled by default)

`core/sources/jiosaavn/`:

- Search: `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=android&q=<q>&p=1&n=10`
- Details: `…__call=song.getDetails…&pids=<id>`
- `more_info.encrypted_media_url` is DES/ECB/PKCS5 encrypted with key `38346591`; when `more_info["320kbps"] == "true"` the `_(48|96|160|320).(mp4|aac|mp3)` rendition is rewritten to `_320.<ext>`.
- Streams under 160 kbps are rejected (`MIN_USABLE_KBPS = 160`). After 3 consecutive failures, requests cool down for 45 s.

### 4.4 Addon (rank 0, user-added)

`core/sources/addon/`. Identification tries `<base>/manifest.json`, `<base>`, `<base>/info`, `<base>/health`, `<base>/rest/ping.view?f=json`, `<base>/System/Info/Public`. Three protocols:

- **REST** (own manifest with `id`, `name`, `version`, `resources`, `settings[{key, default, options}]`, `allowDownloads`, `lossless`, `hiRes`, `dolbyAtmos`, `checkValidLossless`):
  - Search `GET <base>/search?q=…&<settings>`
  - Stream metadata `GET <base>/stream/<id>?<settings>` (fallback `GET <base>/stream?id=<id>&<settings>`) returning JSON with a URL (or a list in `streams/sources/urls/formats/qualities`).
- **OpenSubsonic**: `ping.view`, `search3.view?query=…&songCount=20`, `stream.view?id=…&format=raw` (lossless).
- **Jellyfin**: `System/Info/Public`, `Items?searchTerm=…&IncludeItemTypes=Audio&Recursive=true&Limit=20&Fields=MediaSources`, `Audio/<id>/stream?static=true`.

The `quality` and `atmos` settings are matched against the manifest's declared options (`AddonClient.matchTier`).

## 5. Stream resolution algorithm

`core/data/repository/AudioStreamRepository.getStream` + `SourceResolver.kt`:

1. Completed local download of the same `videoId` → local file.
2. Shelved upgrade (`QualityUpgrade.forcedStream`) if lossless/Atmos/manual.
3. Pinned previous stream choice (`StreamChoice`).
4. **Direct source gate** for lossless/Atmos: ask non-YouTube sources up front, avoiding mid-song swaps.
5. Synchronous substitution for lossless downloads, then YouTube.
6. YouTube resolution.

`SourceResolver.requestForNow()` maps quality: Low → capped 96 kbps, Medium → capped 192, High → best, Lossless/Native Lossless → lossless; Dolby Atmos adds a preference flag.

Race timing constants: `HOST_TRANSIENT_COOLDOWN_MS = 90_000`, `URL_FAILURE_COOLDOWN_MS = 5 min`, `LOSSLESS_SIBLING_GRACE_MS = 2_000`, `PARTIAL_BEST_SIBLING_GRACE_MS = 3_500`, `HIGHER_RANK_GRACE_MS = 1_500`, per-source budgets 10 s (playback) / 6 s (download) / 28 s (upgrade).

Quality tiers (`SourceResolver.kt`): `STANDARD(1)` < `HIGH(2)` (≥256 kbps) < `LOSSLESS(3)` (16-bit/≤48 kHz) < `HI_RES_LOSSLESS(4)` (>16-bit or >48 kHz). `isBetterQuality` is monotonic (never downgrades).

## 6. Lyrics

`core/music/lyrics/LyricsSource.kt` + `core/data/lyrics/*`:

- 16 providers in default order: `LRC_RED`, `BINI_LYRICS`, `BETTER_LYRICS`, `BETTER_LYRICS_PORTATO`, `PAXSENIX`, `PAXSENIX_SPOTIFY`, `PAXSENIX_MUSIXMATCH`, `LYRICS_PLUS`, `UNISON`, `YOUTUBE_TRANSCRIPT`, `YOUTUBE_MUSIC`, `MEGALOBIZ` (hidden), `KUGOU`, `LRCLIB`, `MUSIXMATCH`, `GENIUS`.
- Format parsers: standard LRC (`LrcLib.parseLrc`), Enhanced LRC `<mm:ss.xx>` word stamps (`EnhancedLrc`), TTML word-timed `x-bg` background vocals (`TtmlLyrics`), QQ/NetEase karaoke `[start,duration](offset,dur)word` (`KaraokeLrc`), generic JSON-envelope unwrapping (`ProviderLyrics`).
- `LyricsRepository.lyrics()` starts the enabled providers concurrently in priority order and:
  - returns immediately on a word-synced result;
  - if `prioritizeSyllableSync` is off, returns the first line-synced result;
  - otherwise keeps the first line-synced result as fallback while waiting for a word-synced one.
- ISRC identification through BiniLyrics (2.5 s timeout, 100-entry memory cache) shared across providers.
- Translation via `https://translate.googleapis.com/translate_a/single` in batches of ≤ 3,200 chars with sentinel markers, max 2 parallel requests; 133 languages in `TranslationLanguages.kt`.
- Lyrics UI styles: Dynamic, Classic, Obsidian Style, Kinetic, Timeline (`features/player/lyrics/**`, `features/player/fluid/**`).

## 7. Playback, queue and history

- Media3 `ExoPlayer` inside `ObsidianPlaybackService` (foreground `mediaPlayback` service) with a custom `DefaultRenderersFactory`/`AudioSink` for FLAC and DSP.
- Queue identity: `QueueContext` (`QueueContext.kt`) with source types `PLAYLIST, LIKED_SONGS, ALBUM, ARTIST, FOLDER, SEARCH, REMOTE_PLAYLIST, SINGLE_TRACK, HOME_FEED`. `SINGLE_TRACK`, `SEARCH`, `HOME_FEED` are unbounded ("radio"); the others are bounded.
- `QueueSession.shuffleOrder(count, seed)` is a seeded Fisher–Yates permutation; `seedFor(context)` hashes source type/id/ids/session nonce. Each cycle contains every track once (no-repeat guarantee).
- History is recorded after 20 seconds of playback (`PlaybackController.kt:874-877`).
- Crossfade: `CrossfadeEngine` with two ExoPlayer instances; default crossfade duration 5 s; AutoMix defaults off (8 s transition), performance modes Efficient (1 thread) / Balanced (2) / Performance (4).
- Sleep timer: duration or end-of-track.
- `ChunkedDataSource.kt`: fetches streams as bounded `Range` requests because streaming CDNs pace open-ended reads down to real-time (~15 kB/s) while bounded ranges are served at full line rate; `WEB_MAX_RANGE_BYTES = 10 MB`.

## 8. Downloads and tagging

`DownloadManager.startDownload` (line 579) + `AudioTagWriter.embedMetadata`:

- Qualities (`DownloadQuality.kt`): `STANDARD` (128 kbps Opus), `HIGH` (best), `LOSSLESS` (bit-exact if available), `MONOCHROME_LOSSLESS` (Hi-Res FLAC). Default: LOSSLESS.
- Up to 3 concurrent downloads (`Semaphore(3)`), temp staging, then publish into SAF folder.
- File name: `<sanitized title> - <clean artist>.<ext>` capped at 120 chars (`buildOutputFileName`, line 1338).
- Container mapping (`resolveDownloadContainer`, line 1227): flac, mp3, m4a (aac/alac), ogg, opus, webm, wav, aiff, eac3/ac4 for Atmos.
- `AudioTagWriter` writes:
  - FLAC: rebuilds metadata blocks, keeps STREAMINFO, writes VORBIS_COMMENT (`TITLE, ARTIST, ALBUM, ALBUMARTIST, TRACKNUMBER, DISCNUMBER, GENRE, DATE, LYRICS…`) + PICTURE.
  - MP3: ID3v2.3 (`TIT2, TPE1, TALB, TDRC, TRCK, TPOS, USLT` lyrics, `APIC` cover).
  - MP4/M4A/ALAC: rebuilds `moov/udta/meta/ilst` (`©nam, ©ART, ©alb, aART, ©day, trkn, disk, ©lyr`, `covr`), shifting `stco`/`co64` offsets.
  - OGG/Opus: rebuilds the comment packet and re-indexes Ogg pages with CRC32; also remuxes WebM/Opus to Ogg/Opus.
- Download folders are `playlists` rows with `isDownloadFolder = 1`; each folder has a matching `downloads` row per track.

## 9. DSP / equalizer

`core/audio/dsp/JadooDspManager.kt` and `core/audio/*.kt`:

- 15 EQ bands at 25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000 Hz (`EqBands.kt`).
- 8 built-in presets: Flat, Bass Boost, Treble Boost, Rock, Electronic, Vocal, Classical, Pop (`JadooDspManager.kt:69-76`).
- Extra DSP: Analog Bass (Pultec-style), Dynamic Bass (DBFB), Surround+, SBC mode, crossfeed, harmonic exciter, loudness contour (phon reference), parametric EQ (PEQ), pre/post gain + headroom, precise gain staging, device/earbud profile tiers.
- 8D audio + reverb (`Spatial8dReverbProcessor.kt`): 8D speed 0.05–0.35 Hz (default 0.125), depth 0.2–1.0 (default 0.88). Reverb presets: Studio (0.34/0.62/0.16), Room (0.56/0.48/0.25), Hall (0.78/0.38/0.36), Arena (0.90/0.30/0.44), Church (0.95/0.24/0.50), Custom (0.62/0.45/0.28).
- Bit-perfect mode bypasses DSP; output PCM mode 16-bit / 32-bit float.

## 10. UI

Routes from `MainActivity.kt`: `home`, `search`, `category/{name}?browseId&params`, `library`, `history`, `liked_songs`, `playlist/{playlistId}`, `profile`, `equalizer`, `check_update`, `sources`, `about`, `remote_playlist/{browseId}`, `artist/{browseId}`, `album/{browseId}`; the full player is a morphing overlay (`UnifiedPlayerOverlay`).

Design tokens (`theme/Color.kt`): pure-black surface `#000000`, surfaces `#121212 / #1A1A1A / #242424`, "Molten Orange" accent `#AEA69B`, accent light `#F0EBE1`, accent dark `#8A8275`, text `#FFFFFF / #B0B8C8 / #6B7280`, light surfaces `#FFFFFF / #F4F4F8 / #EAEBF0 / #DFE0E8`. Fonts: SF Pro Display (5 weights), SF Pro Rounded, SF Pro Android UI, in `app/src/main/res/font/`.

Screenshots: `Preview/Player.jpg`, `Preview/Lyrics.jpg`, `Preview/Pill.jpg`, `Preview/obsidian.png`.

## 11. Android-only features

- 5 home-screen widgets (`features/widget/*`, manifest receivers `ObsidianMiniWidgetProvider`, `ObsidianStripWidgetProvider`, `ObsidianClassicWidgetProvider`, `ObsidianVerticalWidgetProvider`, `ObsidianDeluxeWidgetProvider`).
- Android Auto / media browsing (`core/playback/auto/*`, `automotive_app_desc`).
- Foreground media notification, lock-screen controls, `MediaButtonReceiver`, assistant `MEDIA_PLAY_FROM_SEARCH`.
- WebView-based PoToken and Monochrome challenge (replaced in the Windows port by `youtubei.js` + hidden BrowserWindow).
- Instagram Stories/Reels export (`features/discovery/DiscoveryStoryExporter.kt`).
- APK self-updater (`core/updater/UpdateManager.kt`, SHA-256 + signing cert check), `REQUEST_INSTALL_PACKAGES`.
- Haptics, battery optimisation prompt, storage permissions, Wi-Fi-only downloads, `WorkManager` workers.
- Build-time ASM instrumentation rewriting `URLDecoder.decode(String, Charset)` / `URLEncoder.encode(String, Charset)` calls (API 33-only overload) — `app/build.gradle.kts:240-301` and the `verifyApkDexUrlCodec` Gradle task.
- Custom `ObsidianDns` (IPv4-first, DoH fallback to 1.1.1.1 / 8.8.8.8) — `core/network/NetworkModule.kt`.

## 12. How each Android piece maps to the Windows port

| Android | Windows | Status |
|---|---|---|
| Media3 `MediaSessionService` + notification + lock screen | HTMLAudioElement + Web Audio, tray, media keys, taskbar buttons, window title | Adapted |
| WebView BotGuard PoToken | `yt-dlp` sidecar (primary), `youtubei.js` clients (verified fallback) | Replaced/adapted |
| WebView Monochrome challenge | Hidden/visible BrowserWindow at `http://tauri.localhost` (intercepted) showing the iframe | Ported |
| ExoPlayer HLS/DASH | ffmpeg decodes HLS (.m3u8) and DASH (.mpd) manifests inside the local stream proxy (`StreamProxy.serveTranscode` → WAV) | Ported |
| Room database v15 | SQLite via `node:sqlite`, same table names/columns | Ported |
| SharedPreferences `UserPreferencesManager` | `settings.json` with the same key names | Ported |
| `AudioTagWriter` (pure Kotlin) | ffmpeg (`-c copy` + metadata + attached picture) | Replaced (same result) |
| `JadooDspManager` (native AudioTrack) | Web Audio graph: BiquadFilter ×15, low-shelf, StereoPanner LFO, ConvolverNode, WaveShaper, DynamicsCompressor | Ported (subset) |
| `CrossfadeEngine` (dual ExoPlayer) | dual HTMLAudioElement with per-step volume fade (linear crossfade, or AutoMix equal-power with cue + tempo match) | Ported (simplified) |
| `TransitionPlanner` AutoMix | `src/shared/automix.ts`: TrackAnalyzer heuristic analysis, AutomixPlanner policy, equal-power curves, headroom, tempo match | Ported |
| Widgets / Android Auto / lock screen | tray / media keys / taskbar | Replaced |
| Instagram story export | — | Not ported |
| APK updater | GitHub release check | Replaced |


## 13. Second wave: additional integrations and details found in the full file scan

| Area | What the Android app does | Evidence |
|---|---|---|
| **YouTube account sign-in** | Opens `https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F` in a WebView, waits until the URL is `music.youtube.com` and the cookie has `SAPISID`, then calls `POST https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false` with the cookie + `SAPISIDHASH` auth header to read name/email/avatar. | `features/auth/YouTubeLoginDialog.kt:45-47, 186-232, 315` |
| **YouTube library sync** | Liked Songs come from `FEmusic_liked_videos` (fallback `VLLM`); user playlists from `FEmusic_library_landing` / `FEmusic_liked_playlists`; source tags `yt:<playlistId>`, `spotify:…`, `artist:<id>`. Background sync via `WorkManager` `SpotifySyncWorker`. | `MusicService.kt:1494-1580`, `YouTubePlaylistRepository.kt:602-930`, `core/workers/SpotifySyncWorker.kt` |
| **Spotify Canvas (video artwork)** | After a track starts, searches Spotify for a canvas `.mp4` (`api-partner.spotify.com` pathfinder + `spclient.wg.spotify.com/canvaz-cache/v0/canvases`), needs an `sp_dc` cookie harvested from a WebView; plays it in `CanvasArtworkPlayer`; settings `show_canvas`, `show_canvas_in_lyrics`, `prioritize_spotify_canvas`, `spotify_canvas_auto_hide`, `canvas_over_cellular`. | `core/data/canvas/SpotifyCanvas.kt:18-30`, `SpotifyToken.kt`, `core/data/repository/SpotifyRepository.kt:320-370` |
| **Discovery reel** | A TikTok-style vertical feed: builds queries from history/liked artists (`"<artist> songs"`, `"<genre> songs"`), loads via radio (`getRadioTracks`) or YouTube Music song search, reranks with `DiscoveryRanking`, finds the "best part" of each track (`BestPart.kt`), shows line-by-line lyric previews, search overlay, timeline sheet, "not interested", favorite artists, and exports an Instagram Story MP4 (`DiscoveryStoryExporter.kt`, 1,214 lines). | `features/discovery/DiscoveryViewModel.kt:534-660`, `features/discovery/*` |
| **Artist shows** | Scrapes `https://www.songkick.com` artist search and event JSON to list upcoming concerts with venue, date, lineup, ticket links; cached (max 64, 20 shows). | `core/shows/ArtistShowsRepository.kt:66-71, 111-130` |
| **Announcements** | In-app notification store (max 10, read/unread, SharedPreferences); the remote sync function is a no-op (`// Remote announcement sync disabled`). | `core/notifications/NotificationManager.kt:161-164` |
| **Mood / genre curation** | Maps YouTube Music mood chips to curated titles/gradients (`MoodCategoryCurator.curate`). | `core/music/MoodCategoryCurator.kt` |
| **Recommendation engine** | Bundled 49.9 MB `assets/recommendations.db` with 15-dimensional embeddings; cosine + era similarity + small random rotation; kNN over liked history. | `core/data/repository/RecommendationEngine.kt:27-110` |
| **Chunked range reads** | `ChunkedDataSource` fetches streams as bounded ranges because CDNs pace open-ended reads to real-time; `WEB_MAX_RANGE_BYTES = 10 MB`. | `core/playback/ChunkedDataSource.kt:1-100`, `YouTubeInnertubeResolver.kt:48` |
| **DNS** | IPv4-first, stale cache, DoH fallback to `1.1.1.1` / `8.8.8.8` / `1.0.0.1` with 4 s budget. | `core/network/NetworkModule.kt:25-190` |
| **Search history** | Stores *tracks* (videoId/title/uploader/thumbnail), not query strings; shown as recently opened. | `SearchHistoryEntity.kt`, `SearchHistoryDao.kt` |
| **History threshold** | A play is recorded after 20 s of playback. | `PlaybackController.kt:874-877` |
| **WebDAV / SMB** | Preference keys (`webdav_url`, `webdav_username`, `webdav_password`, `smb_host`, `smb_share`, `smb_username`, `smb_password`) and `RemoteLibraryTester` exist, but `RemoteLibraryTester` is not referenced anywhere else — these settings are dead code, there is no remote library feature in the Android app. | `UserPreferencesManager.kt:490-516`, `core/sources/remote/RemoteLibraryTester.kt` |
| **Build-time ASM transform** | Rewrites `URLDecoder.decode(String, Charset)` / `URLEncoder.encode(String, Charset)` calls (API 33+ only) into the `(String, String)` overloads, plus a `verifyApkDexUrlCodec` Gradle task scanning the DEX method ids. | `app/build.gradle.kts:240-404` |
| **Bundled assets** | `assets/recommendations.db` (49,950,720 bytes), `res/raw/logo_animated.webp`, `res/raw/rain_on_glass.webm` (rain background), 8 font files (~19.7 MB). | `app/src/main/assets`, `app/src/main/res` |
| **Test suite** | 131 Kotlin test files under `app/src/test` covering lyrics, queue, sources, DSP, downloads, search, artwork, updater, widgets/morph math etc. | `app/src/test/**` |
