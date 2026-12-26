# Full feature map — Obsidian Music (Android) ⇄ Obsidian Music for Windows

Second-wave, file-by-file mapping of every capability found in the Android app
(`C:\Users\shiva\Obsidian-Music`, v3.5.4, commit `4fb34380`, 510 Kotlin files / 178,626 lines)
to the Windows port (`C:\Users\shiva\Obsidian-Music-Desktop`, Electron 45 + React 19 + TypeScript).

Status legend: **Ported** (same behaviour) · **Adapted** (equivalent Windows mechanism) ·
**Simplified** (subset) · **Not ported** (reason given).

---

## A. Catalogue, search & discovery

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| A1 | YouTube Music search | `core/music/MusicService.kt:600` `searchYouTubeMusic` | `src/main/sources/youtube/YouTubeMusicClient.ts` `searchYouTubeMusic` (youtubei.js `Innertube.music.search`) | Ported |
| A2 | Search filters All / Songs / Videos / Albums / Artists / Playlists | `core/music/SearchFilter.kt` (params `EgWKAQ...`) | `MusicSearchType` in `YouTubeMusicClient.ts`; `SearchPage.tsx` chips | Ported |
| A3 | Search suggestions (queries + entity songs) | `MusicService.kt:2186` `getSearchSuggestions` | `getSuggestions()` → typeahead dropdown | Ported |
| A4 | Top match | `features/search/SearchViewModel.kt` (`resolvedTopMatch`), `SearchRanking.kt` | `pickTopResult()` + Top match card | Ported (heuristic scoring) |
| A5 | Search history ("recently opened from search") | `search_history` table, `SearchHistoryDao` | same table; `searchHistory:*` IPC; `SearchPage.tsx` | Ported |
| A6 | Recent query list | — (Android only stores tracks) | localStorage `obsidian.recentQueries.v1` | Added |
| A7 | Voice search | `features/search/VoiceSearchManager.kt` | — | Not available: Electron/Chromium has no speech recognition engine (Android `SpeechRecognizer`) |
| A8 | Home feed (YouTube Music shelves) with offline cache | `features/home/HomeScreen.kt`, `HomeNetworkService.kt`, `HomeRepository.kt`, `home_shelves`/`home_tracks` | `HomePage.tsx`, `yt:home` handler caches to the same tables, falls back to cache | Ported |
| A9 | Home category chips | `HomeCategoryChips` in `HomeScreen.kt` | Chips run a catalogue search | Simplified |
| A10 | Downloaded playlists row on Home | `OfflineDownloadedPlaylistsRow` | `HomePage.tsx` "Downloaded Playlists" | Ported |
| A11 | Recently played on Home | `HistoryRepository` | `HomePage.tsx` | Ported |
| A12 | Explore / mood & genre browsing | `MusicService.kt:1378` `getMoodAndGenres`, `features/category/CategoryScreen.kt`, `core/music/MoodCategoryCurator.kt` | `getExplore()` available; home chips run a catalogue search; no dedicated Explore page | Simplified |
| A23 | Discovery feed (recommendations) | `features/discovery/*` (`DiscoveryViewModel.load`: radio / YouTube Music search, `DiscoveryRanking`, `BestPart`, lyric previews, story export) | `DiscoverPage.tsx` + `YouTubeDiscover.ts` (YouTube Music up-next around the current track / last played, home-feed and search fallbacks; play all, queue, like). No vertical reel, story export or best-part detection. | Ported (simplified) |
| A13 | Artist page (top songs, albums, singles, videos, features, playlists, similar) | `features/artist/ArtistScreen.kt`, `ArtistProfileContent.kt` (1,904 lines) | `ArtistPage.tsx` renders every YouTube Music shelf | Ported |
| A14 | Artist concert shows | `core/shows/ArtistShowsRepository.kt` (525), `features/artist/ArtistShowsSection.kt` (918) — Songkick scrape | `src/main/shows/ArtistShowsRepository.ts` (Songkick search + JSON-LD MusicEvent parsing, cache 64) + "Upcoming shows" section on `ArtistPage.tsx` | Ported |
| A15 | Album page | `features/album/AlbumScreen.kt` | `AlbumPage.tsx` | Ported |
| A16 | Remote playlist page | `features/playlist/RemotePlaylistScreen.kt` | `RemotePlaylistPage.tsx` | Ported |
| A17 | Track credits/links ("PlayerCredits") | `MusicService.kt:2028` `getTrackLinks`, `features/player/PlayerCredits.kt` | — | Not ported |
| A18 | Up-next / radio continuation | `MusicService.kt:1871` `getRadioTracks`, `QueueManager.kt`, `RecommendationEngine.kt` + bundled `assets/recommendations.db` (49.9 MB kNN) | `getUpNextTracks()` (youtubei.js `music.getUpNext`) + `playerStore.next()` appends up-next tracks for SEARCH / HOME_FEED / SINGLE_TRACK and after the last track of PLAYLIST / REMOTE_PLAYLIST sessions (`canContinueWithRadio`) | Ported (YouTube up-next; no local ML model) |
| A19 | Recommendations appended after a playlist ends | `QueueContext.continuesAfterPlaylist` + `QueueManager` | Implemented: PLAYLIST / REMOTE_PLAYLIST sessions continue with YouTube up-next tracks after their last entry | Ported |
| A20 | Category page route `category/{name}?browseId&params` | `CategoryScreen.kt` | Chips → search | Simplified |
| A21 | Region fallback (unsupported region → US) | `MusicService.kt:288` | `Innertube.create({ location: 'US' })` | Adapted |
| A22 | Search ranking (query intent, songs vs video vs album, etc.) | `features/search/SearchRanking.kt` (214), `RankedSongSearch.kt` (197) | `pickTopResult` + YouTube Music's native filter order | Simplified |

