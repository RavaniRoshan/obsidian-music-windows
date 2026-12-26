# Changelog

All notable changes to Obsidian Music for Windows.

## [3.5.4] — 2026-12-26

First public Windows release. Desktop port of [Obsidian Music for Android](https://github.com/Varun7009/Obsidian-Music) v3.5.4 (versionCode 18).

### Added
- **YouTube Music catalogue**: search (Songs / Videos / Albums / Artists / Playlists), typeahead suggestions, top match, home shelves (cached), artist / album / playlist pages, lyrics tab.
- **Playback from four source types** in Android priority order: Addon servers (REST manifest, OpenSubsonic, Jellyfin), Native Lossless (Monochrome), JioSaavn, YouTube Music. Quality ladder (Low / Medium / High / Lossless / Native Lossless), track matching, ranked source racing, fallbacks and cooldowns.
- **YouTube streaming** through a bundled `yt-dlp.exe` sidecar with range probing and a verified `youtubei.js` fallback.
- **Dolby Atmos (E-AC-3/AC-3/AC-4)** playback via an ffmpeg → WAV transcode path in the local stream proxy.
- **HLS / DASH** playback through the same ffmpeg transcode path.
- **YouTube account sign-in** (embedded Google login, SAPISIDHASH account menu, saved session) with personalized Home, and **YouTube Music library sync** (Liked Songs + all user playlists).
- **Local library**: folder scanning (mp3, m4a, flac, ogg, opus, wav, aac, webm), embedded artwork cache, drag & drop import, local playlists.
- **Browse pages**: Artist (with Songkick "Upcoming shows"), Album, Remote playlist.
- **Playlists**: create/rename/delete, custom cover, sorting (Default, Title A–Z/Z–A, Date added), Liked Songs, download folders, favorite artists.
- **Downloads** to disk with embedded tags and cover art (FLAC, MP3, M4A, Opus; ffmpeg); per-playlist download folders; offline-first playback of downloaded files.
- **Lyrics** from 16 providers with LRC / enhanced LRC / TTML / karaoke parsing, ISRC identification, word-level karaoke animation, four styles (Dynamic, Classic, Kinetic, Timeline), 133-language translation, sidecar `.lrc` support and caching.
- **DSP**: 15-band equalizer with 8 Android presets + custom presets, 16-band parametric EQ, pre/post gain, bass boost (Pultec boost/cut/frequency), DBFB, device/earbud profiles with driver quality tier, 8D audio, reverb presets, spatial audio, crossfeed, Surround+, tube warmth, harmonic exciter, HDR Dynamics, loudness contour, Hi-Res mode, skip silence, bit-perfect bypass.
- **Queue**: deterministic no-repeat shuffle cycles, repeat off/all/one, queue reorder/remove/jump, play next, add to queue, radio continuation (SEARCH / HOME_FEED / SINGLE_TRACK and after PLAYLIST / REMOTE_PLAYLIST).
- **Transitions**: crossfade (1–12 s) and AutoMix (equal-power, analysis-driven, tempo match when beat grids agree), sleep timer (duration or end of track), playback speed 0.5×–2×.
- **Discover**: recommendations from YouTube Music up-next, List and Reel views, best-part detection (heatmap / lyrics chorus / fallback), lyric previews, story-card PNG export.
- **Spotify Canvas** video artwork (connect Spotify, token harvest, canvas lookup, video in the full player).
- **Imports / exports**: YouTube playlist/album/song links, Spotify playlist/album/track links (multiple links per import), Android-compatible JSON backup export/import.
- **Windows shell**: system tray with now-playing tooltip and controls, global media keys, taskbar thumbnail buttons, OS notifications, close-to-tray, launch at login, custom title bar, keyboard shortcuts, `obsidian://` deep links, audio file associations, Windows Jump List, Media Session API, auto-update via electron-updater.
- **UI**: React 19 + Tailwind 4 + Radix UI primitives + Motion, Obsidian design tokens and fonts, dark/light/system themes.
- **Data**: SQLite database (Android Room v15 table names) via `node:sqlite`; `settings.json` with Android preference key names.
- **Docs**: reverse-engineering report, exhaustive H2H feature map, architecture, sources reference, verification evidence.

### Packaging
- `ObsidianMusic-3.5.4-x64.exe` (NSIS installer, per-user)
- `ObsidianMusic-3.5.4-portable.exe` (portable)
- Bundled `yt-dlp.exe` and `ffmpeg.exe` (ffmpeg-static).

### License
- GPL-3.0 (same as upstream). Upstream attribution in `NOTICE.md`.
