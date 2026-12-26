# Feature parity: Android Obsidian Music → Windows port

Legend: **Ported** (same behaviour), **Adapted** (Windows equivalent), **Simplified** (subset of behaviour),
**Not ported** (with reason). Every "Ported" item has a matching Windows file and, where possible, a test.

> **Final wave update:** the exhaustive H2H map is in [FEATURE_MAP_FULL.md](FEATURE_MAP_FULL.md).
> Added after the first wave: YouTube account sign-in (embedded Google login, SAPISIDHASH account menu, cookie-backed youtubei.js session) and YouTube Music library sync (Liked Songs + all user playlists); Spotify Canvas video artwork (connect window, token harvest, canvas lookup, video in the full player); AutoMix equal-power transitions (TrackAnalyzer/AutomixPlanner/TransitionPolicy port); HLS/DASH playback via ffmpeg transcode; Dolby Atmos (E-AC-3) playback; offline-first download playback; radio continuation for SEARCH/HOME_FEED/SINGLE_TRACK and PLAYLIST/REMOTE_PLAYLIST; 16-band parametric EQ, DBFB, Hi-Res mode, device profiles, Surround+, Crossfeed, Tube Warmth, HDR Dynamics, Loudness contour, Pultec boost/cut/center frequency; 0.5×–2× playback speed; four lyrics styles with word-level karaoke animation; Discovery reel with best-part detection, lyric previews and story-card PNG export; playlist sorting, custom playlist covers, favorite artists; multi-link imports; Radix UI + Motion UI primitives; obsidian:// deep links, audio file associations, Windows Jump List, launch-at-login, auto-update via electron-updater, Media Session API, crash logging and IPC validation; GitHub Actions CI and release workflows.

## Screens & navigation

| Android | Windows | Status | Windows file / test |
|---|---|---|---|
| Splash screen + onboarding flow | first-run welcome card on Home (`onboarding_complete`) | Simplified | `pages/HomePage.tsx`, `shellIntegration.spec.ts` |
| Home: YouTube Music shelves, category chips, recently played, downloaded playlists, offline handling | YouTube Music shelves with caching in `home_shelves`/`home_tracks`, chips → catalogue search, Recently played, Downloaded Playlists, Local library | Ported | `pages/HomePage.tsx`, `yt:home` in `ipc/register.ts`, `home.spec.ts` |
| Search: query, filters All/Songs/Videos/Albums/Artists/Playlists, top match, sections, search history, recently opened | Same filters and sections, Top match card (scored client-side from song results), suggestions, recent queries, recently opened tracks | Ported (ranking simplified) | `pages/SearchPage.tsx`, `youtube.spec.ts` |
| Search: voice search | — | Not ported | Android `SpeechRecognizer` has no desktop equivalent |
| Category page (moods & genres) | home chips perform a catalogue search | Simplified | `SearchPage.tsx` (`pendingSearchQuery`) |
| Artist page | Header, Popular shelf, carousels → album/artist/playlist | Ported | `pages/ArtistPage.tsx`, `youtube.spec.ts` |
| Album page | Header, Play / Shuffle / Queue, track list | Ported | `pages/AlbumPage.tsx`, `youtube.spec.ts` |
| Remote playlist page | Header, Play / Shuffle / Queue, Save to library, track list | Ported | `pages/RemotePlaylistPage.tsx`, `youtube.spec.ts` |
| Library: online playlists, local folder playlists, download folders, active downloads, create playlist, import Spotify / YouTube / local folder | Same plus drag & drop import | Ported | `pages/LibraryPage.tsx`, `components/LibraryImportBar.tsx`, `library.spec.ts` |
| Liked Songs | Same | Ported | `pages/LikedSongsPage.tsx`, `localPlayback.spec.ts` |
| Playlist detail: play, shuffle, queue, rename, delete, remove tracks, download | Same + per-track download into the playlist's download folder | Ported | `pages/PlaylistPage.tsx`, `library.spec.ts` |
| History | List, Play all, Clear | Ported | `pages/HistoryPage.tsx`, `localPlayback.spec.ts` |
| Full player overlay: artwork, title/artist/album, seek, transport, shuffle, repeat, like, download, add to playlist, queue, sleep timer | Same, plus "Audio pipeline" diagnostics modal and lyrics panel | Ported | `components/FullPlayer.tsx`, `equalizer.spec.ts` |
| Queue drawer | Queue panel with jump, reorder up/down, remove | Ported | `components/QueuePanel.tsx`, `queue.spec.ts` |
| Mini player / bottom dock | Bottom now-playing bar + sidebar | Adapted | `components/NowPlayingBar.tsx` |
| Profile & Settings | Most settings (see Settings below) | Ported | `pages/ProfilePage.tsx` |
| Equalizer screen | 15-band EQ, presets, custom presets, bass, 8D, reverb, spatial, crossfeed, exciter, pre/post gain, skip silence | Ported (subset of DSP effects) | `pages/EqualizerPage.tsx`, `dspPresets.test.ts`, `equalizer.spec.ts` |
| Sources screen | Ranked source list, add/identify, enable/disable, reorder, remove, health checks, Monochrome focus quality + session verify | Ported | `pages/SourcesPage.tsx`, `sources.spec.ts` |
| About / Check update | About text, GitHub release check | Adapted | `ProfilePage.tsx`, `app:checkUpdate`, `shellIntegration.spec.ts` |
| Discovery reel (vertical recommendations, story export) | — | Not ported | Depends on Android share intents |
| Android widgets (5) | — (tray + taskbar buttons instead) | Replaced | `windows/tray.ts`, `windows/mainWindow.ts` |
| Android Auto / media browsing | — | Not ported | Android-only |
| Notification / lock-screen controls | tray menu, media keys, taskbar thumbar buttons, OS notifications on track change | Replaced | `windows/mediaKeys.ts`, `windows/tray.ts`, `shellIntegration.spec.ts` |
| Instagram Stories/Reels sharing | — | Not ported | Android-only |

