# Verification evidence

Everything below was run on this machine (Windows, `C:\Users\shiva\Obsidian-Music-Desktop`)
on 2026-12-26. Commands are run from the project root.

## Static checks

| Check | Command | Result |
|---|---|---|
| TypeScript (main + preload + shared + renderer) | `npm run typecheck` | pass |
| ESLint | `npm run lint` | pass (0 problems) |
| Website UI (Python Playwright, desktop 1440×1000 + mobile 390×844) | `npm run test:site` | **ALL WEBSITE CHECKS PASSED** (34 checks: title, hero, nav links, plus-mark grid, 14 feature cards, 10 screenshot figures, all images loaded with width/height, v3.7.1 installer/portable/latest.yml links, installer + portable SHA-256 shown, 6 changelog entries, 6 releases, 4 release asset rows, release facts, changelog + releases sections, 9 FAQ items + toggle, lightbox open/close, no horizontal overflow, no console errors, mobile nav toggle, single-column mobile grids) |
| Installer / uninstaller | `npm run verify:installer` | **INSTALLER VERIFICATION PASSED** (silent install → files present → installed app reports the expected version → silent uninstall removes the exe) |

## Unit / integration tests (offline, no network)

Command: `npm run test` (Vitest, `tests/unit/**/*.test.ts`)

Result: **33 test files, 395 tests passed**.

