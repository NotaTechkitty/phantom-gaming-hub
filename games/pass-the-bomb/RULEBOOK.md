# Pass The Bomb! — Rulebook (v2.1 · 0–100 Scale)

Welcome to **Pass The Bomb!** — a real-time multiplayer party game where 12–20 players (minimum **3 players**) pass a ticking bomb using their phones while watching the shared Host screen.

---

## 1. Match Structure
- **Default Rounds:** `4` rounds (`6s` intermission between rounds).
- **Bomb Timer (`roundSec`):** Automatically calculated at the start of each round as `clamp(aliveCount × 4.5, 45, 95)` seconds with **±12% random jitter** so players cannot memorize the exact explosion time.
- **Early Finish:** If only **1 survivor** remains after an explosion, the match ends immediately and that player wins.
- **Winner:** Among surviving players, the highest **Score** wins. Eliminated (`OUT`) players are excluded from the winner podium.

---

## 2. Hold to Pass Controls
- When you receive the bomb, **press and hold** the **`HOLD TO PASS`** button continuously:
  - **Normal:** `1.4s` (`1400ms`)
  - **Unstable Zone (`< 20%` remaining):** `1.9s – 2.2s`
- Releasing early, losing touch focus, switching tabs, or getting frozen cancels your hold progress.
- All hold timing is **server-authoritative** with a `120ms` network tolerance.

---

## 3. Scoring System (0–100 Scale)
Score is calculated in **real seconds held** (never boosted by `Speed Up`):

| Risk Zone (`timeRatio`) | Timer Display | Rate | Notes |
| :--- | :--- | :--- | :--- |
| **`100% – 60%` (Calm)** | `MM:SS` (if Host enables) | **`1s = 5 pts`** | Capped at **`3.0s` / turn** (`max 15 pts/turn` while `≥ 60%`) |
| **`60% – 20%` (Hidden)** | **`??:??`** | **`1s = 12.5 pts`** | No `3.0s` cap |
| **`< 20%` (Unstable)** | **`??:??`** | **`1s = 20 pts`** | No `3.0s` cap |

**Zero-Score (`1s = 0 pts`) Conditions:**
1. While **Frozen** (`❄️`).
2. While recharging a hold bar interrupted back to `50%` by **Unstable**.
3. While disconnected during **Disconnect Grace**.

**Tie-Breaker Order:**
1. Higher `score` (2 decimal places)
2. Higher `totalHoldSec` (scored seconds)
3. Higher `holdCount` (more turns holding the bomb)
4. Lower `graceUsedCount` (fewer disconnect auto-passes used)

---

## 4. Random Effects & Hazards
1. **Hidden Timer (`< 60%`):** Both Host and Player timers switch to **`??:??`**.
2. **Overhold Boom (`overhold_boom`):** Each turn has a **hidden random fuse limit between `6.0s – 8.5s`** of effective hold time (pauses during Freeze / Pause / Disconnect). `HOLD TIME` turns yellow at `4.0s` and blinks red at `6.0s`.
   - *Sub-phase Rule:* If an overhold explosion happens above `50%` remaining time and the round hasn't used its sub-phase yet, the round continues with the remaining players (max **1 sub-phase / round**, timer never resets higher).
3. **Holder Freeze (`freeze`):** Only rolls between `4.0s – 5.5s` hold time (when `timeRatio ≥ 20%`, ~`18%/s`, lasts `3–4s`, max `1/turn`). Locks `Hold to Pass`, gives **`0 pts`**, and **pauses** your overhold timer while the main bomb clock keeps ticking.
4. **Bomb Speed Up (`speed_up`):** Global effect when `timeRatio < 70%` (~`12%/s`, **`1.5×`** bomb clock drain for `8–12s`, `12s` cooldown, max `2/round`). Does **not** speed up your score or overhold timer.
5. **Random Drop (`drop_random`):** Below `50%` time, turns have a chance (~`28%`) to drop the bomb to a random fair target instead of the next player in line (locked at the start of the turn; prioritizes players who have **never held** the bomb).
6. **Unstable (`< 20%`):** Increases required hold time to **`1.9s – 2.2s`** and may slip an active hold bar back to **`50%`** (max `1/turn`, score locked until recharged past the slipped mark).

---

## 5. Fairness & Disconnect Protection
- **Turn Fairness:** Standard passes skip players who already held the bomb this round (`visitedInRound`) until everyone online & alive has held. Each new round puts **`neverHeld`** players first.
- **Disconnect Grace (`5s`):** If the bomb holder loses connection, scoring and overhold timing pause. Auto-pass after `5s` happens **only if** `bombRemaining ≥ 5.0s` AND the player has **not** used their **1 auto-pass per match**. If `< 5.0s` or already used, the bomb still explodes on them (`OUT`).

---

## 6. Controls Summary
- **Host:**
  - *Lobby:* Configure rounds/timers, kick idle players, share QR code, click **Start Match**.
  - *In-Match:* **Pause / Resume** (compensates all active timestamps) and **Host Menu**.
- **Player:**
  - **Helper:** Open this Rulebook anytime.
  - **Quit to Menu:** Leave the room (with confirmation prompt).
  - **How to score:** Shows your live **`1s = X pts`** rate and **My Score Log**.
  - **Hold to Pass:** Hold continuously until the bar fills to pass the bomb.
