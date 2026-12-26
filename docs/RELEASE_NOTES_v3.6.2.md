# Obsidian Music for Windows — v3.6.2

A Windows desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) (GPL-3.0), built with Electron 45, React 19, TypeScript, Tailwind CSS 4 and Radix UI.

Website: https://ravaniroshan.github.io/obsidian-music-windows/

## Downloads

| File | What it is |
|---|---|
| `ObsidianMusic-3.6.2-x64.exe` | Windows installer (NSIS, per-user, choose install folder, desktop + Start menu shortcuts) |
| `ObsidianMusic-3.6.2-portable.exe` | Portable single executable — no install |
| `latest.yml` | Update manifest used by the in-app auto-updater |

Requirements: Windows 10/11 x64. Unsigned build: SmartScreen may show "Windows protected your PC" → *More info* → *Run anyway*.

## What's fixed since v3.6.1
- "Remove all app data" now cancels pending background warm-up tasks (home cache prefetch, YouTube Music auto-sync, Monochrome renewal) and waits for running ones to settle before deleting, so nothing is re-written after removal.
- `probeWithFfmpeg` falls back to parsing `ffmpeg -i` output when ffprobe is unavailable.
- CI: live-network E2E specs are skipped on GitHub runners with `OBSIDIAN_SKIP_LIVE_E2E=1`; workflows ensure the bundled ffmpeg is installed; ESLint ignores the static website.

## Everything else
See the [v3.6.1](https://github.com/RavaniRoshan/obsidian-music-windows/releases/tag/v3.6.1), [v3.6.0](https://github.com/RavaniRoshan/obsidian-music-windows/releases/tag/v3.6.0) and [v3.5.4](https://github.com/RavaniRoshan/obsidian-music-windows/releases/tag/v3.5.4) release notes and `CHANGELOG.md`.

## License
GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
