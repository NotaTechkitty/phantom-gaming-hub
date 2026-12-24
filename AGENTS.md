---
description: Shared vibe, visual style, color system, Hub UI conventions, and mini-game architecture for all Phantom Arcade Gaming Hub projects.
---

# PHANTOM ARCADE — Shared Design & Architecture Guide

This document defines the shared **vibe, color palette, Hub UI patterns, and mini-game design principles** for all projects inside the **Phantom Arcade** workspace (`gaming hub` and every mini-game at `/<game-id>/`).

---

## 1. Vibe & Brand Identity
- **Brand:** `PHANTOM ARCADE` (`PHANTOM ARCADE ENGINE` / `RUNTIME RANDOM ENGINE`).
- **Tagline & Mood:** *"The Ultimate Gaming Hub — Gaming and Chilling."*
- **Core Aesthetic:** **Dark Neon Cyber-Arcade** — sleek midnight-navy surfaces illuminated by electric cyan (`#00F0FF`) and plasma purple (`#A855F7`) neon accents, paired with crisp high-contrast typography and subtle glassmorphism.
- **Experience Feel:**
  - **Instant-Play, Zero Friction:** No login walls, no heavy loading screens. Players pick a game, tweak simple presets (e.g., player/bot count, duration, win rules), and jump straight into live action.
  - **Spectator & Community Energy:** Games feel lively, unpredictable, and fun to watch on stream or with friends (real-time randomness, comeback mechanics, live Top-N leaderboards, and event tickers).
  - **UI Language:** Clean, punchy **English** microcopy with expressive arcade emojis (`🏁`, `⚡`, `💫`, `🏆`, `🔥`).

---

## 2. Color System & Theme Tokens

### Hub Dark Mode (Default) & Mini-Game Base
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-primary` | `#0B0F19` | Page & app shell background |
| `--bg-card` / `--bg-panel` | `#131A2A` | Cards, floating HUD pills, panels (`#101626` solid modals, `#0D1322` inputs) |
| `--bg-card-hover` | `#182136` | Interactive card hover state |
| `canvas` / stage | `#080C16` | Deep arena/track canvas backdrop |
| `--text-primary` | `#F8FAFC` | Primary headings, labels, values |
| `--text-secondary` | `#94A3B8` | Subtitles, hints, secondary metadata |
| `--accent-cyan` | `#00F0FF` | Primary neon accent, active borders, start markers, boost glow |
| `--accent-purple` | `#A855F7` | Secondary neon accent, gradients, lower track curb |
| `--accent-gold` | `#FACC15` | Finish line, Top 1 / winner highlights |
| `--accent-danger` | `#F43F5E` | Danger zones, DNF / elimination, error states |
| `--border-subtle` | `rgba(148, 163, 184, 0.16–0.18)` | Default hairline borders |
| `--border-glow` | `rgba(0, 240, 255, 0.55)` | Hover / focus neon border |

### Hub Light Mode (`[data-theme="light"]`)
- `--bg-primary`: `#F1F5F9` · `--bg-card`: `#FFFFFF`
- `--text-primary`: `#0F172A` · `--text-secondary`: `#475569`
- `--accent-cyan`: `#0284C7` · `--accent-purple`: `#7C3AED`
- Light Mode drops heavy neon outer glows in favor of crisp elevation shadows (`0 4px 16px rgba(15, 23, 42, 0.06)`).

### 8-Color Entity / Bot Palette
When rendering multiple bots, racers, or teams on dark tracks, use high-saturation neon tones that stay legible against `#080C16`–`#131C32`:
`#FF7A1A` (Orange), `#00E5FF` (Cyan), `#A855F7` (Purple), `#F43F5E` (Red), `#22C55E` (Emerald), `#FACC15` (Gold), `#EC4899` (Pink), `#3B82F6` (Cobalt).

---