| Suite | Tests | Covers |
|---|---:|---|
| `trackNormalizer.test.ts` | 6 | Port of Android `TrackNormalizerTest.kt` (title/artist/views normalization) |
| `trackMatcher.test.ts` | 27 | Port of Android `TrackMatcherTest.kt` (matching, versions, duration, scripts, ISRC) |
| `qualityTier.test.ts` | 13 | `qualityTierOf`, `isBetterQuality` monotonic rules, mime parsing, request mapping |
| `youtube.test.ts` | 19 | YouTube Music item normalization, home sections, top-result scoring, yt-dlp parsing, stale-URL detection |
| `settingsStore.test.ts` | 6 | Defaults, persistence, change events, reset, normalization |
| `streamProxy.test.ts` | 8 | Range parsing, local file serving, remote proxying with headers, 404/502, health |
| `atmosTranscode.test.ts` | 3 | E-AC-3 5.1 → WAV (RIFF/WAVE, 48 kHz, 2 ch, PCM data) and MP3 transcode through the proxy |
| `hlsTranscode.test.ts` | 2 | Real local HLS (.m3u8) and DASH (.mpd) streams decoded to WAV by ffmpeg |
| `database.test.ts` | 14 | Schema, playlist/local/download/history/search/home/cache repositories |
| `localScanner.test.ts` | 5 | Reads tags, art and durations from mp3/flac/opus/m4a/ogg fixtures; rescan skipping; folder removal |
| `monochrome.test.ts` | 16 | FLAC STREAMINFO, quality tiers/fallbacks, URL building, catalogue JSON, format inference, session helpers |
| `jiosaavn.test.ts` | 5 | DES decrypt, 320 rewrite, 45 s cooldown |
| `addon.test.ts` | 23 | REST/OpenSubsonic/Jellyfin manifests, detection, tier matching, track/stream parsing, envelopes |
| `addonClient.test.ts` | 8 | Real HTTP mock: REST addon identify/search/stream, `/stream?id=` fallback, OpenSubsonic, Jellyfin, AddonSource |
| `sourceResolution.test.ts` | 17 | Ranked source racing, grace window, validation gates, registry configs, active source lists |
| `queue.test.ts` | 11 | Seeded shuffle permutations, full-coverage cycles, session seeds, bounded/continuous types, radio continuation rules |
| `lyrics.test.ts` | 37 | TTML/enhanced LRC/karaoke/provider parsers (ported from `LyricsEngineTest.kt`), gaps, word runs, background vocals, translation batching, repository priority/cache/sidecar |
| `bestPart.test.ts` | 12 | Port of `BestPart.kt`: heatmap validation, trend-relative peak, chorus detection, lyric snapping, fallback, pick |
| `tagWriter.test.ts` | 8 | ffmpeg tagging mp3/flac/m4a, WebM→Opus fallback, ffprobe verification |
| `downloadManager.test.ts` | 13 | Full download from mock addon (file, tags, cover, DB, folder, events), idempotency, opus remux, cancel, playlist download, offline-first local playback, missing-file fallback |
| `backup.test.ts` | 3 | Export/import round trip, Android backup import, error cases |
| `importParsers.test.ts` | 13 | YouTube link parsing, Spotify target/embed/NextData parsing, token extraction |
| `playlists.test.ts` | 8 | Playlist sort port (SongSort), favorite-artist tag helpers, custom cover persistence |
| `dspPresets.test.ts` | 19 | Android EQ presets/bands/reverb/8D constants, dB/gain, `dspConfigFromSettings` (incl. PEQ/device/DBFB/Hi-Res/Pultec/loudness), impulse response, exciter/tube curves |
| `automix.test.ts` | 14 | Java hash, `synthesizeTrackAnalysis` port, equal-power curves, headroom, `mixRise`/`mixFall`, `planAutomixTransition` (manual / short / DJ_ASSISTED / BEATMATCHED / PLAIN) |
| `spotifyCanvas.test.ts` | 19 | Token payload parsing, canvas matching, pathfinder search URL/response, REST fallback, canvas response, hash lookup, appServerConfig, cookie header, canvaz protobuf, service guards |
| `deepLinks.test.ts` | 9 | `obsidian://` URL + jump list action + audio file parsing, request queue, IPC validators |
| `youtubeAccount.test.ts` | 18 | Cookie parsing (`hasApiSid`, `extractSapisid`), `SAPISIDHASH`, `parseAccountMenuJson`, ytcfg probe parsing, account persistence / expiry / sign-out, `collectMusicNodes` walker, `syncYouTubeLibrary` (liked songs + playlists + refresh, with a mocked YouTube Music client and real SQLite) |
| `artistShows.test.ts` | 8 | Songkick HTML artist matching, JSON-LD MusicEvent parsing, date badges/times, past/cancelled/other-artist filtering, malformed JSON |
| `obsidianDns.test.ts` | 19 | ObsidianDns port: public host check, IPv4-first ordering, DoH JSON parsing, literal parsing, fresh/stale caches, in-flight dedupe, DoH fallback + sinkhole detection, negative cooldown, family filter, `dns.lookup` callback interface |
| `networkCost.test.ts` | 6 | Windows WinRT network cost output parsing (Unrestricted/Fixed/Variable/roaming/limits/NoProfile/malformed) and PowerShell script |
| `uninstallScript.test.ts` | 3 | NSIS uninstall prompts (`build/installer.nsh`), `--updated` / silent guards, electron-builder `include` + `deleteAppDataOnUninstall: false` |
| `des.test.ts` | 3 | Pure-JS DES-ECB: FIPS test vector, PKCS#5 round trips, invalid input handling |

## Live network tests

Command: `npm run test:live` (Vitest, `tests/live/**/*.test.ts`, real services)

Result: **4 files, 23 tests** (22 passed, 1 conditional Monochrome lossless test skipped without a session token you can supply via `OBSIDIAN_MONOCHROME_TOKEN`).

- YouTube Music: search all filters, suggestions, home feed, artist, album, playlist, lyrics, up-next radio, yt-dlp stream with mid-file range.
- JioSaavn: search, DES decrypt, 320 kbps stream probe, and SourceResolver substituting JioSaavn for a YouTube track.
- Monochrome: catalogue search; listen without a session returns 401; optional lossless stream with `OBSIDIAN_MONOCHROME_TOKEN`.
- Lyrics: default provider race for "Big Dawgs" won by lrc.red (70 lines, word-synced), plus direct LRCLIB, LyricsPlus, BetterLyrics, BiniLyrics fetches, and Hindi translation.
- Imports: Spotify embed scrape, Spotify track → YouTube Music match, YouTube playlist import.
- Songkick artist shows: upcoming shows found (Charli xcx: 8 shows) and cached.

