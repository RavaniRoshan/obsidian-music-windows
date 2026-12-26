# Verification evidence

Everything below was run on this machine (Windows, `C:\Users\shiva\Obsidian-Music-Desktop`)
on 2026-12-26. Commands are run from the project root.

## Static checks

| Check | Command | Result |
|---|---|---|
| TypeScript (main + preload + shared + renderer) | `npm run typecheck` | pass |
| ESLint | `npm run lint` | pass (0 problems) |

## Unit / integration tests (offline, no network)

Command: `npm run test` (Vitest, `tests/unit/**/*.test.ts`)

Result: **23 test files, 293 tests passed**.

| Suite | Tests | Covers |
|---|---:|---|
| `trackNormalizer.test.ts` | 6 | Port of Android `TrackNormalizerTest.kt` (title/artist/views normalization) |
| `trackMatcher.test.ts` | 27 | Port of Android `TrackMatcherTest.kt` (matching, versions, duration, scripts, ISRC) |
| `qualityTier.test.ts` | 13 | `qualityTierOf`, `isBetterQuality` monotonic rules, mime parsing, request mapping |
| `youtube.test.ts` | 19 | YouTube Music item normalization, home sections, top-result scoring, yt-dlp parsing, stale-URL detection |
| `settingsStore.test.ts` | 6 | Defaults, persistence, change events, reset, normalization |
| `streamProxy.test.ts` | 8 | Range parsing, local file serving, remote proxying with headers, 404/502, health |
| `atmosTranscode.test.ts` | 3 | E-AC-3 5.1 → WAV (RIFF/WAVE, 48 kHz, 2 ch, PCM data) and MP3 transcode through the proxy |
| `database.test.ts` | 14 | Schema, playlist/local/download/history/search/home/cache repositories |
| `localScanner.test.ts` | 5 | Reads tags, art and durations from mp3/flac/opus/m4a/ogg fixtures; rescan skipping; folder removal |
| `monochrome.test.ts` | 16 | FLAC STREAMINFO, quality tiers/fallbacks, URL building, catalogue JSON, format inference, session helpers |
| `jiosaavn.test.ts` | 5 | DES decrypt, 320 rewrite, 45 s cooldown |
| `addon.test.ts` | 23 | REST/OpenSubsonic/Jellyfin manifests, detection, tier matching, track/stream parsing, envelopes |
| `addonClient.test.ts` | 8 | Real HTTP mock: REST addon identify/search/stream, `/stream?id=` fallback, OpenSubsonic, Jellyfin, AddonSource |
| `sourceResolution.test.ts` | 17 | Ranked source racing, grace window, validation gates, registry configs, active source lists |
| `queue.test.ts` | 11 | Seeded shuffle permutations, full-coverage cycles, session seeds, bounded/continuous types, radio continuation rules |
| `lyrics.test.ts` | 37 | TTML/enhanced LRC/karaoke/provider parsers (ported from `LyricsEngineTest.kt`), gaps, word runs, background vocals, translation batching, repository priority/cache/sidecar |
| `tagWriter.test.ts` | 7 | ffmpeg tagging mp3/flac/m4a, WebM→Opus fallback, ffprobe verification |
| `downloadManager.test.ts` | 11 | Full download from mock addon (file, tags, cover, DB, folder, events), idempotency, opus remux, cancel, playlist download, offline-first local playback, missing-file fallback |
| `backup.test.ts` | 3 | Export/import round trip, Android backup import, error cases |
| `importParsers.test.ts` | 13 | YouTube link parsing, Spotify target/embed/NextData parsing, token extraction |
| `dspPresets.test.ts` | 18 | Android EQ presets/bands/reverb/8D constants, dB/gain, `dspConfigFromSettings` (incl. surround/tube/HDR/loudness), impulse response, exciter/tube curves |
| `youtubeAccount.test.ts` | 18 | Cookie parsing (`hasApiSid`, `extractSapisid`), `SAPISIDHASH`, `parseAccountMenuJson`, ytcfg probe parsing, account persistence / expiry / sign-out, `collectMusicNodes` walker, `syncYouTubeLibrary` (liked songs + playlists + refresh, with a mocked YouTube Music client and real SQLite) |
| `artistShows.test.ts` | 8 | Songkick HTML artist matching, JSON-LD MusicEvent parsing, date badges/times, filtering past/cancelled/other artists, malformed JSON |

## Live network tests

Command: `npm run test:live` (Vitest, `tests/live/**/*.test.ts`, real services)

Result: **4 files, 23 tests** (22 passed, 1 conditional Monochrome lossless test skipped without a session token you can supply via `OBSIDIAN_MONOCHROME_TOKEN`).