## B. Playback

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| B1 | Local file playback (mp3, m4a, flac, ogg, opus, wav, aac, webm) | `LocalFolderScanner.kt`, Media3 ExoPlayer, native libFLAC | `LocalScanner.ts` (music-metadata) + `<audio>` + Web Audio; fixture test for all 5 formats | Ported |
| B2 | Local folder scanning / import | `LocalFolderScanner.kt` (MediaStore + document tree) | Folder picker + recursive `fs` scan + drag & drop | Adapted |
| B3 | YouTube streaming | `YouTubeInnertubeResolver.kt` (1,601), `ObsidianPoTokenBridge.kt` (709), `YouTubeSource.kt`, NewPipe fallback | `YouTubeStreamResolver.ts`: yt-dlp sidecar primary (full-range, ~3–6 s), youtubei.js clients verified fallback; range probes with retry; URL cache 4 h | Adapted (same result) |
| B4 | Monochrome "Native Lossless" | `core/sources/monochrome/*` | `MonochromeSource.ts`, `MonochromeSessionManager.ts`, `MonochromeQuality.ts`, `FlacInfo.ts` | Ported |
| B5 | JioSaavn | `core/sources/jiosaavn/*` | `JioSaavnService.ts`, `JioSaavnSource.ts` | Ported |
| B6 | Addon servers (REST / OpenSubsonic / Jellyfin) | `core/sources/addon/*` | `addon/*.ts` | Ported |
| B7 | Quality ladder STANDARD/HIGH/LOSSLESS/HI_RES + ranked racing | `SourceResolver.kt` | `QualityTier.ts`, `SourceResolver.ts` | Ported |
| B8 | Source substitution for lossless/Dolby | `AudioStreamRepository.kt:673` `getStream`, `SourceResolver.substituteForYouTube` | `resolveBestStream()` | Ported |
| B9 | Background quality upgrade, manual "Upgrade Quality", "Original Audio" | `QualityUpgrade.kt` (642), `PlayerScreen.kt` | — | Not ported (best source is chosen before playback) |
| B10 | Dolby Atmos (E-AC-3 JOC) | requested from addon/Monochrome; decoded by Android audio stack | Requested from sources; played via ffmpeg → WAV transcode in `StreamProxy.serveTranscode`; downloads fall back to YouTube | Ported (transcoded) |
| B11 | Lossless FLAC (16-bit / 24-bit Hi-Res) | native libFLAC + `PrecisionAudioSink` | Chromium FLAC decoder + Web Audio; 24-bit/96 kHz verified via addon/mock tests | Adapted |
| B12 | HLS / DASH streams | Media3 HLS/DASH | Manifests are decoded by ffmpeg in the stream proxy (`StreamProxy.serveTranscode` → WAV), including embedded `data:` manifests; downloads still reject manifests. Tested with real local HLS and DASH fixtures | Ported |
| B13 | Queue source types & bounded/continuous rules | `QueueContext.kt` | `src/shared/queue.ts` + `playerStore.ts` | Ported |
| B14 | Deterministic no-repeat shuffle cycles | `QueueSession.shuffleOrder`, `seedFor` | `shuffleOrder`, `sessionSeed`, `buildShuffledQueue` | Ported |
| B15 | Repeat off / all / one | `PlaybackController.toggleRepeatMode` | `playerStore.cycleRepeat` | Ported |
| B16 | Queue reorder / remove / jump / add-to-queue / play-next | `PlaybackController` queue methods | `playerStore` + `QueuePanel.tsx` + TrackRow menu | Ported |
| B17 | Crossfade (dual player) | `CrossfadeEngine.kt` (2,603) | `PlayerEngine.ts` dual `<audio>` + `runCrossfadeToNext()` | Ported (linear curve) |
| B18 | AutoMix (analysis, transition planner, equal-power curves, cue, tempo match) | `TrackAnalyzer.kt` (190), `TrackAnalysis.kt` (129), `AutomixPlanner.kt` (380), `TransitionPlanner.kt` (1,229), `TransitionPolicy.kt` (286) | `src/shared/automix.ts`: Java hash, `synthesizeTrackAnalysis` port (BPM/downbeats/phrases/energy curves/mixIn/mixOut), `planAutomixTransition` (manual / short-track / DJ_ASSISTED / BEATMATCHED / PLAIN_CROSSFADE), equal-power gain curves, headroom trim, `mixRise`/`mixFall`; `PlayerEngine.fadeToStandby` equal-power + cue + tempo rate; `playerStore` uses the plan when `automix_enabled`. Settings: AutoMix, Dynamic analysis, Fallback transition time | Ported (same heuristic analysis the Android app uses) |
| B19 | Sleep timer (duration / end of track) | `PlaybackController.startSleepTimer`, `startSleepTimerEndOfTrack` | `playerStore.ts` + FullPlayer menu | Ported |
| B20 | Skip silence | Media3 skip-silence | Analyser RMS gate in `DspChain.ts` | Simplified |
| B21 | Playback speed | `PlaybackState.playbackSpeed` | `playerStore.setPlaybackSpeed` + speed dropdown in the full player (0.5×–2×) | Ported |
| B22 | History recording after 20 s | `PlaybackController.kt:874-877` | `playerStore` timeupdate threshold 20 s | Ported |
| B23 | Queue checkpoint / restore after restart | `QueueCheckpoint.kt`, `PlaybackController` restore | localStorage checkpoint (queue, index, position, shuffle, repeat, source type) | Ported |
| B24 | Stream failure handling / fallback | `AudioStreamRepository` failure cooldowns, `PlaybackFallback.kt` | Error surfaced to toast; yt-dlp → youtubei.js fallback; host cooldown in `SourceResolver` | Simplified |
| B25 | Audio focus / media button session | Media3 Session | OS media keys + tray + taskbar | Adapted |
| B26 | Preload / AudioCache | `core/playback/AudioCache.kt` (398) | Stream URL cache only | Simplified |
| B27 | Media notification / lock screen | `ObsidianPlaybackService` notification | tray tooltip/menu + Windows notification on track change + taskbar buttons | Adapted |

