# Notices

## Upstream project

This application is a personal Windows port of **Obsidian Music** for Android, by Varun7009:

- Source: https://github.com/Varun7009/Obsidian-Music
- Version ported: 3.5.4 (versionCode 18), commit `4fb343803a59d0837329b1170f4e1032d7decd79`
- License: GNU General Public License v3.0 (see `LICENSE`)

The Android app's architecture, data model, source protocols, quality ranking, lyrics provider
order, DSP presets and UI design were studied and re-implemented in TypeScript/React/Electron.
All reverse-engineering notes are in `docs/REVERSE_ENGINEERING.md`.

## Third-party components used by the Windows port

| Component | License | Use |
|---|---|---|
| Electron 45 | MIT | Desktop shell (Chromium 156, Node 24) |
| React 19, React DOM | MIT | UI |
| Vite 8, electron-vite 6 | MIT | Build tooling |
| Tailwind CSS 4 | MIT | Styling |
| Zustand 5 | MIT | State stores |
| lucide-react | ISC | Icons |
| youtubei.js 18.3.0 | MIT | YouTube Music catalogue and client fallback |
| yt-dlp (`yt-dlp.exe`, 2026.12.12) | Unlicense | YouTube stream URL extraction |
| bgutils-js 4.0.3 | MIT | BotGuard support (available, not required by default) |
| jsdom | MIT | BotGuard DOM environment dependency |
| music-metadata 13.8.0 | MIT | Local file tags and cover extraction |
| ffmpeg-static 5.3.0 (ffmpeg) | GPL/LGPL (see ffmpeg license) | Download tagging / remuxing |
| node:sqlite (Node 24) | MIT | SQLite database |
| electron-builder 26 | MIT | Windows installer / portable packaging |
| Vitest 5, Playwright 1.66 | MIT / Apache-2.0 | Tests |

## Fonts

The UI uses the font files bundled in the upstream Android project's `app/src/main/res/font/`
(SF Pro Display in 5 weights, SF Pro Rounded, SF Pro Android UI). They are included for
personal use exactly as the upstream project ships them.

## Not affiliated

Obsidian Music is an independent third-party audio player and client. It is not affiliated with,
endorsed by, or connected to YouTube, Google, Spotify, or any third-party service. Media is
streamed from public APIs that the user configures, for personal use only.