- YouTube Music: search all filters, suggestions, home feed, artist, album, playlist, lyrics, up-next radio, yt-dlp stream with mid-file range.
- JioSaavn: search, DES decrypt, 320 kbps stream probe, and SourceResolver substituting JioSaavn for a YouTube track.
- Monochrome: catalogue search; listen without a session returns 401; optional lossless stream with `OBSIDIAN_MONOCHROME_TOKEN`.
- Lyrics: default provider race for "Big Dawgs" won by lrc.red (70 lines, word-synced), plus direct LRCLIB, LyricsPlus, BetterLyrics, BiniLyrics fetches, and Hindi translation.
- Imports: Spotify embed scrape, Spotify track → YouTube Music match, YouTube playlist import.
- Songkick artist shows: upcoming shows found for an artist (Charli xcx: 8 shows) and cached.

Note: these tests depend on third-party services and can flake under rate limiting (e.g. YouTube search returning empty for one filter, googlevideo transient 403s). Every failure observed during development disappeared on re-run and was logged in the notes below.

## End-to-end tests (Playwright + Electron)

Command: `npm run test:e2e` (real app process, production build, Electron 45.8.2)

Result: **19 tests passed** (including the packaged-app test when `dist/win-unpacked` exists).

| Spec | What it proves |
|---|---|
| `smoke.spec.ts` | App boots into the shell, sidebar/nav, Home, now-playing bar, `app:info` IPC |
| `localPlayback.spec.ts` | Folder scan via IPC, track list, play, pause/resume, like, next, full player, import folder as playlist, history, queue restore after restart |
| `youtube.spec.ts` (2 tests) | Live YouTube Music search, top match, play audio through proxy, album/artist/playlist pages; typeahead suggestions and search history |
| `home.spec.ts` | Live YouTube Music home shelves, DB caching, playing a shelf track, chip → search |
| `sources.spec.ts` | Sources page: identify + add mock addon via UI, persisted config, JioSaavn toggle, Native Lossless quality selection; `stream:resolve` returns the addon stream; proxy serves range bytes; UI playback shows "Hi-Res Lossless · Mock Addon" |
| `library.spec.ts` | Download from a playlist track row via UI → file on disk with expected name, artwork, DB COMPLETED, download folder created, plays locally; Import YouTube dialog error handling; backup import via IPC |
| `lyrics.spec.ts` | Sidecar `.lrc` lyrics shown in the full player, provider pill "Local .lrc file", active line advances with playback |
| `queue.spec.ts` (3 tests) | Shuffle full-cycle no-repeat + stop at end + repeat all wrapping; real crossfade (both elements playing with ramping volumes) then next track current; sleep timer duration pause and end-of-track stop |
| `radio.spec.ts` | Live: a SEARCH session with one YouTube track appends 20 up-next tracks when it ends and keeps playing (queue 1 → 21, index 1) |
| `atmos.spec.ts` | Dolby Atmos (E-AC-3 JOC 5.1 448 kbps) from a mock addon plays in Chromium through the ffmpeg WAV transcode proxy, with non-zero Web Audio RMS and "Dolby Atmos · Atmos Addon" in the player bar |
| `equalizer.spec.ts` | Web Audio graph with 15 bands + 2 sources and non-zero RMS, bit-perfect banner, band +6 dB live AudioParam, Bass Boost preset gains, 8D LFO gain/frequency, reverb Hall, Surround+ / Crossfeed / Tube Warmth / HDR Dynamics / Loudness contour live values, bit-perfect neutralizes everything, audio pipeline modal, light/dark theme |
| `account.spec.ts` (2 tests) | Signed-out state; clicking "Sign in with YouTube" opens the embedded window on accounts.google.com with a Google sign-in page; closing it leaves the app signed out. With a saved `youtube-session.json`, the app boots signed in (sidebar chip, Profile details, enabled "YouTube Music library" button), and Sign out removes the session file |
| `discover.spec.ts` | Discover page loads 25 recommendations from YouTube Music up-next and "Play all" starts playback with source type `DISCOVER` |
| `shellIntegration.spec.ts` | Window title updates to track, tray/media-key command channel (`playPause`, `next`), tray created (log), GitHub release check returns V3.5.4, close-to-tray hides the window |
| `packaged.spec.ts` | Packaged `dist/win-unpacked/Obsidian Music.exe`: boot, local scan/play, DSP RMS, YouTube stream resolution via bundled `resources/bin/yt-dlp.exe`, download + ffmpeg tagging with the asar-unpacked `ffmpeg.exe`, `obsidian://artwork` protocol, tray creation |

## Packaging

Command: `npm run package`

Outputs:

- `dist/ObsidianMusic-3.5.4-x64.exe` — NSIS installer, 183,262,623 bytes (per-user, selectable install directory, desktop + start menu shortcuts)
- `dist/ObsidianMusic-3.5.4-portable.exe` — portable executable, 167,503,957 bytes
- `dist/win-unpacked/Obsidian Music.exe` — unpacked app, 251,171,328 bytes (includes `resources/bin/yt-dlp.exe` and `resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg.exe`)