Note: these tests depend on third-party services and can flake under rate limiting (e.g. YouTube search returning empty for one filter, googlevideo transient 403s). The YouTube search client now retries an empty/failed filter search once, which addressed the only observed flake.

## End-to-end tests (Playwright + Electron)

Command: `npm run test:e2e` (real app process, production build, Electron 45.8.2)

Result: **30 tests passed** (including the packaged-app test when `dist/win-unpacked` exists). On GitHub Actions the live-network specs are skipped via `OBSIDIAN_SKIP_LIVE_E2E=1` (YouTube blocks datacenter IPs); CI runs the 18 offline/mock E2E tests.

| Spec | What it proves |
|---|---|
| `smoke.spec.ts` | App boots into the shell, sidebar/nav, Home, now-playing bar, `app:info` IPC |
| `localPlayback.spec.ts` | Folder scan via IPC, track list, play, pause/resume, like, next, full player, import folder as playlist, history, queue restore after restart |
| `account.spec.ts` (2 tests) | Signed-out state; "Sign in with YouTube" opens the embedded window on accounts.google.com with a Google sign-in page; closing it leaves the app signed out. With a saved `youtube-session.json` the app boots signed in (sidebar chip, Profile details, enabled "YouTube Music library" button) and Sign out removes the session file |
| `youtube.spec.ts` (2 tests) | Live YouTube Music search, top match, play audio through proxy, album/artist/playlist pages; typeahead suggestions and search history |
| `home.spec.ts` | Live YouTube Music home shelves, DB caching, playing a shelf track, chip → search |
| `sources.spec.ts` | Sources page: identify + add mock addon via UI, persisted config, JioSaavn toggle, Native Lossless quality selection; `stream:resolve` returns the addon stream; proxy serves range bytes; UI playback shows "Hi-Res Lossless · Mock Addon" |
| `library.spec.ts` | Download from a playlist track row via UI → file on disk with expected name, artwork, DB COMPLETED, download folder created, plays locally; Import YouTube dialog error handling; backup import via IPC |
| `libraryExtras.spec.ts` | Playlist sort (Title A–Z / Z–A), queue follows sorted order, favorite artists section and toggle |
| `lyrics.spec.ts` (2 tests) | Sidecar `.lrc` lyrics in the full player, provider pill "Local .lrc file", active line advances; word-synced LRC renders per-word spans with sung-word progression, Classic/ Kinetic style switching |
| `queue.spec.ts` (3 tests) | Shuffle full-cycle no-repeat + stop at end + repeat all wrapping; real crossfade (both elements playing with ramping volumes) then next track current; sleep timer duration pause and end-of-track stop |
| `automix.spec.ts` | AutoMix enabled with manual fallback time: both decks ramp with the equal-power curve (out² + in² = 1), transition completes, next track playing at rate 1 |
| `radio.spec.ts` | Live: a SEARCH session with one YouTube track appends 20 up-next tracks when it ends and keeps playing (queue 1 → 21, index 1) |
| `atmos.spec.ts` | Dolby Atmos (E-AC-3 JOC 5.1 448 kbps) from a mock addon plays through the ffmpeg WAV transcode proxy, with non-zero Web Audio RMS |
| `hls.spec.ts` | HLS (.m3u8) from a mock addon plays through the transcode proxy in Chromium |
| `equalizer.spec.ts` | Web Audio graph with 15 bands + 2 sources and non-zero RMS; bit-perfect banner; band +6 dB live AudioParam; Bass Boost preset gains; 8D LFO gain/frequency; reverb Hall; Surround+ / Crossfeed / Tube Warmth / HDR Dynamics / Loudness contour / Hi-Res / DBFB / device profile / Pultec cut / 16-band PEQ live values; bit-perfect neutralizes everything; audio pipeline modal; light/dark theme |
| `discover.spec.ts` | Discover page loads 25 recommendations from YouTube Music up-next and "Play all" starts playback with source type `DISCOVER` |
| `reel.spec.ts` | Discover → Reel: best-part chip loads, plays from the best part (position at best part), story card PNG rendered and saved, "Not interested" removes a card |
| `firstRun.spec.ts` | First run with no setup: Liked Songs + Downloads folder seeded, JioSaavn on, bootstrap version 2, data folders created, YouTube Music Home cache warmed, Sources page shows the built-in sources |
| `animations.spec.ts` | Page transition sample (opacity 0.001 → 1), equalizer bars animation, artwork `fade-in`, Radix dialog (`data-state=open`, `slide-up`) + Escape closing, Radix dropdown menu items + Escape, Radix tooltip, toast `slide-up` + auto-dismiss, full player `slide-up`, reduced-effects flag |
| `keyboardDeepLinks.spec.ts` | Keyboard shortcuts (Space, ArrowRight, Shift+ArrowRight, ArrowLeft, ArrowUp/Down, N, P, L, F) and `obsidian://search`, `obsidian://play`, action routing and opening a local audio file |
| `dataManagement.spec.ts` | Storage info via IPC, Profile storage manager rows, Clear cache (library kept, artwork rescanned), remove-all modal validation, full data removal (settings/session/downloads dirs/DB rows), fresh relaunch re-bootstraps |
| `dspExtras.spec.ts` | SBC conditioning: 15-band curve applied, crest topology, −1 dB headroom, audio still flowing; output precision persists; Audio pipeline modal shows values; bit-perfect neutralizes SBC |
| `shellIntegration.spec.ts` | Window title updates to track, tray/media-key command channel (`playPause`, `next`), tray created (log), GitHub release check returns V3.5.4, close-to-tray hides the window |
| `sidebar.spec.ts` | Collapsible sidebar: collapse button → 68 px icon rail, labels removed, accessible names kept, navigation from the rail, Radix tooltip on hover, `Ctrl+B` expand, state persisted across restart |
| `packaged.spec.ts` | Packaged `dist/win-unpacked/Obsidian Music.exe`: boot, local scan/play, DSP RMS, YouTube stream resolution via bundled `resources/bin/yt-dlp.exe`, download + ffmpeg tagging with the asar-unpacked `ffmpeg.exe`, `obsidian://artwork` protocol, tray creation |

