# Changelog

All notable changes to Obsidian Music for Windows.

## [3.7.2] — 2026-12-26

- Show Windows release notes when checking for updates.
- Report FFmpeg startup and decoding failures to the player instead of serving empty audio.
- Verify the Windows installer and test the packaged player against local fixtures before publishing. Attach SHA-256 checksums to the release.
- Update affected build and updater dependencies and keep the marketing site out of the desktop package.

## [3.7.1] — 2026-12-26

### Fixed
- The YouTube Music search-suggestions IPC now times out after 10 seconds and returns an empty suggestion list instead of hanging when YouTube's suggestion endpoint stalls.
- Playwright live E2E tests retry once (`retries: 1` when `OBSIDIAN_SKIP_LIVE_E2E` is not set); CI still uses zero retries and skips live-network specs.

### Added (website & documentation)
- **Marketing website redesign** (`website/`): inspired by the "Deezer Light Pulse" design spec (deep violet surface `#0f0d13`, vivid purple `#a238ff`, oversized editorial typography) and the editorial layout of https://www.f13.com/ (centered hairline nav, plus-mark grid, numbered sections, generous whitespace). Includes a changelog section, release information (asset table, release facts, all releases), download details with sizes and SHA-256 hashes, 14 feature cards, 10 real app screenshots with lightbox, and a 9-item FAQ.
- `design.md` restructured into a YAML design-spec format (version, name, description, colors, typography, rounded, spacing, components) plus prose (Overview, Colors, Typography, Layout, Elevation & Depth, Shapes, Components, Motion, Collapsible sidebar, Marketing website, Interaction patterns, Accessibility, Performance, Do's and Don'ts, Implementation map, External guidance).
- `AGENTS.md` (agent.md): full onboarding guide for a fresh agent — repo map, architecture, data locations, settings, commands, tests, hard-won gotchas, release process, feature status and improvement ideas.
- `tests/site/test_site.py` + `tests/site/run_site_test.py` (`npm run test:site`, Python Playwright, 34 checks) including changelog/release/hash/download-link assertions.

### Verified
- Full E2E suite: **30 tests passed** (including the packaged exe, the collapsible sidebar, animations, first-run bootstrap, data management, HLS, Dolby Atmos, AutoMix, Discover and Discovery reel).
- Unit tests: 395 passed (33 files); live network tests: 23 passed (4 files); website: 34 checks passed.
- CI and Release GitHub Actions workflows passed on the v3.7.0 push.

## [3.7.0] — 2026-12-26

