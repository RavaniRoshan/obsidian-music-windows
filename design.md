---
version: alpha
name: Obsidian Glass
description: 'A dark cinematic music-player system for Windows: pure-black canvas, warm "Molten" neutral accent, artwork-tinted surfaces, oversized SF Pro display typography, frosted-glass overlays and a quiet, dense desktop layout. The marketing website uses a companion "Light Pulse editorial" treatment (deep violet surface, vivid purple accent, oversized editorial type).'
colors:
  # ── App: brand / accents
  primary: "#aea69b"
  primary-light: "#f0ebe1"
  primary-dark: "#8a8275"
  secondary: "#b0b8c8"
  tertiary: "#ffffff"
  on-surface: "#ffffff"
  # ── App: dark surfaces (default)
  canvas: "#000000"
  surface: "#121212"
  surface-2: "#1a1a1a"
  surface-3: "#242424"
  glass-bg: "rgba(18,18,18,0.72)"
  glass-border: "rgba(255,255,255,0.07)"
  border: "#1f1f1f"
  border-alt: "#2a2a2a"
  overlay: "rgba(0,0,0,0.65)"
  # ── App: text
  text: "#ffffff"
  text-secondary: "#b0b8c8"
  muted: "#6b7280"
  disabled: "#3a3d50"
  # ── App: light theme
  light-canvas: "#f7f7fa"
  light-surface: "#ffffff"
  light-surface-2: "#f4f4f8"
  light-surface-3: "#eaeaf0"
  light-glass-bg: "rgba(255,255,255,0.78)"
  light-glass-border: "rgba(0,0,0,0.07)"
  light-border: "#e8e8ee"
  light-border-alt: "#dedee6"
  light-text: "#0e0e14"
  light-text-secondary: "#5c6070"
  light-muted: "#8a90a0"
  # ── App: semantic
  error: "#ff4d4f"
  success: "#2ecc71"
  liked: "#ff5c7a"
  # ── Marketing website (Deezer Light Pulse inspired)
  web-surface: "#0f0d13"
  web-surface-2: "#16131c"
  web-surface-3: "#1a1622"
  web-surface-4: "#221c2e"
  web-primary: "#a238ff"
  web-primary-bright: "#b95cff"
  web-primary-deep: "#6b1fb8"
  web-primary-soft: "rgba(162,56,255,0.16)"
  web-text: "#fdfcfe"
  web-muted: "#a7a1b0"
  web-muted-2: "#77727d"
  web-border: "rgba(253,252,254,0.12)"
  web-border-strong: "rgba(253,252,254,0.22)"
  web-error: "#d92d20"
typography:
  hero-display:
    fontFamily: "SF Pro Display"
    fontSize: 68px
    fontWeight: 700
    lineHeight: 0.92
    letterSpacing: -0.035em
  page-title:
    fontFamily: "SF Pro Display"
    fontSize: 34px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.01em
  page-title-lg:
    fontFamily: "SF Pro Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.01em
  section-title:
    fontFamily: "SF Pro Display"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.01em
  stat-number:
    fontFamily: "SF Pro Display"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: 0em
  lyric-line:
    fontFamily: "SF Pro Display"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.01em
  body:
    fontFamily: "SF Pro UI"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0em
  body-sm:
    fontFamily: "SF Pro UI"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 19px
    letterSpacing: 0em
  label:
    fontFamily: "SF Pro UI"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.02em
  micro-caps:
    fontFamily: "SF Pro UI"
    fontSize: 10.5px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.18em
  web-display:
    fontFamily: "SF Pro Display"
    fontSize: 106px
    fontWeight: 700
    lineHeight: 0.87
    letterSpacing: -0.065em
  web-headline:
    fontFamily: "SF Pro Display"
    fontSize: 88px
    fontWeight: 700
    lineHeight: 0.98
    letterSpacing: -0.05em
  web-body:
    fontFamily: "SF Pro UI"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0em
rounded:
  none: 0px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 18px
  card: 18px
  artwork: 12px
  hero: 28px
  full: 9999px