## Packaging

Command: `npm run package`

Outputs:

- `dist/ObsidianMusic-3.7.1-x64.exe` — NSIS installer, 188,753,539 bytes (per-user, selectable install directory, desktop + start menu shortcuts)
- `dist/ObsidianMusic-3.7.1-portable.exe` — portable executable, 169,100,804 bytes
- `dist/win-unpacked/Obsidian Music.exe` — unpacked app (includes `resources/bin/yt-dlp.exe` and `resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg.exe`)
- `dist/latest.yml` + blockmap for `electron-updater`

Note: `electronDist: node_modules/electron/dist` is set in `electron-builder.yml` so packaging uses the already-installed Electron distribution instead of re-downloading it.

## Installer / uninstaller verification

Command: `npm run verify:installer` (`scripts/verify-installer.mjs`)

Result: **INSTALLER VERIFICATION PASSED**

```
Installer: C:\Users\shiva\Obsidian-Music-Desktop\dist\ObsidianMusic-3.7.1-x64.exe
installer exit code: 0
installed app exe: OK (251171328 bytes)
installed app.asar: OK (56831184 bytes)
installed yt-dlp.exe: OK (23676803 bytes)
installed ffmpeg.exe: OK (82797568 bytes)
installed app info: {"name":"Obsidian Music","version":"3.7.1","userDataPath":"…"}
uninstaller exit code: 0
after waiting 6s: install dir exists = false , exe exists = false
INSTALLER VERIFICATION PASSED
```

The script silently installs `dist/ObsidianMusic-3.7.1-x64.exe` (the newest installer) to a temporary directory (`/S /D=<temp>`), verifies the installed
files (exe, app.asar, bundled yt-dlp.exe, asar-unpacked ffmpeg.exe), launches the installed app with Playwright and checks
`app:info` (name/version/userData path), then runs the uninstaller silently (`/S`) and waits until the installed exe is removed.