## C. Library, playlists, downloads, imports

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| C1 | Playlist CRUD (create, rename, delete, cover) | `PlaylistRepository.kt`, `PlaylistDao.kt`, `LibraryViewModel.kt` | `playlists:*` IPC + `LibraryPage.tsx` + `PlaylistPage.tsx` | Ported |
| C2 | Liked Songs (auto-created, like/unlike everywhere) | `PlaylistDao.ensureLikedSongs`, `setLiked` | same (`isLikedSongs=1`); like buttons in rows, player, search | Ported |
| C3 | Download folders as playlists (`isDownloadFolder=1`) | `DownloadRepository`, `PlaylistDao.getDownloadFolders` | same table structure; download folders listed on Library and Home | Ported |
| C4 | Local-folder playlists vs online playlists separation | `PlaylistDao.getOnlinePlaylists/getLocalPlaylists` | `listOnlinePlaylists()` / `listLocalPlaylists()` | Ported |
| C5 | Downloads: Standard / High / Lossless / Native Lossless | `DownloadQuality.kt`, `DownloadManager.kt` | `DownloadManager.ts` + `requestForDownloadQuality` | Ported |
| C5a | Download over Wi-Fi only | `download_wifi_only` pref, `downloadsAllowedNow` | `NetworkCost.ts` reads Windows WinRT network cost via PowerShell (cached 60 s); `DownloadManager.downloadTrack` blocks on metered/roaming/limited connections with a clear error; Profile toggle. Unit tests in `networkCost.test.ts` and `downloadManager.test.ts` | Ported |
| C6 | Download tagging + cover art (FLAC, MP3 ID3v2.3, MP4/M4A, OGG/Opus, WebM→Opus) | `AudioTagWriter.kt` (1,559) | `TagWriter.ts` + ffmpeg (`-c copy`, metadata, attached picture, explicit muxer) | Ported (replaced with ffmpeg) |
| C7 | Embedded lyrics in downloads | `AudioTagWriter.formatLyricsForTag`, DownloadManager lyrics fetch | `TagMetadata.lyrics` supported by TagWriter; DownloadManager does not fetch lyrics | Simplified |
| C8 | File naming `Title - Artist.ext`, 120-char cap, sanitization | `DownloadManager.buildOutputFileName` (line 1338) | `buildOutputFileName()` | Ported |
| C9 | 3 concurrent downloads, staging, cancel | `downloadSemaphore = Semaphore(3)`, `cancelDownload` | `Semaphore(3)`, staging dir, `cancelDownload` | Ported |
| C10 | Download playlist into a folder named after it | `LibraryViewModel.downloadOnlinePlaylist` | `downloadPlaylist()` + PlaylistPage "Download" | Ported |
| C11 | Active download progress UI | Library screen download rows | `ActiveDownloads.tsx` + `downloadStore` events | Ported |
| C12 | Offline-first playback of downloaded tracks | `AudioStreamRepository.kt:673` local check first | `StreamResolver.resolveStream()` checks `downloads` (COMPLETED, file exists) and serves the file via the proxy as “Downloaded file” | Ported |
| C13 | Import local folder as playlist | `LibraryViewModel.importLocalFolderAsPlaylist` | `library:importFolderAsPlaylist` + LibraryPage "→ Playlist" | Ported |
| C14 | Import YouTube playlist / album / song link | `YouTubePlaylistRepository.kt` (1,025), `LibraryViewModel.importYouTubePlaylist` | `imports/YouTubeImporter.ts` | Ported |
| C15 | Import Spotify playlist / album / track link | `SpotifyScraper.kt` (485), `SpotifyRepository.kt` (498), `LibraryViewModel.importSpotifyPlaylist` | `imports/SpotifyScraper.ts`, `SpotifyImporter.ts` | Ported |
| C16 | Export / Import JSON backup (v1) | `core/data/AppDataBackupManager.kt` (301) | `imports/BackupManager.ts`, same schema, round-trip tested | Ported |
| C17 | Drag & drop audio files/folders | n/a | `App.tsx` drop handler + `library:importDropped` | Added |
| C18 | History page (list, clear, play counts) | `features/history/HistoryScreen.kt` (1,789) | `HistoryPage.tsx` | Ported |
| C19 | Favourite artists / artist collections | `features/library/FavoriteArtistEntries.kt`, `artist:` playlist tags | — | Not ported |
| C20 | Playlist sort options | `UserPreferencesManager.getPlaylistSortOrder`, `PlaylistScreen.kt` | — | Not ported |
| C21 | Custom playlist cover from gallery | `LibraryEditPlaylistDialog` | — | Not ported |

