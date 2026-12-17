# PHANTOM SLOT MACHINE — Technical Specification (`SPEC.md`)

## 1. Overview & Hub Integration
- **Project:** Phantom Slot Machine (`games/phantom-slot-machine/`) inside **Phantom Arcade Gaming Hub**.
- **Architecture:** Zero-build static web app (HTML5, CSS3, Vanilla JS) compatible with GitHub Pages and local static servers.
- **UI Language:** 100% English across the header, controls, Winning History bar, Settings modal, and toast notifications.
- **Theme:** Dark Neon Cyber-Arcade matching Gaming Hub tokens (`#0B0F19` / `#070B16` navy surfaces, `#00F0FF` cyan, `#A855F7` purple, `#F04CFF` magenta, `#FF7838` orange).
- **Shell:** Full-viewport `100dvh` layout with a `56px` Gaming Hub top header (`← Hub` link to `../../index.html`, gradient `PHANTOM SLOT MACHINE` title, `PHANTOM ARCADE ENGINE` badge) and a full-bleed responsive stage below.

## 2. File Structure
```text
games/phantom-slot-machine/
├── index.html          # Main game shell, overlays, and Settings modal
├── css/
│   └── style.css       # Gaming Hub tokens, GPU reels, 3D tilted SETTINGS button, modal
├── js/
│   ├── audio.js        # Preloaded AudioBuffer engine with Web Audio API fallback
│   ├── canvas.js       # Static offscreen-cached cabinet & on-demand 950ms lever renderer
│   └── app.js          # 3-phase rAF reel physics, crypto-fair pool logic, settings & state
├── sounds/             # Optional custom MP3 assets (click, lever, tick, lock, win)
├── logo.webp           # Marquee center logo (object-fit: contain, unclipped)
└── SPEC.md             # This specification
```

## 3. Logical 16:9 Stage & Two-Layer Canvas Architecture
All cabinet artwork and interactive overlays scale uniformly inside `#gameStage` from a `1280 × 720` logical coordinate space (DPR capped at `2`):
- **Layer 1 (`#bgCanvas`):** Static offscreen-cached 2D Canvas (`cabinetCache`) drawing the dark navy background, ambient cyan/purple glows, subtle cyber grid, metallic cabinet chassis, top neon marquee, reels bezel, console deck, and bottom base. Re-renders **only** on initialization or when stage dimensions/DPR actually change (`lastStageKey` guard). Idle CPU/GPU usage: `~0%`.
- **Marquee Logo Overlay (`#marqueeLogoWrap`):** Logical box `{ x: 593, y: 96, w: 94, h: 94 }` centered inside the marquee ring (`cx = 640, cy = 143, r = 52`), rendering `./logo.webp` with `object-fit: contain` and no clipping distortion.
- **Layer 2 (`#reelsWindow`):** Logical box `{ x: 356, y: 248, w: 568, h: 256 }`. Responsive Flexbox container supporting `1–10` digits with a glowing cyan payline frame (`44%` height) and side pointer triangles (**no horizontal line cutting through digits**).
- **Layer 3 (`#leverCanvas`):** Logical box `{ x: 940, y: 185, w: 325, h: 360 }`. Static hub/slot (`leverBackCache`) and dashed cyan arrow + `"CLICK OR PRESS / SPACE TO SPIN"` text (`leverFrontCache`) are offscreen-cached; `requestAnimationFrame` runs **only** during the `~950ms` weighted pull animation (`420ms` ease-in-out pull + `80ms` hold + `450ms` damped spring return).
- **Tilted 3D Console Button (`#settingsBtn`):** Logical box `{ x: 530, y: 548, w: 220, h: 58 }`, styled with `transform: perspective(260px) rotateX(28deg)`.

## 4. 3-Phase `requestAnimationFrame` Reel Animation Engine
Replaces CSS transition-based spinning to ensure uniform velocity across all columns (eliminating fast first-column / slow trailing-column artifacts) and smooth $C^1$-continuous braking.

### 4.1 Short Modulo DOM Strip (Low Memory / Low DOM Overhead)
- Each column renders a fixed **13-element** strip: `['9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1']` (`1` head pad + digits `0–9` + `2` tail pads).
- Continuous infinite scrolling uses modulo wrapping over `cycleHeight = 10 * cellHeight`:
  ```js
  wrappedPx = ((posDigits * cellHeight) % cycleHeight + cycleHeight) % cycleHeight
  y = cellHeight + wrappedPx - centerOffset + overshootPx
  strip.style.transform = `translate3d(0, ${-y}px, 0)`
  ```
- CSS `transition: none` is explicitly enforced on `.reel-strip` to prevent conflicts with `requestAnimationFrame`.
- `.reel` applies `contain: layout style paint` and `--cell-height` updates cell heights in $O(1)$.

