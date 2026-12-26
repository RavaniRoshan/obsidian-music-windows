# Obsidian Music for Windows — v3.6.0

A Windows desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) (GPL-3.0), built with Electron 45, React 19, TypeScript, Tailwind CSS 4 and Radix UI.

This release completes the feature set: every remaining gap that can exist on Windows is implemented, and the app is now self-reliant on first run.

## Downloads

| File | What it is |
|---|---|
| `ObsidianMusic-3.6.0-x64.exe` | Windows installer (NSIS, per-user, choose install folder, desktop + Start menu shortcuts) |
| `ObsidianMusic-3.6.0-portable.exe` | Portable single executable — no install |
| `latest.yml` | Update manifest used by the in-app auto-updater |

Requirements: Windows 10/11 x64. Unsigned build: SmartScreen may show "Windows protected your PC" → *More info* → *Run anyway*.

## What's new since v3.5.4

### Self-reliant first run
- On install/first launch the app automatically creates its data folders, the **Liked Songs** playlist and the **Downloads** folder, detects your `Music` folder if it has audio and indexes it, warms the YouTube Music Home cache, renews the Native Lossless session when selected, and auto-syncs your YouTube Music library when signed in.
- **JioSaavn is enabled out of the box** (320 kbps AAC substitution). YouTube Music works anonymously with zero setup.
- Sign-in is **optional**: Profile & Settings → Account or the sidebar account chip opens the Account dialog with **Sign in with Google** (embedded YouTube Music login) or **Continue without an account**.

### Data lifecycle
- New **Data & storage** section in Profile: storage breakdown (database, artwork, covers, cache, logs, downloads), library counts, open data folder, **Clear cache**, and **Remove all app data** (optionally including downloaded music) with a confirm step.
- **Uninstaller now asks** whether to remove app data (`%APPDATA%\Obsidian Music`) and downloaded music (`%USERPROFILE%\Music\Obsidian`). Defaults to keeping them; skipped during auto-updates.

### Features completed
- **HLS / DASH** playback through the ffmpeg transcode proxy.
- **Custom DNS**: IPv4-first, caches, in-flight dedupe, DNS-over-HTTPS fallback, loopback sinkhole detection.
- **DSP**: 16-band parametric EQ, Surround+, Crossfeed, Tube Warmth, HDR Dynamics, Loudness contour (reference phon), DBFB, Hi-Res mode, device profiles + driver quality tier, Pultec analog bass boost/cut/frequency, Bluetooth SBC conditioning, output precision setting.
- **AutoMix** equal-power transitions (tempo match when beat grids agree, manual fallback time, dynamic analysis toggle).
- **Spotify Canvas** video artwork (connect a Spotify account; needs `sp_dc`).
- **Discovery reel**: vertical feed with best-part detection (YouTube "Most replayed" heatmap → lyric chorus → fallback), lyric previews, best-part playback, 1080×1920 story-card PNG export.
- **Artist shows** (Songkick) on the artist page.
- **Playlist extras**: sorting, custom covers, favorite artists.
- **Lyrics**: word-level karaoke animation, four styles (Dynamic, Classic, Kinetic, Timeline).
- **Playback speed** 0.5×–2×, sleep timer menu, expanded Audio pipeline diagnostics.
- **Auto-update** (electron-updater + GitHub Releases) with an in-app update banner.
- **Windows integration**: `obsidian://` deep links, audio file associations, Jump List tasks, launch at login, Media Session API, crash logging, IPC validation.
- **CI / release workflows** and a design system document (`design.md`).

## Not ported (documented in `docs/FEATURE_MAP_FULL.md`)
Android-only surfaces (widgets, Android Auto, lock-screen controls, share intents, APK updater, haptics, storage permissions, battery prompt, Android speech voice search); Spotify Canvas live lookup needs a Spotify login; Monochrome session verification uses Cloudflare Turnstile and may ask you to tick "Verify you are human"; the Android fluid/kinetic canvas lyric effects are reproduced as DOM/CSS animations.

## Verification
- 393 unit/integration tests, 23 live network tests, 29 Playwright Electron E2E tests (including the packaged exe) — see `docs/VERIFICATION.md`.
- `docs/REVERSE_ENGINEERING.md`, `docs/FEATURE_MAP_FULL.md`, `docs/SOURCES.md`, `docs/ARCHITECTURE.md`, `design.md`.

## First-run notes
- Data: `%APPDATA%\Obsidian Music\` (settings, SQLite DB, logs, artwork, covers, `youtube-session.json`).
- Downloads: `%USERPROFILE%\Music\Obsidian\` (changeable in Profile & Settings).
- YouTube playback uses the bundled `yt-dlp.exe` (`resources/bin/yt-dlp.exe`).
- Source setup: Sources → add an Addon URL, or choose **Native Lossless** as playback quality and verify the Monochrome session, or toggle **JioSaavn**.

## License
GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