## Website (GitHub Pages)

- Design: "Obsidian Glass × Deezer Light Pulse" — deep violet surface (`#0f0d13`), vivid purple accent (`#a238ff`), oversized editorial typography, plus-mark grid background, numbered sections ("01 Capabilities" … "06 FAQ") and hairline-ruled tables inspired by https://www.f13.com/. A YAML-front-matter design spec plus prose is in `design.md`.
- Sections: hero with installers, 14 feature cards, 10 real app screenshots (lightbox), download cards with sizes and SHA-256, release information (asset table, release facts, all releases), changelog (6 versions), 9-item FAQ.
- Source: `website/` (`index.html`, `styles.css`, `script.js`, `assets/` with 10 screenshots captured from the running app by `scripts/capture-screenshots.mjs`, bundled fonts, logo).
- Deployment: `.github/workflows/pages.yml` (Deploy website to GitHub Pages — success, 20 s).
- URL: https://ravaniroshan.github.io/obsidian-music-windows/
- Verified: `curl -4 -sIL` → `HTTP/1.1 200 OK`, `Content-Length: 26783`, `Content-Type: text/html; charset=utf-8`; screenshot asset `assets/screenshots/home.png` → `HTTP/1.1 200 OK`, `Content-Length: 467232`.
- GitHub Pages settings: `build_type: workflow`, `public: true`, `https_enforced: true`, source `main:/`.

## UI guidance applied

UI work in the final wave used the installed skills `winui-app` (openai/skills), `webapp-testing` (anthropics/skills)
and the `web-design-guidelines` skill (Vercel Web Interface Guidelines); details are in `design.md` §12.
The requested `winui-design` skill from `microsoft/win-dev-skills` no longer exists in that repository
(it now only ships WinDbg skills).

## Step-by-step live acceptance checklist