## D. Lyrics

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| D1 | 16 providers in priority order | `core/music/lyrics/LyricsSource.kt` | `src/shared/lyrics.ts`, `src/main/lyrics/providers.ts` | Ported |
| D2 | Parallel provider race + word-sync preference + line-synced fallback | `LyricsRepository.kt` | `src/main/lyrics/repository.ts` | Ported |
| D3 | LRC parsing | `LrcLib.parseLrc` | `parsers.ts` `parseLrc` | Ported |
| D4 | Enhanced LRC word stamps | `EnhancedLrc.kt` | `parseEnhancedLrc` | Ported |
| D5 | TTML word timings + `x-bg` background + skipped roles | `TtmlLyrics.kt` | `parseTtml` | Ported |
| D6 | Karaoke LRC (QQ/QRC, NetEase YRC) | `ProviderLyrics.kt` `KaraokeLrc` | `parseKaraoke` | Ported |
| D7 | Provider JSON envelope unwrapping | `ProviderLyrics.parse` | `parseProviderLyrics`, `unwrapProviderPayload` | Ported |
| D8 | Trailing-bracket background vocals | `BackgroundVocals.kt` | `withBackgroundVocals` in `src/shared/lyricsModels.ts` | Ported |
| D9 | Instrumental gaps | `LyricGaps.kt` | `withInstrumentalGaps` | Ported |
| D10 | Word run gluing / syllable segments | `SyllableRuns.kt`, `LyricLine.kt` | `wordsFromRuns` | Ported |
| D11 | ISRC identification via BiniLyrics (2.5 s, cache 100) | `LyricsRepository.identify` | same | Ported |
| D12 | Lyrics query cleaning | `LyricsQuery.kt` | `forLyricsSearch`, `artistForLyricsSearch` | Ported |
| D13 | Translation via Google Translate (batched) | `core/music/lyrics/LyricsTranslation.kt` | `src/main/lyrics/translation.ts` | Ported |
| D14 | Translation language list (133) | `TranslationLanguages.kt` | generated `src/shared/translationLanguages.ts` | Ported |
| D15 | Provider pill + source picker + provider states | `features/player/LyricsProviderPill.kt` (569) | `LyricsPanel.tsx` Radix DropdownMenu | Ported |
| D16 | Synced scrolling + active line + word/line sweep | `features/player/lyrics/dynamic/*`, `kinetic/*`, `timeline/*`, `fluid/*` | `LyricsPanel.tsx`: auto-scroll, active line, per-word karaoke fill from word timings (`[data-word-state]` sung/current/upcoming), line sweep when no word timings | Ported (CSS/DOM animation, not the Android canvas) |
| D17 | Lyrics styles Dynamic / Classic / Obsidian Style / Kinetic / Timeline | `LyricsStyleNormalizer` in `UserPreferencesManager.kt`, `features/player/lyrics/**`, `features/player/fluid/**` | `LyricsPanel.tsx`: Dynamic (word sweep + scale), Classic (plain active line, no blur), Kinetic (large bold + word scale/line pop), Timeline (rail + dots + progress bar), selected via `lyrics_style` in Profile; Obsidian Style maps to Dynamic | Ported (CSS visuals) |
| D18 | Blur unfocused lines | `lyrics_blur` setting | `lyrics_blur` applied in `LyricsPanel.tsx` | Ported |
| D19 | Lyrics cache | memory | memory LRU + `lyrics_cache` table | Ported |
| D20 | Sidecar `.lrc` for local files | (local scanning) | `readSidecarLyrics()` → `LOCAL` provider | Added |
| D21 | YouTube Music plain lyrics provider | `YouTubeMusicLyrics` | `YOUTUBE_MUSIC` provider via `music.getLyrics` | Ported |
| D22 | YouTube captions provider | `YouTubeTranscriptLyrics` (NewPipe) | `YOUTUBE_TRANSCRIPT` via youtubei.js captions + json3 | Ported |
| D23 | Genius / Musixmatch / KuGou / Megalobiz / PaxSenix / Unison / LyricsPlus / lrc.red / BetterLyrics / BiniLyrics / LRCLIB | `core/data/lyrics/*.kt` | `providers.ts` | Ported |