## 3. Main Hub UI & Layout (`index.html`, `style.css`, `apps.js`, `main.js`)
- **Typography:** System UI stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif`), bold uppercase headings (`font-weight: 800–900`) with tight tracking (`-0.02em`) for titles and wide tracking (`0.06em–0.14em`) for badges/kickers.
- **Brand Gradient:** `linear-gradient(90deg, var(--accent-cyan), var(--accent-purple))` applied via `background-clip: text` on brand names and section titles.
- **Header:** Sticky `64px` top bar with `backdrop-filter: blur(12px)`, `40×40` logo + gradient brand name on the left, and Dark/Light theme toggle on the right (persisted in `localStorage('theme')`, applied inline in `<head>` to prevent FOUC).
- **Hero Banner:** Rounded `18px` container (`min-height: 360px`), gradient border mask (`::before`), left content column (`max-width: 48%` on desktop) with pill badge, hero H1, short tagline, and primary CTA; right side displays theme-matched WebP artwork (`hero-banner-dark.webp` / `hero-banner-light.webp`).
- **Featured Games Grid (`#apps-grid`):**
  - Responsive CSS Grid: **3 columns** desktop (`max-width: 1200px`), **2 columns** tablet, **1 column** mobile.
  - Card structure: `16 / 9` media banner (`object-fit: cover`), title, clamped 3-line description, and full-width `PLAY NOW` CTA button with subtle shimmer sweep on hover.
  - Catalog-driven: Register every new game in `apps.js` (`id`, `title`, `description`, `ctaLabel`, `banner`, `url`).

---

## 4. Mini-Game Design & Engineering Standards (`/<game-id>/`)
- **Zero-Build Static Architecture:** Plain HTML5, CSS3, and modular vanilla JS (`index.html`, `style.css`, `engine.js`, `renderer.js`) so every project runs directly on GitHub Pages (`.nojekyll`) and local static servers without bundlers.
- **Full-Viewport Game Shell (`100dvh`):**
  - `56px` compact top header with a `← Hub` back link (`../index.html`), gradient game title, pill engine tag, and quick action buttons (`Setup`, `Start`, `Reset`).
  - Full-bleed responsive `<canvas>` stage (`overflow: hidden`, `touch-action: manipulation` for mobile).
- **Overlay HUD & Modals:**
  - **Top HUD:** Floating translucent pills (`backdrop-filter`) for timer/round, progress bar, and active/eliminated counters.
  - **Live Leaderboard:** Compact top-right `LIVE TOP 5` panel (collapsible on small screens) + bottom-left auto-fading **Event Ticker**.
  - **Setup Panel & Result Modal:** Clean overlay cards for configuring match parameters (player/bot count, duration, custom/imported rosters, win rule Top K, multi-round exclusions) and celebrating winners with one-click next-round replay.
- **60 FPS Canvas & Asset Optimization:**
  - **Offscreen Canvas Caching:** Pre-render sprites, color variants, ID badges, shadows, trails, and static track markings into Offscreen Canvases during init/resize. Keep the `requestAnimationFrame` loop limited to `drawImage()` calls (avoid `fillText`, `shadowBlur`, or `getBoundingClientRect` per frame).
  - **Cap DPR:** `Math.min(window.devicePixelRatio || 1, 2)` and round draw coordinates for crisp rendering.
  - **WebP-First Assets:** Export sprite sheets and banners as `.webp` (keeping `.png`/`.jpg` sources only when needed for preprocessing), set explicit `width`/`height` and `decoding="async"` on DOM images, and use `content-visibility: auto` on card grids.

---

## 5. Git & Deployment Workflow
- **Git Executable (Windows):** `C:\Program Files\Git\cmd\git.exe` (invoke directly with `& "C:\Program Files\Git\cmd\git.exe"` if `git` is not in the current shell `PATH`).
- **Repository & Remote:** `origin` -> `https://github.com/NotaTechkitty/phantom-gaming-hub.git`
- **Default Branch & Live Host:** `master` (tracks `origin/master`; pushing to `master` deploys GitHub Pages at `https://phantoverse.com/`).
- **Author Identity:** `NotaTechKitty <nhatthien.leminh@gmail.com>`
- **Workflow for New Mini-Games / Projects:**
  1. Pull latest changes first (`git pull origin master`).
  2. Place each new mini-game at `/<game-id>/` (root-level so it serves cleanly at `https://phantoverse.com/<game-id>`) and register its card in `apps.js`.
  3. Stage, commit with a clear English message, and push to `origin master` (`.nojekyll` must remain at repo root).