spacing:
  xxs: 2px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 28px
  xl: 56px
  xxl: 96px
  sidebar-expanded: 228px
  sidebar-collapsed: 68px
  titlebar: 38px
  now-playing-bar: 86px
  queue-drawer: 380px
  content-max: 1180px
components:
  button-primary:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.canvas}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.full}"
    padding: "10px 20px"
  button-secondary:
    backgroundColor: "rgba(255,255,255,0.08)"
    textColor: "{colors.text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.full}"
    padding: "10px 20px"
  button-accent:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.canvas}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.full}"
    padding: "10px 20px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.full}"
    padding: "0px"
  pill:
    backgroundColor: "rgba(255,255,255,0.06)"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 12px"
  pill-active:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.canvas}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 12px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.card}"
    padding: "16px"
  card-hover:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.card}"
    padding: "16px"
  modal:
    backgroundColor: "{colors.glass-bg}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "20px"
  dropdown:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.lg}"
    padding: "6px"
  input:
    backgroundColor: "rgba(0,0,0,0.35)"
    textColor: "{colors.text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  sidebar:
    backgroundColor: "rgba(18,18,18,0.6)"
    textColor: "{colors.text-secondary}"
    typography: "{typography.body}"
    width: "228px"
    collapsedWidth: "68px"
  nav-item-active:
    backgroundColor: "linear-gradient(to right, rgba(174,166,155,0.25), transparent)"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  web-button-primary:
    backgroundColor: "{colors.web-primary}"
    textColor: "{colors.tertiary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.lg}"
    padding: "12px 32px"
  web-card:
    backgroundColor: "{colors.web-surface-3}"
    textColor: "{colors.web-text}"
    typography: "{typography.web-body}"
    rounded: "{rounded.lg}"
    padding: "24px"
  web-section:
    backgroundColor: "{colors.web-surface}"
    textColor: "{colors.web-text}"
    typography: "{typography.web-body}"
    padding: "96px 24px"
---

# Obsidian Glass

## Overview
Obsidian Music for Windows presents as a dark, cinematic music studio: a pure-black canvas with layered charcoal surfaces, a warm neutral "Molten" accent (`#aea69b`) used sparingly, and SF Pro type that ranges from 10.5 px micro-labels to 68 px display statements. Depth comes from artwork-tinted gradients, hairline borders (`rgba(255,255,255,0.07)`) and frosted-glass overlays rather than heavy shadows. The interface is desktop-first: a persistent left sidebar, a wide scrollable content stage, a fixed 86 px now-playing bar, and a full-screen player with a lyrics panel and a queue drawer. The marketing website continues the brand with a deeper violet-black surface, a vivid `#a238ff` accent and oversized editorial typography, with section rules and open spacing inspired by f13.com.

## Colors
- **Primary / Molten (`#aea69b`)** is the single accent: active navigation, switch "on" state, selected chips, progress fill, active lyric line and focus rings. It is deliberately desaturated so artwork remains the color source.
- **Surfaces (dark, default):** canvas `#000000`, cards `#121212`, elevated/hover `#1a1a1a`, sheets `#242424`; glass `rgba(18,18,18,0.72)` with border `rgba(255,255,255,0.07)`.
- **Text:** `#ffffff` primary, `#b0b8c8` secondary, `#6b7280` muted, `#3a3d50` disabled.
- **Semantics:** danger `#ff4d4f`, success `#2ecc71`, liked `#ff5c7a`.
- **Light theme:** canvas `#f7f7fa`, cards `#ffffff`, text `#0e0e14`; toggled via `data-theme="light"` (follow system via `appearance_theme_mode`).
- **Website:** surface `#0f0d13`, cards `#1a1622`, elevated `#221c2e`, purple `#a238ff` (hover `#b95cff`, deep `#6b1fb8`), text `#fdfcfe`, muted `#a7a1b0`, border `rgba(253,252,254,0.12)`.

## Typography
Two bundled fonts from the upstream project power the app: **SF Pro Display** (`obsidian_display_*`, weights 400–900) for headings, stats, lyrics and album titles, and **SF Pro UI** (`obsidian_sans.ttf`) for body text. **SF Pro Rounded** is available for friendly display moments. The marketing site uses the same fonts as subset WOFF2 files. The hero scales up to 106 px with a 0.87 line height and −0.065 em tracking. Section titles scale from 44 to 88 px.

