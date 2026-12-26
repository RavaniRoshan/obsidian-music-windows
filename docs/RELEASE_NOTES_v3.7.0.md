# Obsidian Music for Windows — v3.7.0

A Windows desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) (GPL-3.0), built with Electron 45, React 19, TypeScript, Tailwind CSS 4 and Radix UI.

Website: https://ravaniroshan.github.io/obsidian-music-windows/

## Downloads

| File | What it is |
|---|---|
| `ObsidianMusic-3.7.0-x64.exe` | Windows installer (NSIS, per-user, choose install folder, desktop + Start menu shortcuts) |
| `ObsidianMusic-3.7.0-portable.exe` | Portable single executable — no install |
| `latest.yml` | Update manifest used by the in-app auto-updater |

Requirements: Windows 10/11 x64. Unsigned build: SmartScreen may show "Windows protected your PC" → *More info* → *Run anyway*.

## What's new since v3.6.2
- **Collapsible sidebar** (inspired by Spotify Web's "Your Library" sidebar): collapse the sidebar to a 68 px icon rail with the button in the sidebar header or `Ctrl+B`; every nav icon keeps working with tooltips, the account avatar stays reachable, and the collapsed/expanded state is remembered across launches.
- Sidebar nav buttons expose `aria-label`s and `aria-current="page"` for accessibility.
- `design.md` now documents the sidebar collapse behaviour and its source.
- New E2E test for the sidebar (collapse, tooltips, navigation, Ctrl+B, persistence).

Everything from v3.6.2 and earlier is included: self-reliant first-run bootstrap, optional Google sign-in dialog, data & storage manager, uninstall data-removal option, custom DNS, HLS/DASH, Dolby Atmos, full DSP chain (15-band EQ, 16-band PEQ, SBC, Surround+, Crossfeed, Tube Warmth, HDR Dynamics, Loudness, device profiles), AutoMix, Spotify Canvas, Discovery reel with best-part detection, Songkick artist shows, 16 lyrics providers with word-level animation, downloads with tags, YouTube/Spotify imports, auto-update, deep links, file associations, Jump List, Media Session API.

## Verification
- 395 unit/integration tests, 23 live network tests, 30 Playwright Electron E2E tests (including the packaged exe) — see `docs/VERIFICATION.md`.
- Silent installer/uninstaller verification: `npm run verify:installer`.

## License
GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