## Playback

| Android | Windows | Status | Evidence |
|---|---|---|---|
| Local files (mp3, m4a, flac, ogg, opus, wav, aac, webm) | Same extensions via `music-metadata` + `<audio>` | Ported | `LocalScanner.ts`, `localScanner.test.ts`, `localPlayback.spec.ts` |
| MediaStore scan / folder import / document tree | Folder picker + recursive scan + drag & drop | Adapted | `library:pickFolder`, `library:importDropped` |
| YouTube playback (InnerTube + PoToken + NewPipe fallback) | `youtubei.js` catalogue + `yt-dlp.exe` sidecar for stream URLs, with range-probed fallback clients | Replaced/Adapted | `YouTubeStreamResolver.ts`, `youtube.spec.ts`, live tests |
| Monochrome "Native Lossless" | Same API, session via Turnstile challenge window, tier chains, FLAC STREAMINFO parsing | Ported | `MonochromeSource.ts`, `MonochromeSessionManager.ts`, `monochrome.test.ts` |
| JioSaavn | Same API + DES decrypt + 320 rewrite | Ported | `JioSaavnService.ts`, `JioSaavnSource.ts`, `jiosaavn.test.ts`, live tests |
| Addon servers (REST / OpenSubsonic / Jellyfin) | Same protocols, manifest probing, search/stream, settings mapping | Ported | `addon/*.ts`, `addon.test.ts`, `addonClient.test.ts`, `sources.spec.ts` |
| Quality ladder (STANDARD/HIGH/LOSSLESS/HI_RES) + rank race + substitution | Same tiers, 1.5 s higher-rank grace, 10 s per-source budget, quality label in the UI | Ported | `QualityTier.ts`, `SourceResolver.ts`, `qualityTier.test.ts`, `sourceResolution.test.ts` |
| Background quality upgrade / manual upgrade / revert | Best-source resolution up front (direct source gate equivalent); no mid-song upgrade button | Simplified | `SourceResolver.ts` |
| Queue identity (`QueueContext`), bounded/radio source types | Same source types and bounded rules | Ported | `shared/queue.ts`, `queue.test.ts` |
| Deterministic shuffle cycle, no-repeat per cycle | Same seeded Fisher–Yates per cycle, rotated to the selected track | Ported | `shared/queue.ts`, `queue.spec.ts` |
| Repeat off / all / one | Same | Ported | `playerStore.ts`, `queue.spec.ts` |
| Crossfade (dual player) | Dual `<audio>` elements with linear volume crossfade, configurable 1–12 s | Ported (simplified curve) | `PlayerEngine.ts`, `playerStore.ts`, `queue.spec.ts` |
| AutoMix (beat detection) | crossfade only; the setting is stored but has no extra effect | Not ported | `TransitionPlanner.kt` (1,229 lines) not ported |
| Sleep timer (duration / end of track) | Same | Ported | `playerStore.ts`, `queue.spec.ts` |
| Skip silence (ExoPlayer) | Analyser RMS based | Simplified | `DspChain.ts` |
| Playback speed | — | Not ported | no UI |
| History after 20 s of playback | Same threshold | Ported | `playerStore.ts` |
| Playback checkpoint / restore | Queue, index, position, shuffle, repeat, source type saved in localStorage | Ported | `playerStore.ts`, `localPlayback.spec.ts` |
| HLS / DASH streams | not supported by Chromium; such streams are skipped | Not ported | `addon/AddonSource.ts`, `SourceResolver.ts` |
| Audio cache / preloading | Stream URL cache (4 h) only | Simplified | `YouTubeStreamResolver.ts` |
| Custom DNS (IPv4-first + DoH) | OS DNS | Not ported | Windows resolver |