### Added
- **Collapsible sidebar** (Spotify Web style): a collapse button in the sidebar header (and `Ctrl+B`) animates the sidebar between the full 228 px view and a 68 px icon rail. The collapsed rail keeps every navigation button (with Radix tooltips on the right) and the account avatar, hides text labels and the library stats card, and the collapsed state is saved in settings (`sidebar_collapsed`) and restored on the next launch.
- `design.md` section documenting the sidebar behaviour and the research source (Spotify's "Your Library" sidebar announcement).
- E2E test `tests/e2e/sidebar.spec.ts` (collapse/expand widths, labels hidden, accessible names kept, navigation from the rail, tooltip, Ctrl+B, persistence across restart).

### Changed
- Sidebar navigation buttons keep explicit `aria-label`s and `aria-current="page"` for the active item.
- `tests/e2e/youtube.spec.ts`: ignores transient upstream 5xx resource errors (YouTube rate limiting) when collecting console errors.

## [3.6.2] — 2026-12-26

### Fixed
- "Remove all app data" now cancels pending background warm-up tasks (YouTube Music home cache prefetch, YouTube Music library auto-sync, periodic Monochrome renewal) and waits for running ones to settle before deleting anything, so no data is rewritten after removal.
- `probeWithFfmpeg` falls back to parsing `ffmpeg -i` output when `ffprobe` is unavailable (the bundled ffmpeg-static binary has no ffprobe sibling; CI runners have no system ffprobe).
- CI: live-network E2E specs are skipped on GitHub runners with `OBSIDIAN_SKIP_LIVE_E2E=1` (YouTube blocks datacenter IPs); CI/release workflows ensure the bundled ffmpeg is installed; ESLint ignores the static website.

## [3.6.1] — 2026-12-26

### Fixed
- **JioSaavn inside Electron**: `des-ede3-ecb` is not available in Electron's BoringSSL while `des-ecb` is not available in Node 24's OpenSSL. Replaced the crypto call with a dependency-free pure-JavaScript DES-ECB implementation (`src/main/sources/jiosaavn/des.ts`), verified against the classic FIPS DES test vector and live in the Electron app (320 kbps AAC substitution works).
- The account dialog shows a toast when the sign-in window is closed or Google's sign-in page cannot be loaded.
- YouTube Music search retries an empty or failed filtered search once (live flakiness).

### Added
- **GitHub Pages website** (`website/`): feature showcase, real app screenshots, direct downloads with SHA-256 hashes, install steps and FAQ, deployed by `.github/workflows/pages.yml` to https://ravaniroshan.github.io/obsidian-music-windows/
- `scripts/capture-screenshots.mjs` regenerates the website screenshots from the running app.
- `tests/unit/des.test.ts` (pure DES test vector + round trips).

## [3.6.0] — 2026-12-26

Final wave: every remaining gap that can exist on Windows, self-reliant first-run data, data lifecycle, optional Google sign-in UI, custom DNS, SBC/PCM DSP, HLS/DASH, AutoMix, Spotify Canvas, Discovery reel, artist shows, playlist extras, auto-update, deep links and a design system.

### Added
- **Self-reliant first-run bootstrap** (`src/main/bootstrap/firstRunBootstrap.ts`): creates the data directories, the **Liked Songs** playlist and the **Downloads** folder; auto-detects `%USERPROFILE%\Music` when it contains audio and adds it as a local folder; records `bootstrap_version`. Background warm-up: incremental local scan, YouTube Music home cache prefetch, Native Lossless session renewal, YouTube Music library auto-sync (24 h), periodic Monochrome renewal check.
- **JioSaavn enabled by default** so 320 kbps substitution works without any setup.
- **Data & storage manager** (`DataManagement.ts`, `StorageManager.tsx`): storage breakdown and counts, open data folder, **Clear cache**, **Remove all app data** (including an optional download deletion) with confirmation.
- **Uninstall data removal option** (`build/installer.nsh`): asks whether to remove `%APPDATA%\Obsidian Music` and `%USERPROFILE%\Music\Obsidian`; skipped during auto-update and silent uninstall.
- **Account dialog** with optional Google sign-in ("Sign in with Google", "Continue without an account"), signed-in profile view, sync and sign-out.
- **Custom DNS** (`src/main/network/ObsidianDns.ts`): IPv4-first, fresh/stale caches, in-flight dedupe, negative cooldown, DoH fallback (1.1.1.1 / 1.0.0.1 / 8.8.8.8), loopback sinkhole detection; installed process-wide via `dns.lookup` / `dns.promises.lookup` + `dns.setDefaultResultOrder('ipv4first')`.
- **HLS and DASH playback** through the ffmpeg transcode proxy (including embedded `data:` manifests).
- **DSP extras**: 16-band parametric EQ, Surround+ (Off / Traditional / Front Stage / Ultra Wide), Crossfeed, Tube Warmth, HDR Dynamics (Pure / Restoration), Loudness contour with reference phon, DBFB (Off / Normal / High), Hi-Res mode, 6 device profiles + driver quality tier, Pultec analog bass boost / cut / center frequency, Bluetooth SBC conditioning (15-band curve, HF crest compressor, −1 dB headroom, Hi-Res air scaling), output precision setting.
- **AutoMix** equal-power transitions with the Android `TrackAnalyzer`/`AutomixPlanner`/`TransitionPolicy` port (cue, tempo match when beat grids agree, manual fallback time, dynamic analysis toggle).
- **Spotify Canvas** video artwork: embedded Spotify connect window, hidden web-player token harvest, client-token minting, pathfinder search + canvas query with REST / canvaz-cache fallbacks, video artwork in the full player.
- **Discovery reel**: vertical snap feed with best-part detection (YouTube "Most replayed" heatmap → lyric chorus → fallback), 3-line lyric preview, best-part playback, like/playlist/queue/download/artist, not interested, 1080×1920 story-card PNG export.
- **Artist shows** from Songkick (JSON-LD MusicEvent) on the artist page.
- **Radio continuation** for PLAYLIST and REMOTE_PLAYLIST sessions (in addition to SEARCH / HOME_FEED / SINGLE_TRACK / DISCOVER).
- **Playlist extras**: sorting (Default, Title A–Z/Z–A, Date added newest/oldest), custom cover from an image file, favorite artists collection.
- **Lyrics**: word-level karaoke animation (`[data-word-state]`), four styles (Dynamic, Classic, Kinetic, Timeline), translation, sidecar `.lrc`.
- **Playback speed** 0.5×–2×; **sleep timer** menu; expanded **Audio pipeline** diagnostics.
- **Auto-update** via `electron-updater` (GitHub Releases) with an update banner and "Restart & install".
- **Windows integration**: `obsidian://` deep links (`play`, `search`, `library`, `discover`, …), audio file associations, Jump List tasks (Search / Library / Discover), launch at login, Media Session API metadata/actions, crash and child-process logging, IPC payload validation.
- **CI and release workflows** (`.github/workflows/ci.yml`, `release.yml`); `design.md` ("Obsidian Glass" design system).
- **Discover** page (List + Reel views) driven by YouTube Music up-next.

### Changed
- UI primitives are now Radix UI based (Dialog, Switch, Tooltip, DropdownMenu, ContextMenu) with Motion page transitions, keyboard shortcuts and context menus.
- The app version is read from `package.json` (`app.getVersion()`).
- `electron-builder.yml` uses `electronDist: node_modules/electron/dist`, adds GitHub `publish`, `obsidian://` protocol, audio file associations and the custom NSIS uninstall include.
- The YouTube Music search client retries an empty/failed filtered search once.

### Fixed
- Queue panel was hidden behind the full player.
- `installObsidianFetch` logged before the userData path was applied, sending logs to the default AppData folder.
- E2E expectations for seeded playlists and the default JioSaavn state.

## [3.5.4] — 2026-12-26

First public Windows release. Desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) v3.5.4 (versionCode 18).

