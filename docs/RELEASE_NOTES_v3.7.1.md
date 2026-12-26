# Obsidian Music for Windows — v3.7.1

A Windows desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) (GPL-3.0), built with Electron 45, React 19, TypeScript, Tailwind CSS 4 and Radix UI.

Website: https://ravaniroshan.github.io/obsidian-music-windows/

## Downloads

| File | What it is |
|---|---|
| `ObsidianMusic-3.7.1-x64.exe` | Windows installer (NSIS, per-user, choose install folder, desktop + Start menu shortcuts) |
| `ObsidianMusic-3.7.1-portable.exe` | Portable single executable — no install |
| `latest.yml` | Update manifest used by the in-app auto-updater |

Requirements: Windows 10/11 x64. Unsigned build: SmartScreen may show "Windows protected your PC" → *More info* → *Run anyway*.

## What's fixed since v3.7.0
- The YouTube Music suggestions request times out after 10 seconds instead of hanging when YouTube's suggestion endpoint stalls.
- Live-network Playwright E2E tests retry once outside CI.

## Verification
- 30 Playwright Electron E2E tests passed (including the packaged exe), 395 unit/integration tests, 23 live network tests.
- Silent installer/uninstaller verification: `npm run verify:installer`.

## Full feature set (unchanged from v3.7.0)
Collapsible Spotify-style sidebar, self-reliant first-run bootstrap, optional Google sign-in dialog, data & storage manager, uninstall data-removal option, YouTube Music (signed in or anonymous), Addon / Native Lossless (Monochrome) / JioSaavn sources, Dolby Atmos, HLS/DASH, 15-band EQ + 16-band PEQ + full DSP chain, AutoMix, Spotify Canvas, Discovery reel with best-part detection, Songkick artist shows, 16 lyrics providers with word-level animation and translation, downloads with tags, YouTube/Spotify imports, auto-update, deep links, file associations, Jump List, Media Session API.

## License
GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
