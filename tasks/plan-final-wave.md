# Final wave plan (v3.6.0)

## Not-implemented features found in the audit

From `docs/FEATURE_MAP_FULL.md` §K and a fresh code audit:

| # | Feature | Android evidence | Decision for Windows |
|---|---|---|---|
| 1 | DSP SBC (Bluetooth SBC input conditioning) | `core/audio/dsp/SbcEngine.kt` (190) | **Implement** in the Web Audio graph: 15-band conditioning curve, +Hi-Res air scaling, HF crest compressor (sampled band split), −1 dB headroom trim |
| 2 | Output PCM mode (16-bit / 32-bit float) | `OutputPcmMode.kt`, `PrecisionAudioSink.kt` | **Implement as exposed setting** with UI (Web Audio is 32-bit float internally; setting drives a soft limiter/dither note) |
| 3 | Custom DNS (IPv4-first, DoH fallback) | `core/network/NetworkModule.kt` `ObsidianDns` | **Implement** in main process: `ObsidianDns` lookup + undici `Agent` + global `fetch` override + `dns.setDefaultResultOrder('ipv4first')` |
| 4 | Wi-Fi-only downloads | `download_wifi_only` pref, `downloadsAllowedNow` | **Implement** via Windows WinRT network cost detection (PowerShell, cached) |
| 5 | Voice search | `features/search/VoiceSearchManager.kt` | Not available in Electron (no speech recognition engine) — documented N/A; keyboard search + click focus remain |
| 6 | Android-only surfaces | widgets, Android Auto, lock screen, Instagram share, APK updater, haptics, storage permissions, battery prompt, deep-link intents | N/A on Windows; equivalents already present: tray, media keys, taskbar buttons, notifications, Media Session API, Jump List, `obsidian://`, file associations, electron-updater, story-card PNG export |
| 7 | Spotify Canvas live lookup | `SpotifyCanvas.kt` | Implemented; needs a Spotify login (cannot be automated) |
| 8 | Monochrome session | Cloudflare Turnstile | Implemented; add startup auto-renew attempt when Native Lossless is selected |
| 9 | Self-reliance / first-run data | Android auto-creates DB, prefs, Liked Songs, Downloads, caches | **Implement** first-run bootstrap (see Task S1) |
| 10 | Uninstall data removal option | Android uninstall removes app data | **Implement** NSIS `customUnInstall` prompts (app data + downloaded music) + in-app data management |
| 11 | Google sign-in UI | `YouTubeLoginDialog.kt` | **Implement** polished optional Account dialog with Google sign-in button (existing login window kept) |
| 12 | Design system document | (Android Compose theme) | **Create** `design.md` (Obsidian Glass) inspired by Spotify / YouTube Music research |
| 13 | UI polish / animations | Compose animations | Refine tokens, add motion tokens, focus rings, skeleton shimmer, artwork fade, modal/menu transitions (Radix data-state), equalizer bars, etc. |
| 14 | Thorough E2E coverage of UI/UX animations and real flows | Android Compose UI tests | **Add** E2E specs: first-run bootstrap, account dialog, animations, keyboard shortcuts + deep links, data management, SBC/PCM DSP, release installer checks |

## Tasks

### Phase A: Self-reliance & data lifecycle
- [ ] A1: first-run bootstrap module + IPC + tests (creates Liked Songs, Downloads folder, dirs, enables JioSaavn by default, scans local folders, warms home cache, auto-renews Monochrome, auto-syncs YouTube library when stale)
- [ ] A2: data management IPCs (`app:storageInfo`, `app:clearCache`, `app:removeAllData`, `app:openDataFolder`) + Profile UI (Danger zone) + tests
- [ ] A3: NSIS uninstall prompts (`build/installer.nsh`, `nsis.include`), `deleteAppDataOnUninstall: false`; docs + unit check of the script

### Phase B: Account & sign-in UI
- [ ] B1: Account dialog (AccountModal) with optional Google sign-in ("Sign in with Google" + G mark), signed-in card, sync/sign-out, expired state; sidebar chip + Profile open it; E2E

### Phase C: Remaining features
- [ ] C1: ObsidianDns (IPv4-first, DoH fallback, caches) + undici fetch override + tests
- [ ] C2: DSP SBC + Hi-Res air scaling + PCM output mode UI + tests + E2E
- [ ] C3: Wi-Fi-only downloads (WinRT network cost, cached) + tests
- [ ] C4: Monochrome startup auto-renew + "paste session token" fallback? (keep auto-renew + retry)

### Phase D: Design system & UI polish
- [ ] D1: `design.md` (Obsidian Glass design system; Spotify + YouTube Music research citations)
- [ ] D2: CSS tokens/motion/focus/skeleton/artwork fade + component polish + animation checks

### Phase E: Testing & release
- [ ] E1: New E2E specs + run full suites (typecheck, lint, unit, live, E2E incl. packaged)
- [ ] E2: Docs (FEATURE_MAP_FULL, VERIFICATION, README, CHANGELOG, release notes) + version 3.6.0
- [ ] E3: Package, verify packaged exe, publish GitHub release v3.6.0, push commits