### Added
- **YouTube Music catalogue**: search (Songs / Videos / Albums / Artists / Playlists), typeahead suggestions, top match, home shelves (cached), artist / album / playlist pages, lyrics tab.
- **Playback from four source types** in Android priority order: Addon servers (REST manifest, OpenSubsonic, Jellyfin), Native Lossless (Monochrome), JioSaavn, YouTube Music. Quality ladder (Low / Medium / High / Lossless / Native Lossless), track matching, ranked source racing, fallbacks and cooldowns.
- **YouTube streaming** through a bundled `yt-dlp.exe` sidecar with range probing and a verified `youtubei.js` fallback.
- **Dolby Atmos (E-AC-3/AC-3/AC-4)** playback via an ffmpeg → WAV transcode path in the local stream proxy.
- **HLS / DASH** playback through the same ffmpeg transcode path.
- **YouTube account sign-in** (embedded Google login, SAPISIDHASH account menu, saved session) with personalized Home, and **YouTube Music library sync** (Liked Songs + all user playlists).
- **Local library**: folder scanning (mp3, m4a, flac, ogg, opus, wav, aac, webm), embedded artwork cache, drag & drop import, local playlists.
- **Browse pages**: Artist (with Songkick "Upcoming shows"), Album, Remote playlist.
- **Playlists**: create/rename/delete, custom cover, sorting (Default, Title A–Z/Z–A, Date added), Liked Songs, download folders, favorite artists.
- **Downloads** to disk with embedded tags and cover art (FLAC, MP3, M4A, Opus; ffmpeg); per-playlist download folders; offline-first playback of downloaded files.
- **Lyrics** from 16 providers with LRC / enhanced LRC / TTML / karaoke parsing, ISRC identification, word-level karaoke animation, four styles (Dynamic, Classic, Kinetic, Timeline), 133-language translation, sidecar `.lrc` support and caching.
- **DSP**: 15-band equalizer with 8 Android presets + custom presets, 16-band parametric EQ, pre/post gain, bass boost (Pultec boost/cut/frequency), DBFB, device/earbud profiles with driver quality tier, 8D audio, reverb presets, spatial audio, crossfeed, Surround+, tube warmth, harmonic exciter, HDR Dynamics, loudness contour, Hi-Res mode, skip silence, bit-perfect bypass.
- **Queue**: deterministic no-repeat shuffle cycles, repeat off/all/one, queue reorder/remove/jump, play next, add to queue, radio continuation (SEARCH / HOME_FEED / SINGLE_TRACK and after PLAYLIST / REMOTE_PLAYLIST).
- **Transitions**: crossfade (1–12 s) and AutoMix (equal-power, analysis-driven, tempo match when beat grids agree), sleep timer (duration or end of track), playback speed 0.5×–2×.
- **Discover**: recommendations from YouTube Music up-next, List and Reel views, best-part detection (heatmap / lyrics chorus / fallback), lyric previews, story-card PNG export.
- **Spotify Canvas** video artwork (connect Spotify, token harvest, canvas lookup, video in the full player).
- **Imports / exports**: YouTube playlist/album/song links, Spotify playlist/album/track links (multiple links per import), Android-compatible JSON backup export/import.
- **Windows shell**: system tray with now-playing tooltip and controls, global media keys, taskbar thumbnail buttons, OS notifications, close-to-tray, launch at login, custom title bar, keyboard shortcuts, `obsidian://` deep links, audio file associations, Windows Jump List, Media Session API, auto-update via electron-updater.
- **UI**: React 19 + Tailwind 4 + Radix UI primitives + Motion, Obsidian design tokens and fonts, dark/light/system themes.
- **Data**: SQLite database (Android Room v15 table names) via `node:sqlite`; `settings.json` with Android preference key names.
- **Docs**: reverse-engineering report, exhaustive H2H feature map, architecture, sources reference, verification evidence.

### Packaging
- `ObsidianMusic-3.5.4-x64.exe` (NSIS installer, per-user)
- `ObsidianMusic-3.5.4-portable.exe` (portable)
- Bundled `yt-dlp.exe` and `ffmpeg.exe` (ffmpeg-static).

### License
- GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