Note: `electronDist: node_modules/electron/dist` is set in `electron-builder.yml` so packaging uses the already-installed Electron distribution instead of re-downloading it (the download endpoint returned ECONNRESET repeatedly during final packaging).

## Step-by-step live acceptance checklist

| # | Check | Evidence |
|---|---|---|
| 1 | Fresh profile boots, welcome card, onboarding dismiss | `smoke.spec.ts`, `shellIntegration.spec.ts` |
| 2 | Import a folder of mp3/flac/ogg/opus/m4a and play | `localScanner.test.ts`, `localPlayback.spec.ts` |
| 3 | Search YouTube Music and play a song from YouTube | `youtube.spec.ts` (live) |
| 4 | YouTube account: sign-in window opens Google page; saved session shows profile; sign-out | `account.spec.ts`, `youtubeAccount.test.ts` |
| 5 | YouTube Music library sync (Liked Songs + playlists) | `youtubeAccount.test.ts` (mocked client, real SQLite); live Google login not automatable |
| 6 | Native Lossless (Monochrome) catalogue search; session flow | `sources.live.test.ts`; hidden flow reports `interactive`; visible window shows "Verify you are human" |
| 7 | Add an Addon source and stream from it | `addonClient.test.ts`, `sources.spec.ts` |
| 8 | JioSaavn enable + 320 kbps substitute | `jiosaavn.test.ts`, `sources.live.test.ts` |
| 9 | Lyrics appear, sync, translate | `lyrics.test.ts`, `lyrics.spec.ts`, `lyrics.live.test.ts` |
| 10 | Playlists, liked songs, reorder/remove queue, shuffle, repeat, sleep timer, playback speed | `localPlayback.spec.ts`, `queue.spec.ts`, `database.test.ts` |
| 11 | Download with tags/cover; play offline from disk | `tagWriter.test.ts`, `downloadManager.test.ts`, `library.spec.ts`, `packaged.spec.ts` |
| 12 | Import YouTube / Spotify link (single and multiple links) | `imports.live.test.ts`, `library.spec.ts` |
| 13 | Export / import JSON backup | `backup.test.ts`, `library.spec.ts` |
| 14 | EQ / presets / 8D / reverb / surround / crossfeed / tube / HDR / loudness / bit-perfect / theme | `dspPresets.test.ts`, `equalizer.spec.ts` |
| 15 | Restart persistence | `localPlayback.spec.ts` (queue restore), `settingsStore.test.ts`, `account.spec.ts` |
| 16 | Tray, media keys, taskbar, notifications, close-to-tray | `shellIntegration.spec.ts` |
| 17 | Dolby Atmos playback | `atmosTranscode.test.ts`, `atmos.spec.ts` |
| 18 | Radio continuation (SEARCH/HOME_FEED/SINGLE_TRACK + PLAYLIST/REMOTE_PLAYLIST) | `queue.test.ts`, `radio.spec.ts` |
| 18b | Artist shows (Songkick) | `artistShows.test.ts`, `shows.live.test.ts` |
| 18c | Discover recommendations | `discover.spec.ts` |
| 19 | Packaged exe works end to end | `packaged.spec.ts` |

### Live provider findings (2026-12-26)

- **YouTube**: `youtubei.js` `IOS` client returns direct audio URLs limited to the first 1 MB;
  `yt-dlp.exe` (2026.12.12, bundled) returns full-range WebM/Opus URLs — so yt-dlp is the primary extractor.
  googlevideo can 403 fresh URLs for ~1 s and rate-limits repeated requests, so the resolver retries the head
  probe (up to ~6.7 s), probes mid-file, retries yt-dlp once, and prefers a head-valid yt-dlp URL over the capped
  youtubei.js fallback.
- **YouTube sign-in**: Google's sign-in page loads in the Electron window with a clean Chrome user agent
  (`Sign in to continue to YouTube Music`). The full authenticated round trip needs the user's Google account
  and cannot be automated in tests; the cookie parsing, SAPISIDHASH account-menu call, persistence and library
  sync are unit-tested with realistic payloads.
- **Monochrome**: catalogue search works anonymously; `/listen` returns 401 without a session token.
  The Turnstile widget is served on `https://monochrome.st/challenge` and only posts to `tauri://localhost`,
  `http://tauri.localhost`, `https://tauri.localhost` parents — the app serves its wrapper at
  `http://tauri.localhost` (protocol-intercepted). Cloudflare's Turnstile sometimes completed silently in probes
  (token received) and sometimes required clicking "Verify you are human" (automated clicks were rejected by Cloudflare).
- **JioSaavn**: search, DES decryption and 320 kbps streams all work live.
- **Lyrics**: lrc.red returned word-synced lyrics for "Big Dawgs"; LRCLIB, LyricsPlus, BetterLyrics and BiniLyrics
  all responded; Google Translate translation worked (Hindi example output verified).
- **Spotify**: embed scraping and track matching work live; `spotify.link` redirect resolution is implemented
  but not covered by a live test.
