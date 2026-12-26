# Obsidian Glass — Design System for Obsidian Music for Windows

This is the design contract for the Windows app. It describes the look, the tokens, the components,
the motion, and the reasoning behind them. The implementation lives in
`src/renderer/src/index.css` (tokens + primitives), `src/renderer/src/components/ui.tsx`
(Radix-based components) and the `src/renderer/src/components/**`, `src/renderer/src/pages/**` files.

## 1. Concept

**Obsidian Glass**: a dark, warm-neutral, artwork-driven interface.
It is the look of the Android Obsidian Music app (pure black canvas, "Molten" warm-grey accent,
SF Pro typography, frosted glass, rounded cards) combined with the interaction habits of the two
apps users know best for music on phones:

- **Spotify** — pure black canvas with dark-grey layered cards, one restrained accent colour, artwork-derived
  colour for the now-playing backdrop, play-on-hover cards, persistent bottom player, pill-shaped primary actions.
- **YouTube Music** — horizontal shelves and chips for discovery, a lyrics view that takes over the screen,
  the "Up next" queue, big artwork in the now-playing view, thumbs-up/like next to the track.

The result is a desktop-first layout: a persistent left sidebar, a wide scrollable content area,
a fixed now-playing bar at the bottom, and a full-screen player overlay with a lyrics panel and a queue drawer.

## 2. Research notes (inspiration)

