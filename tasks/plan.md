# Implementation Plan: Obsidian Music for Windows — final wave

## Overview
Take the Windows port from "everything major ported" to a complete, publishable product:
fill every remaining feature gap that can exist on Windows, harden the Electron shell like shipping
desktop apps, publish to GitHub (public repo, CI, GitHub Releases with the Windows installer), and
document everything.

## Architecture Decisions
- The app stays an Electron app (web UI in Chromium + Node main process) — the best approach for this
  UI/audio stack; it is a full Windows app (NSIS installer, portable exe, tray, media keys, taskbar,
  notifications, protocol handler, jump list).
- HLS/DASH are played by decoding through ffmpeg in the local stream proxy (same mechanism as the
  Dolby Atmos transcode) instead of adding hls.js.
- AutoMix analysis happens in the main process (ffmpeg → raw PCM → energy/onset/BPM) and is cached in
  SQLite (`track_analysis`), so the renderer only runs the planner on cached numbers.
- Spotify Canvas tokens are harvested with a hidden BrowserWindow exactly like the Android WebView
  (`SpotifyToken.kt`), using the user's `sp_dc` cookie; the canvas video URL is found through the
  same Spotify web-player endpoints.
- Playlist covers and custom artwork live under `<userData>/covers`, served through the existing
  `obsidian://artwork` protocol (extended to that directory).
- Auto-update uses `electron-updater` with GitHub Releases publishing (electron-builder `publish`).

## Task List

### Phase 1: Release infrastructure
- [ ] Task 1: CI workflow (typecheck, lint, unit tests, build) + release workflow
- [ ] Task 2: Auto-update via electron-updater + GitHub publish config + update UI
- [ ] Task 3: Shell hardening: protocol/deep links, file associations, jump list, permission handler,
      media session, crash logging, IPC input validation

### Phase 2: Remaining features
- [ ] Task 4: HLS/DASH playback through the ffmpeg transcode proxy + tests
- [ ] Task 5: DSP extras: PEQ (5 bands), Analog Bass Pultec model, DBFB modes, loudness reference
      phon, Hi-Res mode, device profiles, PCM output mode label + tests
- [ ] Task 6: Playlist extras: sorting, custom cover from image, favourite artists collection + tests
- [ ] Task 7: AutoMix: track analysis (BPM/energy) in main, planner, renderer integration + tests
- [ ] Task 8: Spotify Canvas: sp_dc connect window, token harvest, canvas lookup, video artwork + tests
- [ ] Task 9: Discovery reel: vertical feed, best-part playback, lyric previews, story card export + tests
- [ ] Task 10: Lyrics animations: fluid/kinetic styles (animated word reveal) + tests

### Phase 3: Documentation, verification, publishing
- [ ] Task 11: Update docs (feature map, verification, README, CHANGELOG, architecture)
- [ ] Task 12: Full verification (typecheck, lint, unit, live, E2E incl. packaged) and final packaging
- [ ] Task 13: Create GitHub release v3.5.4 with installer + portable exe + latest.yml; verify public
      repo and release assets
- [ ] Task 14: Push final commits and verify remote state

## Risks and Mitigations
| Risk | Impact | Mitigation |
|------|--------|------------|
| Spotify Canvas requires a real Spotify login (sp_dc) | Med | Unit-test parsers + cookie/token helpers; UI hides Canvas unless connected |
| AutoMix BPM detection inaccuracies | Med | Clamp tempo ratio 0.95–1.05; fall back to plain crossfade when analysis is unavailable |
| GSAP/Web Audio graph breakage when adding nodes | High | Extend existing DSP E2E test with every new node |
| GitHub release upload time for ~350 MB | Low | Upload both exes + latest.yml + blockmap with `gh release create` |
| Auto-update in unpackaged dev mode | Low | Only enable `autoUpdater` when `app.isPackaged`; fallback GitHub API check |

## Open Questions
- None blocking; version stays 3.5.4 (matching upstream) with tag `v3.5.4`.