Small labels are uppercase with 0.12–0.22 em tracking; numbers use `font-variant-numeric: tabular-nums`; headings use `text-wrap: balance`.

## Layout
- **Title bar:** 38 px, frameless, drag region, window controls, current track title.
- **Sidebar:** 228 px expanded / 68 px collapsed icon rail; logo + collapse toggle, 8 nav items (Home, Search, Discover, Library, History, Equalizer, Sources, Profile & Settings), optional account chip, "Your library" stats.
- **Content stage:** centered, max-width 1180 px, 32 px page padding; pages enter with a Motion fade/rise (8 px, 180 ms).
- **Now-playing bar:** 86 px fixed at the bottom: 54 px artwork, title/artist/quality line, like, transport, seek, volume, lyrics, queue, expand.
- **Full player overlay:** below the title bar; blurred artwork backdrop; artwork up to 380 px; Lyrics/Queue/Download/Add to playlist tabs; seek; shuffle/repeat/like/sleep timer/speed; transport; volume.
- **Queue drawer:** 380 px wide on the right, above the player overlay.
- **Dialogs:** centered Radix Dialog, `max-w-lg` by default.

## Elevation & Depth
Elevation is expressed with surface lightness (`#000000 → #121212 → #1a1a1a → #242424`) plus 1 px borders; shadows are used only on artwork, modals and the playing button. Glass surfaces rely on `backdrop-filter: blur(24px) saturate(160%)`. The full player uses the current artwork as a blurred, darkened backdrop (Spotify-style artwork-driven color) and the website hero uses violet radial glows.

## Shapes
Rounded and controlled: inputs `12px`, buttons and pills full-circle (`9999px`), cards `18px`, artwork `12px` in rows and `28px` in the player, modals `16px`, feature icons `12px` squares. No hard angular corners.

## Components
Radix UI primitives in `src/renderer/src/components/ui.tsx`:
- **`IconButton`** — circular 28/36/44 px with Radix Tooltip, `aria-label`, `aria-pressed`; accent background when active.
- **`Pill`** — filter chip; active = accent background with black text.
- **`Toggle`** — Radix Switch (44×24), accent when checked, disabled 40%.
- **`Modal`** — Radix Dialog: `black/65` overlay, glass content, title, `aria-label="Close"` button, Esc/outside close, `animate-fade-in` / `animate-slide-up`.
- **`DropdownMenu` / `ContextMenu`** — `MenuItemDef` items (label, icon, onSelect, disabled, danger, separator, hint); used for track "⋯" menus, right-click menus, sleep timer, speed, lyrics providers.
- **`Tooltip`** — Radix Tooltip, 450 ms delay; `TooltipProvider` at the app root.
- **`EmptyState`, `Spinner`, `SectionTitle`, `PlayPauseBars`, `Kbd`.**
- **Feature components:** `TrackRow`, `BrowseCard`, `NowPlayingBar`, `FullPlayer`, `LyricsPanel`, `QueuePanel`, `DiscoveryReel`, `LibraryImportBar`, `ActiveDownloads`, `UpdateBanner`, `AccountDialog`, `StorageManager`, `TitleBar`, `Sidebar`, `Toasts`.

## Motion
- Easing `--ease-obsidian: cubic-bezier(0.22, 1, 0.36, 1)`; durations 150 ms (hover/color), 220 ms (page/dialog/menu), 320 ms (lyric pop).
- Page transitions: Motion (`motion/react`) initial `{opacity: 0, y: 8}` → `{opacity: 1, y: 0}` over 180 ms.
- Dialogs/menus: `animate-fade-in` overlay, `animate-slide-up` content.
- Lyrics: active line scales in; word-synced lines fill word by word (`[data-word-state=sung|current|upcoming]`); Kinetic scales the current word 1.12× and pops the line; Timeline adds a rail + progress bar; unfocused lines blur when enabled.
- Equalizer bars (`PlayPauseBars`) animate scaleY in the now-playing bar and active track row.
- Skeletons shimmer (`.skeleton`); artwork images fade in (`.artwork-img`).
- Reduced motion: `prefers-reduced-motion` and the in-app **Reduced effects** setting (`data-reduced-effects="true"`) collapse animations.