## E. Audio processing / DSP

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| E1 | 15-band EQ at 25…16000 Hz | `core/audio/dsp/EqBands.kt`, `JadooDspManager.kt` | `dspPresets.ts` + `DspChain.ts` (15 peaking biquads) | Ported |
| E2 | 8 built-in EQ presets | `JadooDspManager.kt:69-76` | `BUILT_IN_EQ_PRESETS` (same values) | Ported |
| E3 | Custom presets (save/delete) | `JadooDspManager.saveCustomPreset` | `saved_custom_presets` setting + EqualizerPage | Ported |
| E4 | Pre/post gain, headroom | `pre_gain`, `post_gain`, gain staging | preamp/master gain nodes + limiter | Ported |
| E5 | Bit-perfect bypass | `bit_perfect_mode` | `dspConfigFromSettings()` neutralizes all nodes | Adapted |
| E6 | Bass boost (Analog Bass / Pultec, Mobile Bass) | `AnalogBassEngine.kt`, `mobile_bass_*` | Low-shelf boost from Pultec boost + drive, Pultec cut peaking filter, 4 Pultec center frequencies (20/30/60/100 Hz), all scaled by device bass extension | Ported |
| E6a | Dynamic Bass (DBFB) | `DbfbMode.kt` (Off / Normal / High) | Extra low shelf (+3 / +6 dB × device bass extension) with mode selector | Ported |
| E7 | 8D audio (speed 0.05–0.35 Hz, depth 0.2–1.0; defaults 0.125 / 0.88) | `Spatial8dReverbProcessor.kt` | `DspChain.ts` StereoPanner + LFO, same ranges/defaults | Ported |
| E8 | Stereo reverb, 6 presets + room/damping/mix sliders | `ReverbPreset` in `Spatial8dReverbProcessor.kt` | `REVERB_PRESETS` (same numbers) + ConvolverNode generated IR | Ported |
| E9 | Spatial Audio | `SpatialAudioProcessor.kt` (260) | 11 ms right-channel Haas delay (`SPATIAL_DELAY_MS`) | Ported (simplified) |
| E10 | Crossfeed | `crossfeed_*` DSP, `SpatialAudioProcessor.crossfeedGain = 0.2f` | Low-passed (700 Hz) opposite channel mixed into each channel, amount = strength × 0.5 | Ported |
| E10a | Surround+ (Off / Traditional / Front / Wide) | `SurroundMode.kt`, `DspEngine.kt` | Mid/side width matrix (1.0 / 1.3 / 1.5 / 1.8) in `DspChain.ts` | Ported |
| E10b | Parametric EQ (16 bands, 20 Hz–20 kHz, ±15 dB, Q 0.1–18) | `DigitalFilterEngine.kt` (505), `PeqBandCodec.kt` | 16 peaking biquads with the Android default frequencies, 16-band editor in the Equalizer page (`peq_bands`, `peq_enabled`) | Ported |
| E10c | Device / earbud profiles + driver quality tier | `DeviceType.kt` (General, Iem, OnEar, OverEar, CompactSpeaker, HomeSpeaker; quality 0..1) | Output type selector + driver quality tier; scales bass/treble extension of bass, DBFB, loudness, Hi-Res | Ported |
| E11 | Harmonic Exciter | `harmonic_exciter_*` | WaveShaperNode tanh curve | Simplified |
| E12 | Skip silence | Media3 skip silence | Analyser RMS gate | Simplified |
| E13 | Surround+ | `DspEngine.kt` (2,158), `SurroundMode.kt` | Mid/side width matrix in `DspChain.ts` (Off / Traditional 1.3 / Front 1.5 / Wide 1.8) | Ported |
| E13a | Tube Warmth | `DspEngine.configureTubeWarmthSaturation` | Asymmetric tanh waveshaper (`generateTubeWarmthCurve`) + intensity slider | Ported |
| E13e | Hi-Res Mode | `hi_res_enabled` + `DspEngine` Hi-Res MBC bands | +2.5 dB high shelf above 12 kHz scaled by device treble extension | Ported (mapped) |
| E13b | HDR Dynamics (Pure / Restoration) | `HdrMode.kt`, `DspEngine.kt` | Extra DynamicsCompressorNode with Pure / Restoration presets | Ported (mapped) |
| E13c | Loudness contour | `LoudnessContour.kt` (224) | Low-shelf 120 Hz + high-shelf 8 kHz scaled by `loudness_amount` | Simplified |
| E13d | SBC (spectral bass conditioning) | `SbcEngine.kt` (190) | 15-band pre-EQ conditioning curve (25 Hz–16 kHz), Hi-Res air scaling (×0.7), band-split HF crest compressor (fs/4, attack 1.5 ms, release 60 ms, ratio 3.2, threshold −26 dB, knee 6 dB), −1 dB headroom trim (`SBC` constants in `src/shared/dsp.ts`, wired in `DspChain.ts`) | Ported |
| E14 | Output PCM mode (16-bit / float32) | `OutputPcmMode.kt`, `PrecisionAudioSink.kt` | `output_pcm_mode` selectable in the Equalizer page and shown in the Audio pipeline modal and DSP config (`pcmMode`); Web Audio processes in 32-bit float internally, so the selection is informational | Adapted |
| E15 | Dolby Atmos preference | `dolby_atmos` setting | `dolby_atmos` setting used in requests + playback transcode | Ported |
| E16 | EQ backup/restore JSON | `core/audio/dsp/BackupCodec.kt` | custom presets in settings; no dedicated backup dialog | Simplified |

## F. Sources & accounts

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| F1 | Source list / add by URL / identify / enable / disable / reorder / remove | `SourceRegistry.kt`, `SourceFormats.kt`, `features/sources/SourcesScreen.kt` | `SourceRegistry.ts`, `SourceFormats.ts`, `SourcesPage.tsx` | Ported |
| F2 | Addon manifest capabilities + settings mapping (quality/atmos) | `AddonClient.kt`, `AddonModels.kt` | `AddonClient.ts`, `AddonModels.ts` | Ported |
| F3 | Addon custom headers | `SourceConfig.customHeaders` | `customHeaders` in config JSON & applied to same-host requests | Ported (no UI editor) |
| F4 | Addon health checks | `SourceRegistry.health` | `sources:health` + SourcesPage status | Ported |
| F5 | Monochrome session verify (hidden + interactive), token storage, auto-renew | `MonochromeSessionManager.kt` | `MonochromeSessionManager.ts` (+ auto-open interactive window) | Ported |
| F6 | Monochrome focus quality (5 tiers) | `MonochromeQuality.kt` | `MonochromeQuality.ts` + SourcesPage selector | Ported |
| F7 | JioSaavn toggle / cooldown | `jiosaavn_enabled`, `JioSaavnService.kt` | `jiosaavn_enabled` + `JioSaavnService.ts` | Ported |
| F8 | Cache/cooldown/backoff constants | `SourceResolver.kt`, `AddonClient.kt` | `SourceResolver.ts`, `AddonClient.ts` | Ported |
| F9 | Addon redirect handling preserving token prefix | `AddonClient.resolveRedirectUrl` | Node `fetch` follow (no prefix restoration) | Simplified |
| F10 | YouTube sign-in (embedded Google login, cookie capture, SAPISIDHASH) | `features/auth/YouTubeLoginDialog.kt` (385), `UserAccountManager.kt` (458) | `src/main/windows/youtubeLogin.ts` (embedded BrowserWindow, `LOGIN_URL`, `YTCFG_PROBE`, `fetchAccountMenu`), `src/main/account/YouTubeAccountManager.ts` (cookie helpers, `parseAccountMenuJson`, `youtube-session.json`), cookie passed to `youtubei.js`; UI: Profile → Account, sidebar chip | Ported (Google login itself cannot be automated in tests) |
| F11 | YouTube library sync (liked songs, user playlists) | `YouTubePlaylistRepository.kt` `syncLikedSongs`, `syncUserYouTubePlaylists`, `syncAllAfterLogin` | `src/main/imports/YouTubeLibrarySync.ts` (`syncYouTubeLibrary`, browse `FEmusic_liked_videos` + `FEmusic_library_landing` + `yt.music.getPlaylist`), auto-run after sign-in, button in Profile & Library | Ported |
| F12 | Liked-songs / user playlist import from YouTube | `YouTubePlaylistRepository.authenticated` | Public playlists/albums only | Simplified |
| F13 | WebDAV / SMB remote library settings | prefs exist (`webdav_*`, `smb_*`) but `RemoteLibraryTester.kt` is never referenced in the app | — | Not a feature upstream (dead code) |
| F14 | Global bot breaker / network overrides | `GlobalBotBreaker.kt` (194), `AndroidNetworkKey.kt` | — | Not ported |