## Lyrics

| Android | Windows | Status | Evidence |
|---|---|---|---|
| 16 providers (LrcRed, BiniLyrics, BetterLyrics, BetterLyrics Portato, PaxSenix ×3, LyricsPlus, Unison, YouTube captions, YouTube Music, Megalobiz, KuGou, LRCLIB, Musixmatch, Genius) | All 16 implemented | Ported | `lyrics/providers.ts`, `lyrics.live.test.ts` |
| LRC, Enhanced LRC, TTML (word timings, `x-bg`), karaoke/KRC, provider JSON envelopes | Same parsers | Ported | `lyrics/parsers.ts`, `lyrics.test.ts` |
| Provider order + enabled set + syllable-sync preference | Same (`lyrics_source_order`, `lyrics_sources`, `prioritize_syllable_sync`) | Ported | `lyrics/repository.ts`, `ProfilePage.tsx` |
| ISRC identification through BiniLyrics | Same (2.5 s timeout, 100-entry cache) | Ported | `lyrics/repository.ts` |
| Background vocals extraction | Trailing bracket → following background line | Ported | `shared/lyricsModels.ts`, `lyrics.test.ts` |
| Translation via Google Translate (133 languages) | Same batching, sentinel markers, 2 parallel requests | Ported | `lyrics/translation.ts`, `lyrics.test.ts`, live tests |
| Lyrics visual styles (Dynamic, Classic, Obsidian Style, Kinetic, Timeline) | One synced style with word/line sweep, blur, translation line | Simplified | `components/LyricsPanel.tsx` |
| Provider pill / source picker / per-provider state | Same | Ported | `components/LyricsPanel.tsx` |
| Sidecar `.lrc` for local files | Same (`LOCAL` provider) | Ported | `lyrics/repository.ts`, `lyrics.spec.ts` |
| Lyrics cache | `lyrics_cache` table + memory LRU | Ported | `lyrics/repository.ts` |
| Lyrics in downloads (USLT / LYRICS tags) | TagWriter supports the `lyrics` field, but DownloadManager does not fetch lyrics at download time | Simplified | `downloads/TagWriter.ts` |
| Lyrics style setting | setting kept but not used | Not ported | `lyrics_style` |

## Downloads & imports

| Android | Windows | Status | Evidence |
|---|---|---|---|
| Download quality: Standard / High / Lossless / Native Lossless | Same | Ported | `DownloadManager.ts`, `downloadManager.test.ts` |
| Download from track / playlist / liked songs into download folders | Same (3 concurrent workers) | Ported | `DownloadManager.ts`, `library.spec.ts` |
| Embed tags + cover into FLAC, MP3, MP4/M4A, OGG, WebM→Ogg remux | ffmpeg `-c copy` + metadata + attached picture, explicit muxers | Ported (via ffmpeg) | `TagWriter.ts`, `tagWriter.test.ts` |
| File naming `Title - Artist.ext` (120 char cap) | Same | Ported | `DownloadManager.ts`, `downloadManager.test.ts` |
| Artwork cache | `<downloads>/artwork/<id>.<ext>` + `<userData>/artwork/<id>.<ext>` for local files | Ported | `DownloadManager.ts`, `LocalScanner.ts` |
| Download folder location setting | `download_directory` setting + folder picker (default `%USERPROFILE%\Music\Obsidian`) | Ported | `ProfilePage.tsx` |
| Wi-Fi-only downloads | setting kept but not enforced | Not ported | no metered network signal in Electron |
| Import local folder → playlist | Same | Ported | `library:importFolderAsPlaylist`, `localPlayback.spec.ts` |
| Import YouTube playlist / album / track link | Playlists/albums become a playlist; single tracks open the "Add to playlist" dialog | Ported | `imports/YouTubeImporter.ts`, `imports.live.test.ts` |
| Import Spotify playlist / album / track link (anonymous, no token) | Same scraper + GraphQL paging, matched to YouTube Music | Ported | `imports/SpotifyScraper.ts`, `imports/SpotifyImporter.ts`, `importParsers.test.ts`, `imports.live.test.ts` |
| Export / Import JSON backup (v1, Android-compatible) | Same schema, round-trip tested | Ported | `imports/BackupManager.ts`, `backup.test.ts` |
| Drag & drop audio files / folders | Same | Ported | `App.tsx` (`onDrop`), `library:importDropped` |
| Download progress / cancel | Active downloads panel with progress + cancel | Ported | `stores/downloadStore.ts`, `ActiveDownloads.tsx` |
| Offline-first playback of downloads | Completed downloads are served from disk (`sourceName = "Downloaded file"`) before any source lookup | Ported | `playback/StreamResolver.ts`, `tests/unit/downloadManager.test.ts` |
| Radio continuation for continuous sessions | Appends YouTube Music up-next tracks when a SEARCH / HOME_FEED / SINGLE_TRACK queue ends | Ported | `sources/youtube/YouTubeMusicClient.ts` `getUpNextTracks`, `stores/playerStore.ts`, `tests/e2e/radio.spec.ts` |

