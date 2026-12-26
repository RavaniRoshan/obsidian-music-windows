# Task checklist

## Phase 1: Release infrastructure
- [x] Task 1: CI workflow + release workflow
- [x] Task 2: Auto-update via electron-updater + GitHub publish config + update UI
- [x] Task 3: Shell hardening: protocol/deep links, file associations, jump list, permission handler, media session, crash logging, IPC validation

## Phase 2: Remaining features
- [x] Task 4: HLS/DASH playback through the ffmpeg transcode proxy + tests
- [x] Task 5: DSP extras: PEQ, Analog Bass Pultec, DBFB, loudness phon, Hi-Res, device profiles, PCM mode + tests
- [x] Task 6: Playlist extras: sorting, custom cover, favourite artists + tests
- [x] Task 7: AutoMix: main-process analysis (BPM/energy), planner, renderer integration + tests
- [x] Task 8: Spotify Canvas: sp_dc connect, token harvest, canvas lookup, video artwork + tests
- [x] Task 9: Discovery reel: vertical feed, best-part, lyric preview, story card export + tests
- [ ] Task 10: Lyrics animations: fluid/kinetic animated styles + tests

## Phase 3: Documentation, verification, publishing
- [ ] Task 11: Update docs (feature map, verification, README, CHANGELOG, architecture)
- [ ] Task 12: Full verification (typecheck, lint, unit, live, E2E incl. packaged) + final packaging
- [ ] Task 13: GitHub release v3.5.4 with installer + portable exe + latest.yml (public)
- [ ] Task 14: Push final commits, verify remote state