## G. Integrations & extras

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| G1 | Home screen widgets (5 variants) | `features/widget/*` (722 + 573 + 157) | tray + taskbar buttons | Replaced |
| G2 | Android Auto | `core/playback/auto/*` (2,344 lines) | — | Not ported |
| G3 | System notification / lock screen | Media3 media notification | OS notification on track change, tray, taskbar | Adapted |
| G4 | In-app announcements | `core/notifications/NotificationManager.kt` (remote sync disabled upstream) | — | Not ported |
| G5 | App self-update (APK download + SHA-256 + signer check) | `core/updater/*` (793) | GitHub release check in Profile | Adapted |
| G6 | Spotify Canvas (video artwork) | `core/data/canvas/SpotifyCanvas.kt` (370), `SpotifyToken.kt` (366), `CanvasArtworkPlayer.kt` (987), `SpotifyIntegrationViewModel.kt` | `src/main/spotify/SpotifyCanvasService.ts`: sp_dc login window, hidden window `/api/token` harvest, client token, pathfinder searchTracks + REST fallback, canvas query + canvaz-cache fallback, cache; `<video>` artwork in the full player. Requires the user's Spotify login | Ported (live lookup requires a Spotify account) |
| G7 | Spotify Canvas auth dialog (sp_dc cookie) | `features/profile/SpotifyCanvasAuthDialog.kt`, `SpotifyIntegrationViewModel.kt` | Profile → Spotify Canvas → Connect Spotify (embedded accounts.spotify.com login, captures `sp_dc`), Disconnect; settings for animated cover art, canvas in lyrics, prioritize canvas, auto-hide | Ported |
| G8 | Discovery reel (TikTok-style previews, best part, timeline, lyrics preview, search, story export) | `features/discovery/*` (~12,000 lines), `BestPart.kt` (286) | Discover → Reel tab (`DiscoveryReel.tsx`): vertical snap cards, best-part chip (heatmap/chorus/fallback), 3-line lyric preview, play from best part, like/playlist/queue/download/artist, not interested, save story card (1080×1920 PNG via canvas). `shared/bestPart.ts` is a full port of BestPart.kt; heatmap comes from youtubei.js `heat_map`. No timeline scrubber/search overlay | Ported (simplified UI) |
| G9 | Spotify sync worker | `core/workers/SpotifySyncWorker.kt` | — | Not ported |
| G10 | Artist shows | `core/shows/*` | — | Not ported |
| G11 | Instagram / WhatsApp share, story export | `DiscoveryStoryExporter.kt` | — | Not ported |
| G12 | Crash handler / logs / diagnostics | `ObsidianCrashHandler.kt`, `AppDiagnosticManager.kt` (760), `ObsidianLog.kt` | `logger.ts` (file + console), `docs` | Simplified |
| G13 | Help/supporters overlay | `features/supporters/SupportDeveloperOverlay.kt` | — | Not ported |
| G14 | Deep links / intent filters (audio file open, MEDIA_PLAY_FROM_SEARCH) | `AndroidManifest.xml` | single instance, no file open handler | Not ported |