## Audio processing

| Android | Windows | Status | Evidence |
|---|---|---|---|
| 15-band EQ, 15 frequencies, 8 presets (+ custom presets) | Same frequencies, presets and custom presets | Ported | `audio/dspPresets.ts`, `dspPresets.test.ts`, `equalizer.spec.ts` |
| Pre/post gain, headroom | Pre-gain and post-gain sliders, limiter | Ported | `DspChain.ts` |
| Bit-perfect mode bypass | Same (all nodes neutralized) | Adapted | `dspPresets.ts`, `equalizer.spec.ts` |
| Bass boost (Analog Bass / Pultec, Mobile Bass, DBFB) | One low-shelf bass boost driven by the Analog Bass drive + Pultec frequency index | Simplified | `dspPresets.ts` |
| 8D audio (speed 0.05–0.35 Hz, depth 0.2–1.0) | Same constants, StereoPanner LFO | Ported | `DspChain.ts`, `dspPresets.test.ts`, `equalizer.spec.ts` |
| Stereo reverb (Studio/Room/Hall/Arena/Church/Custom + sliders) | Same presets and sliders via ConvolverNode with generated impulse responses | Ported | `DspChain.ts`, `dspPresets.ts`, `equalizer.spec.ts` |
| Spatial Audio | Right-channel Haas delay | Simplified | `DspChain.ts` |
| Crossfeed | Stereo blend setting | Simplified | `dspPresets.ts` |
| Harmonic Exciter | Tanh waveshaper | Simplified | `DspChain.ts` |
| Tube Warmth, Surround+, SBC, HDR dynamics, Loudness contour, PEQ, earbud/device profiles | — | Not ported | settings kept in `SettingsMap`, no UI/effect |
| Output PCM mode 16-bit / 32-bit float | setting kept; Web Audio is 32-bit float internally | Not ported | `DspChain.ts` |
| Dolby Atmos (E-AC-3 JOC) | Requested from sources; played via ffmpeg → WAV transcode in the stream proxy; downloads fall back to YouTube audio | Ported (transcoded) | `stream/StreamProxy.ts` `serveTranscode`, `playback/StreamResolver.ts`, `tests/unit/atmosTranscode.test.ts`, `tests/e2e/atmos.spec.ts` |

## Settings

Ported keys (same names as the Android SharedPreferences keys, stored in `settings.json`): `appearance_theme_mode`,
`reduced_effects`, `immersive_mode_enabled`, `audio_quality_wifi`, `audio_quality_cellular`, `dolby_atmos`,
`bit_perfect_mode`, `crossfade_enabled`, `crossfade_duration`, `automix_enabled`, `skip_silence_enabled`,
`spatial_audio_enabled`, `audio_8d_enabled`, `audio_8d_speed_hz`, `audio_8d_depth`, `audio_reverb_enabled`,
`audio_reverb_preset`, `audio_reverb_room`, `audio_reverb_damping`, `audio_reverb_mix`, `download_quality`,
`download_wifi_only`, `download_directory`, `synced_lyrics`, `lyrics_blur`, `prioritize_syllable_sync`,
`lyrics_sources`, `lyrics_source_order`, `translation_language`, `lyrics_style`, `jiosaavn_enabled`,
`addon_sources_json`, `monochrome_focus_quality`, `monochrome_session_token`, `monochrome_session_expires_sec`,
`spotify_spdc_token`, all `master_enabled`/`band_gains`/`selected_preset`/`saved_custom_presets`/`pre_gain`/`post_gain`/
`analog_bass_*`/`crossfeed_*`/`harmonic_exciter_*`/`loudness_*`/`peq_*`/`device_quality_tier`/... DSP keys,
plus desktop-only `close_to_tray`, `show_os_notifications`, `onboarding_complete`, `local_folders`, `window_bounds`.

## Windows additions not in the Android app

- Custom frameless window chrome with app menu in the sidebar, persistent window bounds.
- Keyboard shortcuts: `Space` play/pause, `←/→` seek 5 s (`Shift` 30 s), `↑/↓` volume, `N` next, `P` previous, `L` like, `F` toggle full player.
- Audio pipeline diagnostics modal (codec/bitrate/sample rate/bit depth/source/upstream host).
- Drag & drop import of audio files and folders.
- Global media keys and taskbar thumbnail buttons.
- Tray menu with now-playing tooltip.
- JSON backup export/import picker inside the app.
