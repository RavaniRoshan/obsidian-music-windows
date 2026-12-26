# Obsidian Music for Windows

**Website (download & showcase):** https://ravaniroshan.github.io/obsidian-music-windows/

**Latest release:** [v3.7.2](https://github.com/RavaniRoshan/obsidian-music-windows/releases/latest) — download `ObsidianMusic-3.7.2-x64.exe` (installer) or `ObsidianMusic-3.7.2-portable.exe` (portable).

A Windows desktop port of **[Obsidian Music](https://github.com/Varun7009/Obsidian-Music)** (Android, Kotlin / Jetpack Compose, GPL-3.0) — for personal use.

It keeps the Obsidian Music feature set: a local music library, YouTube Music search and browsing, quality-ranked streaming through four source types (Addon servers, Native Lossless / Monochrome, JioSaavn, YouTube), Dolby Atmos (E-AC-3) playback via ffmpeg transcoding, radio continuation, synced lyrics from 16 providers with translation, playlists, liked songs, downloads with embedded tags and cover art (plus offline-first playback), history, imports/exports, a 15-band equalizer with presets, 8D audio, reverb, spatial audio, crossfade, sleep timer, and Windows shell integration (tray, media keys, taskbar buttons, notifications).

> Not affiliated with YouTube, Google, Spotify or any streaming service. Media is streamed from public APIs you configure, for personal use only.

## Tech stack

| Layer | Choice |
|---|---|
| Shell | Electron 45.8.2 (Chromium 156, Node 24.24) |
| Build | electron-vite 6, Vite 8, TypeScript 5.9 |
| UI | React 19, Tailwind CSS 4, Radix UI primitives, Motion, Zustand 5, lucide-react |
| Audio | HTMLAudioElement + Web Audio API (`DspChain.ts`), dual-element crossfade |
| Database | SQLite via Electron's built-in `node:sqlite` (`DatabaseSync`) |
| YouTube | `youtubei.js` 18.3.0 (Music catalogue) + `yt-dlp.exe` sidecar (stream URLs) |
| Metadata | `music-metadata` 13.8 (local files) |
| Tagging | `ffmpeg-static` 5.3 (system `ffmpeg` fallback) |
| Packaging | electron-builder 26 (NSIS installer + portable exe) |
| Tests | Vitest 5 (unit/integration), Playwright 1.66 (Electron E2E) |

## Getting started

```bash
cd C:\Users\shiva\Obsidian-Music-Desktop
npm ci                      # install from the lockfile
node node_modules/electron/install.js   # Electron 45 has no postinstall hook; downloads the binary
node node_modules/ffmpeg-static/install.js
npm run fetch:ytdlp         # install the Windows playback sidecar
npm run dev                 # development (hot reload)
```

Production build and packaging:

```bash
npm run build               # builds main / preload / renderer into out/
npm run package             # build + dist/ObsidianMusic-3.7.2-x64.exe (installer) + dist/ObsidianMusic-3.7.2-portable.exe
```

The built app lives in `dist/win-unpacked/Obsidian Music.exe` after packaging.

## Where your data lives

| Data | Location |
|---|---|
| Settings, database, logs, artwork cache | `%APPDATA%\Obsidian Music\` (`obsidian.db`, `settings.json`, `logs\obsidian.log`, `artwork\`) |
| Downloads (per-playlist subfolders) | `%USERPROFILE%\Music\Obsidian\` (configurable via `download_directory` setting) |
| Queue checkpoint | renderer localStorage inside the app's user data directory |

The SQLite schema mirrors the Android Room database v15 tables (`playlists`, `playlist_tracks`, `tracks`, `playlist_track_cross_ref`, `downloads`, `history`, `search_history`, `home_shelves`, `home_tracks`) plus desktop-only tables (`local_tracks`, `local_folders`, `lyrics_cache`, `stream_cache`).

The JSON backup format (Profile → Your data → Export/Import) is the same `version: 1` schema the Android app writes, so an Android backup can be imported here and vice versa.

## First run (self-reliant)
On install/first launch the app automatically creates and saves its initial data: the data folders, the **Liked Songs** playlist, the **Downloads** download folder, the default settings (JioSaavn enabled, Lossless quality), a scan of your `Music` folder if it contains audio, a warmed YouTube Music Home cache, and (when signed in) a YouTube Music library sync. Signing in is optional.

You can inspect or remove this data any time in **Profile & Settings → Data & storage** (storage breakdown, Clear cache, Remove all app data, optionally including downloads). Uninstalling also offers to remove `%APPDATA%\Obsidian Music` and `%USERPROFILE%\Music\Obsidian`.

## Sources

Configure under **Sources** in the sidebar:

1. **Addon** (rank 0, highest priority) — paste the URL of a REST addon (`manifest.json`), an OpenSubsonic server, or a Jellyfin server. The URL is probed automatically (`/manifest.json`, `/`, `/info`, `/health`, `/rest/ping.view`, `/System/Info/Public`).
2. **Native Lossless (Monochrome)** (rank 1) — enabled by selecting **Native Lossless** as the playback quality. Requires a short Cloudflare verification step (a verification window opens when Turnstile asks for interaction; the session token is stored and auto-renewed).
3. **JioSaavn** (rank 2) — off by default, toggle on in Sources. Up to 320 kbps AAC.
4. **YouTube Music** (rank 3) — always on; also the catalogue used by Search and Home.

**YouTube Music account (optional):** Profile & Settings → Account → **Sign in with YouTube** opens Google's YouTube Music sign-in page in an embedded window. Once you are signed in (the same flow as logging in to YouTube Music), the app keeps your session and uses it everywhere: your personal Home shelves, your Liked Songs and your YouTube Music playlists (synced into the library automatically right after sign-in, and again from the "YouTube Music library" button in Library or "Sync library" in Profile). You can sign out at any time. Without an account, the app uses YouTube Music anonymously.

When playing a song, non-YouTube sources are tried in rank order for lossless / Dolby Atmos requests; YouTube Music is the final fallback. See [docs/SOURCES.md](docs/SOURCES.md) for the exact endpoints and protocol details.

## Testing

```bash
npm run typecheck            # tsc for main/preload/renderer
npm run lint                 # eslint
npm run test                 # 32 unit/integration suites (391 tests), no network needed (local mock servers)
npm run test:live            # live network tests (23 tests: YouTube Music, JioSaavn, Monochrome catalogue, lyrics, imports, Songkick shows)
npm run test:e2e             # 24 Playwright Electron E2E tests (some live; includes the packaged-app test if dist/ is built)
```

Note: live network tests depend on third-party services (YouTube, JioSaavn, Monochrome, LyricsPlus, LRCLIB, Spotify embed, GitHub). They are kept separate from `npm run test`.

## Documentation

- [docs/REVERSE_ENGINEERING.md](docs/REVERSE_ENGINEERING.md) — what the Android app is and how it works (file-by-file evidence).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how the Windows port is structured.
- [docs/FEATURE_PARITY.md](docs/FEATURE_PARITY.md) — every Android feature and its Windows status.
- [docs/FEATURE_MAP_FULL.md](docs/FEATURE_MAP_FULL.md) — second-wave, exhaustive H2H feature map with Android evidence paths.
- [docs/SOURCES.md](docs/SOURCES.md) — source protocols and endpoint reference.
- [docs/VERIFICATION.md](docs/VERIFICATION.md) — final verification evidence.
- [design.md](design.md) — the Obsidian Glass design system (palette, type, layout, components, motion).
- [NOTICE.md](NOTICE.md) — upstream attribution and third-party components.

## Known limitations

- Android-only parts are not ported: home-screen widgets, Android Auto, lock-screen/notification shade controls, Instagram story export, APK self-update, haptics, storage permissions, battery optimisation prompts, Wi-Fi-only downloads.
- Not ported from Android: Android-only surfaces (widgets, Android Auto, lock screen, share intents, APK updater, haptics, Wi-Fi-only downloads, custom DNS, Android speech), DSP SBC stage and PCM output mode. Spotify Canvas is implemented but requires a Spotify account (sp_dc) to fetch canvases.
- YouTube sign-in opens Google's embedded sign-in page; if Google requires a security check it is completed in that window. Playback still uses yt-dlp for stream URLs (anonymous extraction) while catalogue, Home, Liked Songs and playlists use your signed-in session.
- Dolby Atmos (E-AC-3 JOC) streams are played through an ffmpeg → WAV transcode in the local stream proxy (seeking is not supported for transcoded streams); downloads fall back to YouTube audio.
- "Bit-Perfect" mode bypasses the DSP chain at unity gain; true WASAPI exclusive mode is not achievable from Electron.
- AutoMix is crossfade-based; beat-matched mixing (the Android `TransitionPlanner`) is not implemented.
- Lyrics have four rendered styles (Dynamic, Classic, Kinetic, Timeline) but the Android fluid/kinetic canvas animations are simplified.
- The Monochrome verification is a Cloudflare Turnstile challenge: when it asks for interaction, a window opens and you must tick the checkbox. If Turnstile rejects, try again later (it is rate-limited).

## License

GPL-3.0, like the upstream project. See [LICENSE](LICENSE).
