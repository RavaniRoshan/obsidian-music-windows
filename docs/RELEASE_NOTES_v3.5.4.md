# Obsidian Music for Windows — v3.5.4

A Windows desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) v3.5.4 (GPL-3.0), built with Electron 45, React 19, TypeScript, Tailwind CSS 4 and Radix UI.

## Downloads

| File | What it is |
|---|---|
| `ObsidianMusic-3.5.4-x64.exe` | Windows installer (NSIS, per-user, choose install folder, desktop + Start menu shortcuts) |
| `ObsidianMusic-3.5.4-portable.exe` | Portable single executable — no install |
| `latest.yml` | Update manifest used by the in-app auto-updater |

Requirements: Windows 10/11 x64. Unsigned build: Windows SmartScreen may show "Windows protected your PC" → *More info* → *Run anyway*.

## Highlights

- **YouTube Music, signed in or anonymous**: search (Songs / Videos / Albums / Artists / Playlists), typeahead suggestions, top match, home shelves, artist / album / playlist pages. **Sign in with YouTube** once (Profile & Settings → Account) and the app uses your personal YouTube Music profile: personalized Home, Liked Songs and all your playlists (synced into the library automatically).
- **Four source types, Android order**: Addon servers (REST manifest, OpenSubsonic, Jellyfin) → Native Lossless (Monochrome) → JioSaavn → YouTube Music. Quality ladder, track matching, ranked racing, fallbacks.
- **Dolby Atmos (E-AC-3/AC-3/AC-4)** and **HLS/DASH** playback via ffmpeg transcoding in the local stream proxy.
- **Local library** with folder scanning, artwork, drag & drop, local playlists.
- **Downloads** with ffmpeg tagging + cover art (FLAC, MP3, M4A, Opus), per-playlist folders, offline-first playback.
- **Lyrics**: 16 providers, LRC / enhanced LRC / TTML / KRC parsing, word-level karaoke animation, 4 styles, 133-language translation, sidecar `.lrc`.
- **DSP**: 15-band EQ + 8 presets, 16-band parametric EQ, Pultec-style bass boost/cut, DBFB, device profiles, 8D audio, reverb, spatial audio, crossfeed, Surround+, tube warmth, harmonic exciter, HDR dynamics, loudness contour, Hi-Res mode, skip silence, bit-perfect bypass.
- **Queue & transitions**: deterministic no-repeat shuffle cycles, repeat modes, radio continuation, crossfade and AutoMix (equal-power, tempo match when beat grids agree), sleep timer, playback speed.
- **Discover**: recommendations from YouTube Music up-next, List and Reel views, best-part detection (heatmap / lyric chorus / fallback), lyric previews, story-card PNG export.
- **Spotify Canvas** video artwork (connect a Spotify account; requires `sp_dc`).
- **Imports / exports**: YouTube and Spotify links (multiple per import), Android-compatible JSON backup export/import, drag & drop.
- **Windows shell**: tray, global media keys, taskbar thumbnail buttons, notifications, close-to-tray, launch at login, `obsidian://` deep links, audio file associations, Jump List, Media Session API, auto-update.
- **UI**: Obsidian look (dark/light/system themes, bundled fonts), Radix UI primitives, Motion transitions, full-screen player, lyrics panel, queue manager, pipeline diagnostics.

## Not ported (documented in `docs/FEATURE_MAP_FULL.md`)

Android-only surfaces (widgets, Android Auto, lock-screen controls, Instagram share, APK updater, haptics, Wi-Fi-only downloads, custom DNS, Android speech voice search), DSP SBC stage, PCM 16/32 output mode. Spotify Canvas live lookup requires a real Spotify login; Monochrome session verification uses Cloudflare Turnstile (may ask you to tick "Verify you are human").

## Verification

- 361 unit/integration tests, 23 live network tests, 24 Playwright Electron E2E tests (including the packaged exe) — see `docs/VERIFICATION.md`.
- `docs/REVERSE_ENGINEERING.md` — Android app analysis.
- `docs/FEATURE_MAP_FULL.md` — H2H feature map.
- `docs/SOURCES.md` — protocols and endpoints.

## First-run notes

- Data: `%APPDATA%\Obsidian Music\` (settings, SQLite DB, logs, artwork, `youtube-session.json`).
- Downloads: `%USERPROFILE%\Music\Obsidian\` (changeable in Profile & Settings).
- YouTube playback uses the bundled `yt-dlp.exe` (`resources/bin/yt-dlp.exe`); if YouTube changes, replace that file with a newer release.
- To use lossless sources: Sources → add an Addon URL, or choose **Native Lossless** as the playback quality and verify the Monochrome session, or toggle **JioSaavn** on.

## License

GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