## Collapsible sidebar (Spotify Web inspiration)
Research: [Spotify community — "Desktop: New Your Library sidebar"](https://community.spotify.com/forum/en/discussion/comment/5578521) describes a collapsed library view ("only art covers") to maximize the browsing area, a regular width view and an expanded view, plus an arrow button at the top to expand and clicking the heading to collapse.

Implementation (`src/renderer/src/components/Sidebar.tsx`):
- Expanded 228 px ↔ collapsed 68 px icon rail, animated 300 ms with `--ease-obsidian`.
- Toggle button in the header (`aria-label="Collapse sidebar"` / `"Expand sidebar"`, `aria-expanded`) or `Ctrl+B`; state stored in `sidebar_collapsed` and restored on next launch.
- Collapsed rail: logo, expand button, centered nav icons with a 3 px accent bar on the active item, avatar-only account button; hidden text labels and stats card.
- Every collapsed item has a Radix Tooltip on the right and keeps its `aria-label`; `aria-current="page"` marks the active route.

## Marketing website

The GitHub Pages site introduces the Windows player and offers a direct installer and portable download. Start with a two-column hero on desktop: product copy and downloads on the left, an actual app preview on the right. Stack them on small screens. Follow with capabilities, the full screenshot gallery, downloads, release information, changelog, and FAQ.

- **Palette and type:** violet-black `#0f0d13`, elevated `#221c2e`, off-white `#fdfcfe`, muted `#a7a1b0`, and purple `#af50ff` for the primary download. Use the project's display and body typefaces in WOFF2. Let large headlines, fine rules, and open spacing define the layout.
- **Images:** use the original record-groove backdrop and the real app window. The hero switches between the full player, discovery feed, and equalizer. The gallery uses 800 px WebP previews and links to the full-size PNGs for inspection. The player's demo cover and the 1200 × 630 social card are in `website/assets/marketing/`.
- **Motion:** focus entry motion on the player, with a short dissolve when changing previews. The background moves with scroll on supported desktop browsers. Follow the system reduced-motion preference for all motion.
- **Capture:** After building the app, run `node scripts/capture-screenshots.mjs --local-only` on a display that can fit a 1603 × 1028 window. Omit `--local-only` to refresh the catalog screenshots as well.
- **Release and verification:** GitHub Pages serves `website/` using `.github/workflows/pages.yml`. Use `python3 tests/site/run_site_test.py` for desktop and mobile browser checks.

## Interaction patterns
- Track rows: hover actions + right-click context menu + "⋯" dropdown (Play, Play next, Add to queue, Add to playlist, Download, Add/Remove from Liked Songs, Remove).
- Album/artist/playlist cards: hover-reveal play overlay, tooltip "Open …".
- Search: typeahead suggestions (queries + songs), filter chips (All / Songs / Videos / Albums / Artists / Playlists), recently opened from search, recent queries.
- Discover: List (grid) and Reel (vertical snap cards with best-part chip, 3-line lyric preview, play best part, like/playlist/queue/download/artist/not interested/save story card).
- Full player: quality chip opens the Audio pipeline diagnostics; Lyrics/Queue tabs; sleep timer and playback speed menus; like, download, add to playlist.
- Keyboard: `Space` play/pause, `←/→` seek 5 s (`Shift` 30 s), `↑/↓` volume, `N` next, `P` previous, `L` like, `F` toggle full player, `Ctrl+B` collapse/expand sidebar.
- Windows shell: tray menu + now-playing tooltip, global media keys, taskbar thumbnail buttons, notification on track change, Jump List tasks (Search / Library / Discover), `obsidian://` links (`play`, `search`, `library`, `discover`, `equalizer`, `sources`, `liked`), audio file associations, close-to-tray, launch at login, auto-update.

## Accessibility
- Icon-only buttons always carry `aria-label` (equal to the tooltip label); switches use `role="switch"` + `aria-checked` + `aria-label`; dialogs use Radix Dialog (`role="dialog"`, focus trap, Escape); toasts are `aria-live="polite"` with `role="status"`.
- `:focus-visible` accent outline on interactive elements; inputs replace it with a focus border.
- `prefers-reduced-motion` and the in-app "Reduced effects" setting disable animation.
- WCAG AA contrast targets on both palettes; keyboard reachable navigation.

## Performance
- No heavy blur on scrolling content; blur only on the player backdrop, modal glass, and overlays.
- Tracks list capped at 500 rows with a filter; icons 14–26 px; Tailwind compiled to static CSS; no runtime CSS-in-JS.
- Stream proxy + Web Audio graph is small (15 EQ bands, 16 PEQ bands, one convolver); `will-change: transform` only on animated lyric lines.
- Website images declare width/height, lazy load below the fold and use `decoding="async"`.

## Implementation map
| Concern | File |
|---|---|
| Tokens, base styles, keyframes | `src/renderer/src/index.css` |
| Radix primitives | `src/renderer/src/components/ui.tsx` |
| Class helper | `src/renderer/src/lib/cn.ts` |
| Formatting helpers | `src/renderer/src/lib/format.ts` |
| Story card canvas | `src/renderer/src/lib/storyCard.ts` |
| Theme switching | `src/renderer/src/stores/appStore.ts` (`applyTheme`) |
| Sidebar (collapsible) | `src/renderer/src/components/Sidebar.tsx` |
| Player bar / full player | `src/renderer/src/components/NowPlayingBar.tsx`, `FullPlayer.tsx` |
| Lyrics panel | `src/renderer/src/components/LyricsPanel.tsx` |
| Discover / reel | `src/renderer/src/pages/DiscoverPage.tsx`, `components/DiscoveryReel.tsx` |
| Account dialog | `src/renderer/src/components/AccountDialog.tsx` |
| Storage manager | `src/renderer/src/components/StorageManager.tsx` |
| Website | `website/index.html`, `website/styles.css`, `website/script.js` |
| Website test | `tests/site/test_site.py`, `tests/site/run_site_test.py` |

## Do's and Don'ts
- Do use the Molten accent only for active/selected/primary states — never as a large background.
- Do let artwork drive the player background (blurred, darkened) instead of hard-coded gradients.
- Do keep surfaces within the 4-step dark ladder and use hairline borders for separation.
- Do keep every icon-only control labelled and every list row keyboard/context-menu reachable.
- Do respect `prefers-reduced-motion` and the in-app reduced-effects setting.
- Do use the website's purple (`#a238ff`) only for its primary CTA and active accents; everything else is white/grey on `#0f0d13`.
- Don't mix the app's Molten palette with the website's purple accent in the same surface.
- Don't introduce bright secondary hues that compete with the accent.
- Don't use `transition-all`; list properties explicitly (`transition-colors`, `transition-[transform,opacity]`).
- Don't over-round cards beyond 18 px (artwork in the player: 28 px).
- Don't rely on dense multi-column dashboards — keep content max-width 1180 px and generous whitespace.

## External guidance applied
UI work in the final wave followed three installed agent skills plus the Web Interface Guidelines:
- **`winui-app` (openai/skills)** — Windows design principles adopted: light/dark by default, accessible semantics, no double-card nesting, explicit scroll ownership, responsive shell + page. (The app is Electron, not WinUI 3.)
- **`webapp-testing` (anthropics/skills)** — Python Playwright tests for the website (`tests/site/test_site.py`, `npm run test:site`).
- **`web-design-guidelines` (Vercel Web Interface Guidelines)** — aria-live toasts, explicit transitions, `overscroll-behavior: contain`, `text-wrap: balance`, image dimensions/lazy loading, focus-visible rings, semantic buttons, confirmation for destructive actions.
- **`winui-design`** was requested from `microsoft/win-dev-skills` but no longer exists there (the repo now only ships WinDbg skills).