## H. UI / Windows shell

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| H1 | Design tokens (colors, 8 fonts) | `theme/Color.kt`, `res/ffont/*` | `src/renderer/src/index.css` + `assets/fonts/*` | Ported |
| H2 | Dark / Light / Follow system | `AppThemeMode`, `ProfileScreen.kt` | `appearance_theme_mode` + `[data-theme]` CSS | Ported |
| H3 | Full player overlay, mini player, queue drawer | `UnifiedPlayerOverlay.kt`, `BottomNavigationBar.kt` | `FullPlayer.tsx`, `NowPlayingBar.tsx`, `QueuePanel.tsx` | Ported (layout adapted for desktop) |
| H4 | Bottom navigation (Home/Search/Library/Profile) | `MainActivity.kt` | `Sidebar.tsx` (Home, Search, Library, History, Equalizer, Sources, Profile) | Adapted |
| H5 | Player animations (morph, shatter/sketch transitions, fluid warp background, animated mesh) | `features/player/fluid/*`, `core/components/ShatterArtworkTransition.kt`, `SketchArtworkTransition.kt` | blurred artwork backdrop, Motion page transitions, word-level lyric animation; no shatter/sketch transitions or fluid warp canvas | Simplified |
| H6 | Glass / blur surfaces | Haze | CSS `backdrop-filter` glass | Adapted |
| H7 | Artwork-based dynamic colors | `core/artwork/*` (ArtworkContourExtractor 790, ArtworkRepository 402, MotionArtistArt 439) | artwork image + gradient overlays (no color extraction) | Simplified |
| H8 | Splash + onboarding | `SplashScreen.kt`, `OnboardingScreen.kt` | first-run welcome card on Home | Simplified |
| H9 | Audio pipeline dialog | `features/player/AudioPipelineDialog.kt` (548) | FullPlayer quality chip → "Audio pipeline" modal | Ported |
| H10 | Custom title bar / window controls | n/a (Android) | `TitleBar.tsx` with minimize/maximize/close | Added |
| H11 | System tray | n/a | `windows/tray.ts` + `Tray` menu | Added |
| H12 | Media keys | n/a | `windows/mediaKeys.ts` (global shortcuts) | Added |
| H13 | Taskbar thumbnail buttons | n/a | `setThumbarButtons` in `windows/mainWindow.ts` | Added |
| H14 | Close to tray / notifications toggle | n/a | `close_to_tray`, `show_os_notifications` settings | Added |
| H15 | Keyboard shortcuts | n/a | `App.tsx` (Space, arrows, N/P/L/F) | Added |
| H16 | Context menus on tracks (right-click + ⋯ menu) | `TrackActionRow.kt`, `PlayerScreen.kt` | `TrackRow.tsx` with Radix ContextMenu + DropdownMenu | Added/Adapted |
| H17 | Provider pill | `LyricsProviderPill.kt` | `LyricsPanel.tsx` | Ported |
| H18 | Accessibility (content descriptions) | throughout | `aria-label`s, Radix primitives | Adapted |

## I. Settings (91 keys in `SettingsMap`)

All keys use the Android SharedPreferences names where an equivalent exists (`src/shared/settings.ts`).
Ported: theme mode, reduced effects, immersive mode, audio quality (wifi/cellular), Dolby Atmos, bit-perfect,
crossfade on/off + duration, AutoMix flag, skip silence, spatial audio, 8D (speed/depth), reverb (preset, room,
damping, mix), download quality/folder/Wi-Fi-only flag, synced lyrics, lyrics blur, prioritize syllable sync,
lyrics sources, lyrics source order, translation language, lyrics style, JioSaavn enabled, addon sources JSON,
Monochrome focus quality/session token/expiry, Spotify sp_dc token, all 39 DSP keys (master, band gains, presets,
custom presets, preamp/post gain, analog bass, tube warmth, mobile bass, exciter, device tier, crossfeed, SBC,
loudness, PEQ, hi-res, HDR, DBFB, surround), plus desktop-only close-to-tray, notifications, onboarding,
local folders, window bounds, playlist sort map.

## J. Performance, reliability & security

| # | Capability | Android evidence | Windows implementation | Status |
|---|---|---|---|---|
| J1 | Custom DNS (IPv4-first, DoH fallback) | `core/network/NetworkModule.kt` `ObsidianDns` (34-190) | `src/main/network/ObsidianDns.ts`: IPv4-first ordering, 5 min fresh cache + 15 min stale fallback, in-flight dedupe, 5 s negative cooldown, DoH fallback (1.1.1.1 / 1.0.0.1 / 8.8.8.8 JSON API), loopback sinkhole detection; patched into `dns.lookup` / `dns.promises.lookup` for the whole main process plus `dns.setDefaultResultOrder('ipv4first')`. Unit tests in `tests/unit/obsidianDns.test.ts` | Ported |
| J2 | Chunked bounded range reads for CDNs | `core/playback/ChunkedDataSource.kt` (439) | StreamProxy forwards client ranges; yt-dlp/youtubei URLs support full ranges | Adapted |
| J3 | Retry/backoff/cooldowns | `SourceResolver`, `AddonClient`, `JioSaavnService`, `StreamHealthProber` | `SourceResolver.ts`, `AddonClient.ts`, `JioSaavnService.ts`, `YouTubeStreamResolver.ts` | Ported |
| J4 | Sandboxed renderer | Android app sandbox | `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, CSP in `index.html`, allow-listed IPC channels in `preload/index.ts`, `will-navigate`/`setWindowOpenHandler` guards | Added |
| J5 | Local-only stream proxy with random token | n/a | `StreamProxy.ts` binds `127.0.0.1` random port, 24-byte random tokens | Added |
| J6 | Log file | `ObsidianLog.kt` | `logs/obsidian.log` in userData | Ported |
| J7 | Crash handler | `ObsidianCrashHandler.kt` | Electron default + `logger.ts` | Simplified |

## K. Remaining not-ported items (summary)

Everything that can meaningfully exist on Windows is implemented. What remains:

1. **Android-only surfaces with no Windows equivalent**: home-screen widgets, Android Auto, lock-screen/notification shade controls, Instagram story share intent, APK self-update, haptics, storage-permission flows, battery-optimisation prompt, Android speech voice search, Android intent filters beyond `obsidian://` + file associations. Windows equivalents already present: tray, media keys, taskbar thumbnail buttons, notifications, Media Session API, Jump List, `obsidian://` deep links, audio file associations, electron-updater auto-update, story card PNG export.
2. **Spotify Canvas live lookup** is implemented but needs a real Spotify login (`sp_dc` cookie) and Spotify's web-player token; not automatable here.
3. **Monochrome verification** depends on Cloudflare Turnstile (may ask to click "Verify you are human").
4. The Android app's **fluid/kinetic canvas-rendered lyric effects** are reproduced as DOM/CSS animations (word-level karaoke, four styles), not the original canvas shaders.