| # | Check | Evidence |
|---|---|---|
| 1 | Fresh profile boots, welcome card, onboarding dismiss | `smoke.spec.ts`, `shellIntegration.spec.ts` |
| 2 | Import a folder of mp3/flac/ogg/opus/m4a and play | `localScanner.test.ts`, `localPlayback.spec.ts` |
| 3 | Search YouTube Music and play a song from YouTube | `youtube.spec.ts` (live) |
| 4 | YouTube account: sign-in window opens Google page; saved session shows profile; sign out | `account.spec.ts`, `youtubeAccount.test.ts` |
| 5 | YouTube Music library sync (Liked Songs + playlists) | `youtubeAccount.test.ts` (mocked client, real SQLite); live Google login not automatable |
| 6 | Native Lossless (Monochrome) catalogue search; session flow | `sources.live.test.ts`; hidden flow reports `interactive`; visible window shows "Verify you are human" |
| 7 | Add an Addon source and stream from it | `addonClient.test.ts`, `sources.spec.ts` |
| 8 | JioSaavn enable + 320 kbps substitute | `jiosaavn.test.ts`, `sources.live.test.ts` |
| 9 | Lyrics appear, sync, word animation, translate | `lyrics.test.ts`, `lyrics.spec.ts`, `lyrics.live.test.ts` |
| 10 | Playlists, liked songs, sort, cover, favorite artists, queue, shuffle, repeat, sleep timer, speed | `localPlayback.spec.ts`, `libraryExtras.spec.ts`, `queue.spec.ts`, `database.test.ts`, `playlists.test.ts` |
| 11 | Download with tags/cover; play offline from disk; playlist download | `tagWriter.test.ts`, `downloadManager.test.ts`, `library.spec.ts`, `packaged.spec.ts` |
| 12 | Import YouTube / Spotify link (single and multiple links) | `imports.live.test.ts`, `library.spec.ts` |
| 13 | Export / import JSON backup | `backup.test.ts`, `library.spec.ts` |
| 14 | EQ / presets / 8D / reverb / surround / crossfeed / tube / HDR / loudness / Hi-Res / DBFB / device profile / PEQ / bit-perfect / theme | `dspPresets.test.ts`, `equalizer.spec.ts` |
| 15 | Restart persistence | `localPlayback.spec.ts` (queue restore), `settingsStore.test.ts`, `account.spec.ts` |
| 16 | Tray, media keys, taskbar, notifications, close-to-tray, jump list, deep links, launch at login | `shellIntegration.spec.ts`, `deepLinks.test.ts` |
| 17 | Dolby Atmos playback | `atmosTranscode.test.ts`, `atmos.spec.ts` |
| 18 | HLS / DASH playback | `hlsTranscode.test.ts`, `hls.spec.ts` |
| 19 | Radio continuation (SEARCH/HOME_FEED/SINGLE_TRACK + PLAYLIST/REMOTE_PLAYLIST) | `queue.test.ts`, `radio.spec.ts` |
| 20 | AutoMix equal-power transition | `automix.test.ts`, `automix.spec.ts` |
| 21 | Spotify Canvas lookup | `spotifyCanvas.test.ts` (live lookup needs a Spotify login) |
| 22 | Discovery reel + best part + story card | `bestPart.test.ts`, `reel.spec.ts` |
| 23 | First-run self-reliance (seeded data, dirs, warm cache, default sources) | `firstRun.spec.ts` |
| 24 | UI/UX animations (page transition, equalizer bars, artwork fade, Radix dialog/menu/tooltip, toast, full player, reduced effects) | `animations.spec.ts` |
| 25 | Keyboard shortcuts + deep links (`obsidian://search`, `obsidian://play`, opened audio file) | `keyboardDeepLinks.spec.ts` |
| 26 | Data & storage manager, clear cache, remove all app data | `dataManagement.spec.ts` |
| 27 | SBC conditioning + output precision | `dspExtras.spec.ts`, `dspPresets.test.ts` |
| 28 | Custom DNS (IPv4-first, DoH fallback) | `obsidianDns.test.ts` |
| 29 | Wi-Fi-only downloads (WinRT network cost) | `networkCost.test.ts`, `downloadManager.test.ts` |
| 30 | Uninstall data-removal option | `uninstallScript.test.ts` + `build/installer.nsh` |
| 31 | Packaged exe works end to end | `packaged.spec.ts` |

### Live provider findings (2026-12-26)

- **YouTube**: `youtubei.js` `IOS` client returns direct audio URLs limited to the first 1 MB;
  `yt-dlp.exe` (2026.12.12, bundled) returns full-range WebM/Opus URLs — so yt-dlp is the primary extractor.
  googlevideo can 403 fresh URLs for ~1 s and rate-limits repeated requests, so the resolver retries the head
  probe, probes mid-file, retries yt-dlp once, and prefers a head-valid yt-dlp URL over the capped youtubei.js fallback.
- **YouTube sign-in**: Google's sign-in page loads in the Electron window with a clean Chrome user agent
  (`Sign in to continue to YouTube Music`). The full authenticated round trip needs the user's Google account
  and cannot be automated in tests; cookie parsing, SAPISIDHASH account-menu call, persistence and library sync
  are unit-tested with realistic payloads.
- **Spotify Canvas**: Spotify's `/api/token` endpoint returns `400 Unauthorized request` to plain server-side
  requests; the feature therefore relies on the web player inside the embedded login window, like the Android
  WebView. Unit tests cover the parsing and URL/encoding helpers; a real Spotify login is required for live use.
- **Monochrome**: catalogue search works anonymously; `/listen` returns 401 without a session token.
  Turnstile sometimes completed silently in probes and sometimes required clicking "Verify you are human".
- **JioSaavn**: search, DES decryption and 320 kbps streams all work live.
- **Lyrics**: lrc.red returned word-synced lyrics for "Big Dawgs"; LRCLIB, LyricsPlus, BetterLyrics and BiniLyrics
  all responded; Google Translate translation worked (Hindi example output verified).
- **Songkick**: artist search + JSON-LD MusicEvent parsing works live (Charli xcx: 8 upcoming shows).
