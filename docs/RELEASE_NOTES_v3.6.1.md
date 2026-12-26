# Obsidian Music for Windows — v3.6.1

A Windows desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) (GPL-3.0), built with Electron 45, React 19, TypeScript, Tailwind CSS 4 and Radix UI.

## Downloads

| File | What it is |
|---|---|
| `ObsidianMusic-3.6.1-x64.exe` | Windows installer (NSIS, per-user, choose install folder, desktop + Start menu shortcuts) |
| `ObsidianMusic-3.6.1-portable.exe` | Portable single executable — no install |
| `latest.yml` | Update manifest used by the in-app auto-updater |

Website: https://ravaniroshan.github.io/obsidian-music-windows/

Requirements: Windows 10/11 x64. Unsigned build: SmartScreen may show "Windows protected your PC" → *More info* → *Run anyway*.

## What's fixed since v3.6.0
- **JioSaavn playback in the Electron app** — the URL decryption now uses a pure-JavaScript DES-ECB implementation that works in both Node and Electron (Electron's BoringSSL has no 3DES, Node's OpenSSL has no single DES). Verified live: 320 kbps AAC substitution works in the app.
- The Account dialog now reports when the sign-in window was closed or Google's sign-in page could not be loaded.
- YouTube Music search retries an empty/failed filtered search once.

## What's new
- **GitHub Pages website** at https://ravaniroshan.github.io/obsidian-music-windows/ with feature showcase, real app screenshots, direct downloads, SHA-256 hashes, install steps and FAQ (`website/`, deployed by `.github/workflows/pages.yml`).
- `scripts/capture-screenshots.mjs` to regenerate the website screenshots from the running app.
- `tests/unit/des.test.ts` for the DES implementation.

## Everything else from v3.6.0
See the [v3.6.0 release notes](https://github.com/RavaniRoshan/obsidian-music-windows/releases/tag/v3.6.0) and `CHANGELOG.md`: self-reliant first-run bootstrap, optional Google sign-in dialog, data & storage manager, uninstall data-removal option, custom DNS (IPv4-first + DoH), HLS/DASH playback, Dolby Atmos, 16-band PEQ, DBFB, Hi-Res, device profiles, Surround+/Crossfeed/Tube Warmth/HDR Dynamics/Loudness, AutoMix, Spotify Canvas, Discovery reel with best-part detection, Songkick artist shows, playlist sorting/covers/favorite artists, word-level lyrics animation, playback speed, auto-update, deep links, file associations, Jump List, Media Session API and the `design.md` design system.

## License
GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