Not yet implemented from the last report and now done in the final wave: SBC DSP stage, output PCM mode UI, custom DNS, Wi-Fi-only download enforcement, first-run self-reliance bootstrap, data storage manager, uninstall data-removal option, optional Google sign-in dialog, design system (`design.md`).

## N. Self-reliance, data lifecycle and Windows packaging

| # | Capability | Windows implementation | Status |
|---|---|---|---|
| N1 | First-run bootstrap ("generate and save data automatically") | `src/main/bootstrap/firstRunBootstrap.ts`: creates `artwork/`, `covers/`, `tmp/`, download dir; seeds the **Liked Songs** playlist and the **Downloads** download folder; auto-detects `%USERPROFILE%\Music` (skipping the downloads folder) and adds it as a local folder when it contains audio; records `bootstrap_version`. Background warm-up: incremental local scan, YouTube Music home cache prefetch (Home works offline after the first run), Monochrome session renewal, YouTube Music library auto-sync when signed in and last sync is > 24 h old, periodic Monochrome renewal check every 10 min. Tested in `tests/e2e/firstRun.spec.ts` | Ported/Added |
| N2 | Defaults that work without setup | YouTube Music on; JioSaavn **enabled by default** (320 kbps AAC substitution); Native Lossless available after one verification; Lossless quality; crossfade on; Wi-Fi-only downloads on; queue checkpoint persisted | Added |
| N3 | Sign-in is optional | Google sign-in lives in the Account dialog (`AccountDialog.tsx`): "Sign in with Google" + "Continue without an account". Nothing in the app requires an account; anonymous YouTube Music works | Ported |
| N4 | Saved sessions survive restarts | `youtube-session.json` + `persist:youtube-login` cookies; `persist:spotify-canvas` session; SQLite/prefs in userData | Ported |
| N5 | Data & storage manager | `src/main/data/DataManagement.ts` + `components/StorageManager.tsx`: size breakdown (database, artwork, covers, cache, logs, downloads), library counts, open data folder, **Clear cache** (lyrics/stream cache rows, artwork reset + rescan, tmp, Chromium HTTP cache), **Remove all app data** (DB rows, Electron storage, settings, YouTube session, artwork/covers/tmp/logs, optionally downloads; relaunches). Tested in `tests/e2e/dataManagement.spec.ts` | Added |
| N6 | Uninstall option to remove all data | `build/installer.nsh` (`nsis.include`): on interactive uninstall asks "Remove Obsidian Music app data?" (`%APPDATA%\Obsidian Music`) and "Also delete downloaded music?" (`%USERPROFILE%\Music\Obsidian`); defaults to No; skipped during auto-update (`--updated`) and silent uninstall. Tested in `tests/unit/uninstallScript.test.ts` | Added |
| N7 | Auto-update | `electron-updater` with electron-builder GitHub `publish` config (`RavaniRoshan/obsidian-music-windows`); checks 6 s after startup, shows a banner while downloading and a "Restart & install" button; Profile shows update status; `.github/workflows/release.yml` builds and publishes | Added |
| N8 | Deep links, file associations, Jump List | `obsidian://play?v=…`, `obsidian://search?q=…`, `obsidian://library`, `obsidian://discover`, audio file associations, Jump List tasks; queued until the renderer is ready (`src/main/windows/deepLinks.ts`). Tested in `keyboardDeepLinks.spec.ts` + `deepLinks.test.ts` | Added |
| N9 | Release engineering | `.github/workflows/ci.yml` (typecheck, lint, unit tests, build, E2E) and `release.yml` (tag-triggered build + GitHub Release assets); `electronDist` uses the local Electron distribution | Added |
| N10 | Design system | `design.md` ("Obsidian Glass", inspired by Spotify + YouTube Music); tokens in `src/renderer/src/index.css`; Radix UI components in `components/ui.tsx` | Added |

## L. YouTube account (sign in once, like YouTube Music)
- Sign in: Profile & Settings → Account → "Sign in with YouTube" opens `https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F` in an embedded window (clean Chrome UA, persistent `persist:youtube-login` session).
- When the window reaches `https://music.youtube.com` with a `SAPISID` cookie and `ytcfg` reports `LOGGED_IN`, the app builds the cookie header, calls `POST https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false` with the WEB_REMIX client and a `SAPISIDHASH` Authorization header, reads name/email/avatar from `activeAccountHeaderRenderer`, and saves the session to `%APPDATA%\Obsidian Music\youtube-session.json`.
- Every YouTube Music request afterwards (home shelves, search, artist/album/playlist, lyrics, up-next, stream info) runs inside a `youtubei.js` session created with that cookie, so it is your personal YouTube Music profile: personalized Home, Liked Songs and playlists.
- Immediately after sign-in the app syncs your Liked Songs and all your YouTube Music playlists into the library (same as Android's `syncAllAfterLogin`), and the "YouTube Music library" button in Library / "Sync library" in Profile re-runs it.
- Sign out removes the session file and clears the login window's cookies.

## M. Known issues / follow-ups

- **Monochrome verification**: Cloudflare Turnstile sometimes completes silently (hidden window) and sometimes requires clicking "Verify you are human"; in automated runs the click was rejected by Turnstile. The app opens a verification window when the silent check needs interaction.
- **YouTube extraction**: depends on `yt-dlp.exe` (bundled, 2026.12.12). If YouTube changes, updating `tools/yt-dlp.exe` (and `resources/bin/yt-dlp.exe` in packaged builds) is enough.