### 4.2 Physics Constants & Sequential Stop Schedule
- **Uniform Max Velocity:** `V_MAX = 24` digits/sec for every reel.
- **Shared Acceleration Duration:** `ACCEL_DUR = 0.35` sec.
- Given total spin duration `T` (`1–30s`) and digit count `N` (`1–10`):
  - `step = T / N`
  - `stopTime[i] = step * (i + 1)` (`i = 0 .. N - 1`)
  - `baseBrakeDur = Math.min(1.4, Math.max(0.5, step * 0.75))`
  - `brakeStart[i] = Math.max(ACCEL_DUR, stopTime[i] - baseBrakeDur)` (with minimum monotonic stagger guard for extreme short `T` / large `N` so columns always lock left-to-right).

### 4.3 3 Motion Phases (Continuous Velocity Handoff)
1. **Phase 1 — Acceleration (`t < ACCEL_DUR`):**
   - Quadratic ease-in from `0` to `V_MAX`:
     `pos(t) = initialPos + 0.5 * V_MAX * ACCEL_DUR * (t / ACCEL_DUR)^2`
2. **Phase 2 — Constant Cruise (`ACCEL_DUR <= t < brakeStart[i]`):**
   - All un-braked reels spin together at exact `V_MAX`:
     `pos(t) = initialPos + 0.5 * V_MAX * ACCEL_DUR + V_MAX * (t - ACCEL_DUR)`
3. **Phase 3 — Cubic Ease-Out Braking (`t >= brakeStart[i]`):**
   - Ideal braking distance matching initial slope `V_MAX` under cubic ease-out:
     `idealDist = (V_MAX * baseBrakeDur) / 3`
   - Select integer `targetPos` closest to `startPos + idealDist`, subject to `targetPos >= startPos + Math.max(3, idealDist * 0.6)` and `targetPos % 10 === targetDigit[i]`.
   - Recompute exact duration for seamless $C^1$ velocity handoff from `V_MAX` to `0`:
     `actualDist = targetPos - startPos`
     `actualBrakeDur = (3 * actualDist) / V_MAX`
   - Interpolate `u = clamp((t - brakeStart[i]) / actualBrakeDur, 0, 1)`:
     `pos = startPos + actualDist * (1 - (1 - u)^3)`
   - Add a subtle mechanical overshoot bump (capped at `<= 4px`) over the final tail (`u > 0.78`), returning cleanly to `0px` at `u = 1` before hard-locking on `targetDigit[i]`.

### 4.4 Lifecycle & Idle Efficiency
- When reel `i` reaches `u >= 1`, lock the digit, flash `.locked-flash` (`220ms`), and call `sound.playReelLock(i, N)`.
- When the final reel locks (`lockedCount === N`), call `cancelAnimationFrame`, stop spin ticks, unlock `#leverCanvas`, trigger `.win-pulse` on `#paylineFrame`, call `sound.playWin()`, record the winning number in history, and return to `0%` idle CPU/GPU.

## 5. Pool Management, Crypto Fairness & Settings
- **Digits:** `1–10` via stepper or direct input.
- **Total Spin Duration:** `1–30s` (step `0.5s`) with live stop-interval readout (`T / N`).
- **Number Pool Sources:**
  - **Auto Range:** Numeric range `[From, To]` with $O(|\text{activeExclusions}|)$ live stats counting (no 50,000-element array allocation on keystrokes) and $O(1)$ unbiased `crypto.getRandomValues` rejection sampling (plus deterministic fallback when >98% excluded).
  - **Manual Input:** Comma, semicolon, or newline-delimited numbers.
  - **Upload File:** Native `.csv` / `.txt` reader and lazy-loaded SheetJS (`xlsx.full.min.js`) for `.xlsx` / `.xls`.
- **Exclusions & History:** Auto-exclude winning numbers toggle, manual exclusion list, debounced input stats/save (`100ms`), CSV history export (`phantom_slot_history.csv`), inline confirmation reset, and `localStorage` persistence (`phantom_slot_state_v3`).

## 6. Sound Engine (`js/audio.js`)
- **Centralized Asset Map (`SOUND_FILES`):**
  - `click`: `./sounds/click.mp3`
  - `lever`: `./sounds/lever.mp3`
  - `tick`: `./sounds/tick.mp3`
  - `lock`: `./sounds/lock.mp3`
  - `win`: `./sounds/win.mp3`
- **Preloading:** On the first user gesture (`pointerdown` or `keydown`), creates/resumes `AudioContext` and preloads all `SOUND_FILES` into decoded `AudioBuffer` objects once.
- **Automatic Fallback:** If any file is missing, empty (`0` bytes), blocked, or fails decoding, playback seamlessly falls back to synthesized Web Audio API oscillators/envelopes.
- **Pitch Progression:** `playReelLock(index, total)` scales `playbackRate` (`1.0` to `1.35`) for `lock.mp3` (and harmonic chime pitch in fallback) left-to-right across reels.
- **Cleanup & Persistence:** Disconnects `AudioBufferSourceNode` / `GainNode` on `onended`, and persists mute state in `localStorage` (`phantom_slot_muted`).