| Source | What we took |
|---|---|
| [Spotify Design & Branding Guidelines](https://developer.spotify.com/personal/documentation/design) | Extract artwork colour for the playing view background (fallback `#191414`), keep the accent for primary actions, high contrast text |
| [r/web_design — "What's this style called (new Spotify UI)?"](https://www.reddit.com/r/web_design/comments/16aiwho/whats_this_style_called_new_spotify_ui/) | `#000` background with dark-grey cards layered above; white icons, minimal chrome |
| [Medium — Spotify UI redesign case study](https://medium.com/design-bootcamp/case-study-spotify-ui-redesign-f1e195cdb8fb) | Interface adapts to the currently playing song; one accent colour |
| [Android Police — YouTube Music Now Playing redesign](https://www.androidpolice.com/youtube-music-now-playing-redesign-android/) | Lyrics access right next to the like button, cleaner now-playing layout, real-time lyrics |
| [YouTube Music community thread](https://support.google.com/youtubemusic/thread/369550994/now-playing-screen-ui-redesign-suggestion?hl=en) | Users expect Material-style big type, chips and shelves |
| Upstream Android source (`theme/Color.kt`, `theme/Type.kt`, `Preview/*.jpg`) | The exact Obsidian palette, fonts and layout ideas |

Research was done with the Firecrawl search tool on 2026-12-26.

## 3. Colour tokens

Defined as CSS variables in `:root` (dark, default) and `[data-theme='light']`.

### Dark (default, "Obsidian")

| Token | Value | Use |
|---|---|---|
| `--bg-canvas` | `#000000` | App background (pure OLED black) |
| `--bg-surface-1` | `#121212` | Cards, sidebar, now-playing bar |
| `--bg-surface-2` | `#1a1a1a` | Elevated cards, hovered cards, menus |
| `--bg-surface-3` | `#242424` | Highest elevation (dialogs, sheets) |
| `--bg-elevated` | `rgba(24,24,24,0.86)` | Glass surfaces |
| `--text-primary` | `#ffffff` | Headlines, primary text |
| `--text-secondary` | `#b0b8c8` | Supporting text |
| `--text-muted` | `#6b7280` | Metadata, captions |
| `--text-disabled` | `#3a3d50` | Disabled text |
| `--border` | `#1f1f1f` | Hairline borders |
| `--border-alt` | `#2a2a2a` | Input borders, dividers |
| `--glass-bg` | `rgba(18,18,18,0.72)` | Modal / dropdown background |
| `--glass-border` | `rgba(255,255,255,0.07)` | Glass border |
| `--accent` ("Molten") | `#aea69b` | Primary accent (active nav, switches, progress fill) |
| `--accent-light` | `#f0ebe1` | Accent text on dark |
| `--accent-dark` | `#8a8275` | Accent pressed / borders |
| `--danger` | `#ff4d4f` | Destructive actions |
| `--success` | `#2ecc71` | Success states |

### Light

`--bg-canvas #f7f7fa`, `--bg-surface-1 #ffffff`, `--bg-surface-2 #f4f4f8`, `--bg-surface-3 #eaeaf0`,
`--text-primary #0e0e14`, `--text-secondary #5c6070`, `--text-muted #8a90a0`, `--border #e8e8ee`,
`--border-alt #dedee6`, `--glass-bg rgba(255,255,255,0.78)`.

### Accent usage rule

The accent (`--accent`) is used only for: the active navigation item indicator, switches in the "on"
state, selected chips/pills, progress fill, active lyric line, and focus rings. Everything else is
white/grey. Exactly like Spotify: one accent, used sparingly.

## 4. Typography

Bundled fonts from the Android app's `res/font` (SF Pro family):

| Family | CSS | Use |
|---|---|---|
| `SF Pro Display` (400/500/600/700/900) | `--font-display` | Headings, big titles, lyrics, numeric stats |
| `SF Pro UI` (400) | `--font-ui` | Body text (default 14 px) |
| `SF Pro Rounded` (400/700) | `--font-rounded` | Optional friendly display |

Scale in use: `10.5–11.5px` micro labels/uppercase tracking, `12–13.5px` body / rows,
`14–15px` section titles, `19px` lyric lines, `22–28px` page titles, `34px` hero/album titles.
Headings use `font-weight: 700/900` and tight tracking; labels use uppercase with `tracking-[0.18em]`–`[0.22em]`.

## 5. Layout

| Region | Size | Notes |
|---|---|---|
| Title bar | 38 px | Frameless, drag region, window controls, current track title |
| Sidebar | 228 px expanded / 68 px collapsed | Logo, collapse toggle, 8 nav items (Home, Search, Discover, Library, History, Equalizer, Sources, Profile & Settings), account chip, library stats. Collapsed = icon rail with tooltips (Spotify-style) |
| Main content | max-width 1180 px, padding 32 px | Scrollable page with Motion enter animation |
| Now-playing bar | 86 px | Artwork 54 px, title/artist/quality line, transport, seek, volume, lyrics/queue/expand |
| Full player overlay | below title bar | Blurred artwork backdrop, artwork 380 px max, lyrics panel, controls |
| Queue drawer | 380 px right | Above content and above the full player |
| Welcome / dialog width | `max-w-lg` (512 px) default; `max-w-[480px]` for the account dialog | Radix Dialog, centered |

Radius: cards `18px`, modals `16px`, artwork cards `12px` (`rounded-xl`) up to `28px` in the player,
pills and buttons are full circles.


## 5.1 Collapsible sidebar (Spotify Web inspiration)

Inspired by Spotify's "Your Library" sidebar (announced 2023): a collapse button at the top and a
collapsed rail that shows only the icons, maximizing the browsing area.

- **Expanded**: 228 px, logo + "Obsidian / Music" wordmark, labelled nav items with active gradient/ring
  and dot, account chip with name/email, "Your library" stats card.
- **Collapsed**: 68 px icon rail: logo, expand button, centred nav icons with a 3 px accent bar on the active
  item, avatar-only account chip. Every icon has a Radix Tooltip on the right and keeps its `aria-label`.
- **Toggle**: the header button (`aria-label="Collapse sidebar"` / `"Expand sidebar"`, `aria-expanded`)
  or `Ctrl+B`. Width animates over 300 ms with `--ease-obsidian`.
- **Persistence**: `sidebar_collapsed` in settings (`%APPDATA%\Obsidian Music\settings.json`), restored on next launch.
- **Research**: [Spotify community — Desktop: New Your Library sidebar](https://community.spotify.com/forum/en/discussion/comment/5578521)
  ("a collapsed library view (with only art covers) to maximize the browsing area, a regular width view,
  and an expanded view… fully collapse the sidebar by clicking on the heading").

## 6. Components (`components/ui.tsx`)

Built on **Radix UI** primitives (`radix-ui` 1.10) with Tailwind classes:

- **`IconButton`** — circular 28/36/44 px, Radix Tooltip with the label, `aria-label`, `aria-pressed`
  when toggled, active state uses the accent background.
- **`Pill`** — rounded filter/nav pill; active = accent background.
- **`Toggle`** — Radix Switch; 44×24 px, thumb slides 20 px, accent when on, disabled = 40% opacity.
- **`Modal`** — Radix Dialog: overlay `black/65`, glass content, title, close button (`aria-label="Close"`),
  optional footer; Esc/outside click closes; mounted fresh on each open (`animate-fade-in` / `animate-slide-up`).
- **`DropdownMenu`** / **`ContextMenu`** — Radix menus with `MenuItemDef` (`label`, `icon`, `onSelect`,
  `disabled`, `danger`, `separator`, `hint`). Used for the track "⋯" menu, right-click menus,
  sleep timer, playback speed, lyrics provider picker.
- **`Tooltip` / `TooltipProvider`** — Radix Tooltip, 450 ms delay.
- **`EmptyState`**, **`Spinner`**, **`SectionTitle`**, **`PlayPauseBars`** (3-bar animated equalizer), **`Kbd`**.

Feature components: `TrackRow` (index/play indicator, artwork 44 px, title/artist/album, duration,
hover actions, context menu), `BrowseCard` (156 px album/artist/playlist card),
`NowPlayingBar`, `FullPlayer`, `LyricsPanel`, `QueuePanel`, `DiscoveryReel`,
`LibraryImportBar`, `ActiveDownloads`, `UpdateBanner`, `AccountDialog`, `StorageManager`,
`TitleBar`, `Sidebar`, `Toasts`.

## 7. Motion

| Token | Value |
|---|---|
| `--ease-obsidian` | `cubic-bezier(0.22, 1, 0.36, 1)` (ease-out-expo-ish) |
| `--duration-fast` | `150ms` (hover, color changes) |
| `--duration-base` | `220ms` (page enter, dialogs, dropdowns) |
| `--duration-slow` | `320ms` (lyric pop, artwork transitions) |

Animations implemented:

- **Page transitions** — `motion` (`motion/react`) fades/rises the page content 8 px on route change.
- **Dialogs / menus** — `animate-fade-in` overlay and `animate-slide-up` content
  (keyframes in `index.css`; Radix portals mount/unmount).
- **Toasts** — slide-up, auto-dismiss after 4.2 s.
- **Lyrics** — active line scales in; word-synced lines fill word by word (`[data-word-state]`
  = `sung | current | upcoming`); Kinetic style scales the current word (`scale-[1.12]`);
  `lyric-pop` spring on the Kinetic line; Timeline shows a progress bar; unfocused lines blur when enabled.
- **Equalizer bars** (`PlayPauseBars`) — 3 bars with staggered `eq-bar` scaleY animation in the
  now-playing bar and the active track row.
- **Skeletons** — `.skeleton` shimmer.
- **Artwork** — `.artwork-img` fades in.
- **Now-playing progress** — 2 px accent line at the top edge of the bar, 150 ms width transition.
- **Reduced motion** — `[data-reduced-effects='true']` (driven by the `reduced_effects` setting)
  and `prefers-reduced-motion` collapse animations to 1 ms.

## 8. Interaction patterns

- Track rows have both hover actions and a context menu (right-click) / "⋯" menu with
  Play, Play next, Add to queue, Add to playlist, Download, Add/Remove from Liked Songs, Remove.
- Album/artist/playlist cards hover-reveal a Play overlay ("Open …" tooltips).
- Search: typeahead suggestions (queries + songs), filter chips (All / Songs / Videos / Albums / Artists / Playlists),
  recently opened from search, recent queries.
- Discover: List view (grid) and Reel view (vertical snap cards with best-part chip, lyric preview,
  play best part, story card export).
- Full player: quality chip opens the Audio pipeline diagnostics; Lyrics/Queue tabs; sleep timer and
  speed menus; like, download, add to playlist.
- Keyboard: Space play/pause, ←/→ seek 5 s (Shift 30 s), ↑/↓ volume, N next, P previous, L like,
  F toggle full player, Ctrl+B collapse/expand the sidebar.
- Windows shell: tray menu + now-playing tooltip, global media keys, taskbar thumbnail buttons,
  notifications on track change, Jump List tasks (Search / Library / Discover), `obsidian://` links,
  audio file associations, close-to-tray, launch at login.

## 9. Accessibility

- Every icon-only button has an `aria-label` (the tooltip label); switches have `role="switch"` +
  `aria-checked` + `aria-label`; dialogs use Radix Dialog (`role="dialog"`, focus trap, Esc).
- `:focus-visible` outline in the accent colour on all interactive elements.
- Text contrast targets WCAG AA on the dark and light palettes.
- `prefers-reduced-motion` and the in-app "Reduced effects" setting disable animations.

## 10. Performance

- No heavy blur on scrolling content; blur is limited to the player backdrop, modal glass and the
  queue/lyrics overlays.
- Lists render at most 500 rows and use simple DOM rows; SVG icons are 14–26 px.
- The stream proxy and Web Audio DSP run with small node graphs (15 EQ bands, 16 PEQ bands, one convolver).
- Tailwind 4 compiles to a static CSS file; no runtime CSS-in-JS.
- `will-change: transform` is only applied to lyric lines that are animating.

## 11. Implementation map

| Concern | File |
|---|---|
| Tokens, base styles, keyframes | `src/renderer/src/index.css` |
| Radix primitives | `src/renderer/src/components/ui.tsx` |
| Class helper | `src/renderer/src/lib/cn.ts` |
| Formatting helpers | `src/renderer/src/lib/format.ts` |
| Story card canvas | `src/renderer/src/lib/storyCard.ts` |
| Theme switching | `src/renderer/src/stores/appStore.ts` (`applyTheme`) |
| Player bar / full player | `src/renderer/src/components/NowPlayingBar.tsx`, `FullPlayer.tsx` |
| Lyrics panel | `src/renderer/src/components/LyricsPanel.tsx` |
| Discover / reel | `src/renderer/src/pages/DiscoverPage.tsx`, `components/DiscoveryReel.tsx` |
| Account dialog | `src/renderer/src/components/AccountDialog.tsx` |
| Storage manager | `src/renderer/src/components/StorageManager.tsx` |

## 12. External guidance applied

UI work in the final wave followed three installed agent skills plus the Web Interface Guidelines:

- **`winui-app` (openai/skills)** — Windows app design principles adopted: support light and dark mode by default
  (theme-aware CSS variables), explicit focus/keyboard behaviour, responsive shell + page, no "double-card" nesting,
  explicit scroll ownership, avoid custom replacements for standard controls where native semantics exist.
  Note: the app is Electron/Chromium, not WinUI 3, so only the design/UX principles apply.
- **`webapp-testing` (anthropics/skills)** — the static website is tested with a native Python Playwright script
  (`tests/site/test_site.py`, run via `npm run test:site` or the skill's `with_server.py` helper).
- **`web-design-guidelines` (Vercel Web Interface Guidelines)** — applied to the renderer and website:
  - icon-only buttons keep `aria-label` (Radix-based `IconButton`), form controls have labels / `aria-label`
  - semantic `<button>` for actions (no clickable `div`/`span`), `aria-live="polite"` + `role="status"` on the toast container
  - `:focus-visible` outline in the accent color, inputs have focus border replacement
  - `prefers-reduced-motion` + in-app `reduced_effects` disable animation
  - animations use transform/opacity; `transition-all` replaced by `transition-colors` /
    `transition-[transform,opacity]`; keyframes in `src/renderer/src/index.css`
  - images on the website have explicit `width`/`height`, `loading="lazy"` below the fold and `decoding="async"`
  - `text-wrap: balance` on headings, `font-variant-numeric: tabular-nums` for timers, `overscroll-behavior: contain` on glass overlays
  - destructive actions (delete playlist, remove all data) require confirmation; destructive buttons use the danger color
- **`winui-design`** was requested from `microsoft/win-dev-skills`, but that repository no longer contains it
  (it now only ships WinDbg skills), so it could not be installed.
