import { describe, expect, it } from "vitest";
import { RULE_CONFIG } from "../src/shared/ruleConfig";
import {
  advanceRoomTo,
  assignBombToHolder,
  buildHostView,
  buildPlayerView,
  buildRoundOrder,
  computeRoundDurationSec,
  createInitialRoomState,
  handlePassCommit,
  handlePassHoldStart,
  handlePlayerDisconnect,
  joinOrReconnectPlayer,
  kickPlayer,
  pauseGame,
  processEffectRolls,
  rankPlayers,
  resumeGame,
  selectNextRingTarget,
  selectRandomFairTarget,
  startMatch,
} from "../src/worker/gameEngine";

function seqRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i++;
    return v;
  };
}

function setupPlayingRoom(playerCount = 4, roundSecOverride = 100, startNow = 10_000, rng = seqRng([0.5])) {
  const state = createInitialRoomState("TEST01", "host-secret", startNow, {
    rounds: 4,
    minPlayers: 3,
    roundSecOverride,
  });
  for (let i = 1; i <= playerCount; i++) {
    const res = joinOrReconnectPlayer(
      state,
      { name: `P${i}`, sessionToken: `tok-${i}` },
      startNow
    );
    expect(res.ok).toBe(true);
  }
  const started = startMatch(state, startNow, rng);
  expect(started.ok).toBe(true);
  return state;
}

describe("RULE_CONFIG & Round Duration", () => {
  it("computes roundSec within clamp(alive * 4.5, 45, 95) ±12%", () => {
    expect(computeRoundDurationSec(10, RULE_CONFIG, () => 0.5)).toBe(45);
    expect(computeRoundDurationSec(16, RULE_CONFIG, () => 0.5)).toBe(72);
    expect(computeRoundDurationSec(30, RULE_CONFIG, () => 0.5)).toBe(95);
    // Min jitter (-12%) on 45 -> round(39.6) = 40
    expect(computeRoundDurationSec(5, RULE_CONFIG, () => 0)).toBe(40);
    // Max jitter (+12%) on 95 -> round(106.4) = 106
    expect(computeRoundDurationSec(30, RULE_CONFIG, () => 1)).toBe(106);
  });

  it("caps room configuration and wraps MVP bomb in bombs[] length 1", () => {
    const state = setupPlayingRoom(4, 80);
    expect(state.bombs).toHaveLength(1);
    expect(state.config.rounds).toBe(4);
    expect(state.config.holdToPass.defaultRequiredMs).toBe(1400);
  });

  it("allows Host to start match with fewer than minPlayers (>= 1) and never leaks roomPassword", () => {
    const t0 = 10_000;
    const state = createInitialRoomState("LOCKED", "host-secret", t0, { minPlayers: 5, maxPlayers: 12 }, "my-pass");
    expect(state.config.maxPlayers).toBe(12);
    expect(startMatch(state, t0).ok).toBe(false); // 0 players still blocked

    joinOrReconnectPlayer(state, { name: "SOLO", sessionToken: "s-1" }, t0);
    const hostView = buildHostView(state, t0);
    expect(hostView.hasPassword).toBe(true);
    expect(JSON.stringify(hostView)).not.toContain("my-pass");
    expect(JSON.stringify(hostView)).not.toContain("roomPassword");

    const started = startMatch(state, t0, () => 0.5);
    expect(started.ok).toBe(true);
    expect(state.phase).toBe("playing");
  });
});

describe("(a) Scoring Zones, 3.0s Calm Cap & Speed-Up Separation", () => {
  it("caps calm zone (100% -> 60%) scoring at 3.0s / 15.0 pts per turn", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99); // secretOverholdSec ~8.475s
    const bomb = state.bombs[0];
    const holder = state.players.find((p) => p.id === bomb.holderId)!;

    // Hold 5.0s completely inside 100% -> 60% (remaining 100 -> 95)
    advanceRoomTo(state, t0 + 5000, () => 0.99);
    expect(bomb.remainingSec).toBeCloseTo(95, 5);
    expect(bomb.effectiveHoldSec).toBeCloseTo(5.0, 5);
    expect(bomb.calmScoredSecThisTurn).toBeCloseTo(3.0, 5);
    expect(holder.score).toBeCloseTo(15.0, 5);
    expect(holder.totalHoldSec).toBeCloseTo(3.0, 5);
  });

  it("resumes scoring at 12.5/s below 60% and 20.0/s below 20%", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99);
    const bomb = state.bombs[0];
    const holder = state.players.find((p) => p.id === bomb.holderId)!;

    // Force remainingSec to 61.0s (still calm, fresh turn)
    bomb.remainingSec = 61.0;
    bomb.calmScoredSecThisTurn = 0;
    bomb.effectiveHoldSec = 0;
    bomb.secretOverholdSec = 8.5;
    holder.score = 0;
    holder.totalHoldSec = 0;

    // Advance 3.0s: 1s calm (61->60 => +5.0) + 2s hidden (60->58 => +25.0) = 30.0 pts
    advanceRoomTo(state, t0 + 3000, () => 0.99);
    expect(bomb.remainingSec).toBeCloseTo(58.0, 5);
    expect(holder.score).toBeCloseTo(30.0, 5);

    // Move to unstable edge (21 -> 19)
    bomb.remainingSec = 21.0;
    holder.score = 0;
    advanceRoomTo(state, t0 + 5000, () => 0.99);
    // 1s hidden (12.5) + 1s unstable (20.0) = 32.5 pts
    expect(bomb.remainingSec).toBeCloseTo(19.0, 5);
    expect(holder.score).toBeCloseTo(32.5, 5);
  });

  it("does NOT multiply score or effectiveHoldSec by 1.5x during speed_up", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99);
    const bomb = state.bombs[0];
    const holder = state.players.find((p) => p.id === bomb.holderId)!;

    bomb.remainingSec = 50.0; // hidden zone (12.5/s)
    bomb.speedUpUntil = t0 + 10_000;
    holder.score = 0;
    bomb.effectiveHoldSec = 0;

    advanceRoomTo(state, t0 + 4000, () => 0.99);
    // Remaining drains at 1.5x (4s * 1.5 = 6s => 44.0s)
    expect(bomb.remainingSec).toBeCloseTo(44.0, 5);
    // effectiveHoldSec and score strictly follow real seconds (4.0s and 4 * 12.5 = 50.0)
    expect(bomb.effectiveHoldSec).toBeCloseTo(4.0, 5);
    expect(holder.score).toBeCloseTo(50.0, 5);
  });
});

describe("(b) secretOverholdSec, Freeze Pause & Overhold Sub-Phase", () => {
  it("generates secretOverholdSec in [6.0, 8.5] and never leaks it in views", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 80, t0, () => 0.0);
    expect(state.bombs[0].secretOverholdSec).toBeGreaterThanOrEqual(6.0);
    expect(state.bombs[0].secretOverholdSec).toBeLessThanOrEqual(8.5);

    assignBombToHolder(state, state.bombs[0], state.players[1].id, t0, () => 1.0);
    expect(state.bombs[0].secretOverholdSec).toBeGreaterThanOrEqual(6.0);
    expect(state.bombs[0].secretOverholdSec).toBeLessThanOrEqual(8.5);

    const hostView = buildHostView(state, t0);
    const playerView = buildPlayerView(state, state.bombs[0].holderId, t0);
    expect(JSON.stringify(hostView)).not.toContain("secretOverholdSec");
    expect(JSON.stringify(hostView)).not.toContain("overholdAt");
    expect(JSON.stringify(hostView)).not.toContain("host-secret");
    expect(JSON.stringify(playerView)).not.toContain("secretOverholdSec");
    expect(JSON.stringify(playerView)).not.toContain("overholdAt");
  });

  it("pauses effectiveHoldSec and score during freeze while bombRemaining keeps draining", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.5);
    const bomb = state.bombs[0];
    const holder = state.players.find((p) => p.id === bomb.holderId)!;

    bomb.remainingSec = 50.0;
    bomb.effectiveHoldSec = 4.5;
    bomb.secretOverholdSec = 6.5;
    holder.score = 0;

    // Trigger freeze (chancePerSec = 0.18, rng 0.05 < 0.18, duration rng 0.5 => 3.5s)
    // Next rng 0.99 ensures speed_up does NOT trigger in the same roll
    const roll = processEffectRolls(state, t0, seqRng([0.05, 0.5, 0.99]));
    expect(roll.effectsChanged).toBe(true);
    expect(bomb.freezeUntil).not.toBeNull();
    const freezeDur = (bomb.freezeUntil! - t0) / 1000;
    expect(freezeDur).toBeGreaterThanOrEqual(3.0);
    expect(freezeDur).toBeLessThanOrEqual(4.0);

    // Advance 3.0s while frozen
    advanceRoomTo(state, t0 + 3000, () => 0.99);
    expect(bomb.remainingSec).toBeCloseTo(47.0, 5);
    expect(bomb.effectiveHoldSec).toBeCloseTo(4.5, 5);
    expect(holder.score).toBeCloseTo(0, 5);
    // Must not explode during freeze
    expect(holder.alive).toBe(true);
  });

  it("keeps the same round running across unlimited overhold explosions until round timer hits 0", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(5, 100, t0, () => 0.5);
    const bomb = state.bombs[0];
    bomb.remainingSec = 70.0;
    bomb.secretOverholdSec = 6.0;
    bomb.effectiveHoldSec = 0;

    // 1st overhold boom -> stays in Round 1, remaining ~64.0s
    advanceRoomTo(state, t0 + 6000, () => 0.5);
    expect(state.phase).toBe("playing");
    expect(state.currentRound).toBe(1);
    expect(state.subPhasesUsedThisRound).toBe(1);
    expect(bomb.roundTotalSec).toBe(100);
    expect(bomb.remainingSec).toBeCloseTo(64.0, 5);

    // 2nd overhold boom even below 50% -> STILL stays in Round 1!
    bomb.remainingSec = 30.0;
    bomb.secretOverholdSec = 6.0;
    bomb.effectiveHoldSec = 0;
    advanceRoomTo(state, t0 + 12_000, () => 0.5);
    expect(state.phase).toBe("playing");
    expect(state.currentRound).toBe(1);
    expect(state.subPhasesUsedThisRound).toBe(2);
    expect(bomb.remainingSec).toBeCloseTo(24.0, 5);

    // Timer finally reaches 00:00 -> ends Round 1 (intermission -> Round 2)
    bomb.secretOverholdSec = 999;
    advanceRoomTo(state, t0 + 36_000, () => 0.5);
    expect(state.phase).toBe("intermission");
    expect(state.currentRound).toBe(2);
  });
});

describe("(c) Pause / Resume Timestamp Compensation", () => {
  it("shifts all active timestamps by pausedDuration without false explosion", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.5);
    const bomb = state.bombs[0];
    bomb.freezeUntil = t0 + 3000;
    bomb.speedUpUntil = t0 + 9000;
    bomb.speedUpCooldownUntil = t0 + 21_000;
    bomb.holdStartAt = t0 - 500;
    bomb.disconnectGraceAt = t0 + 4000;
    state.nextRollAt = t0 + 1000;

    const pauseRes = pauseGame(state, t0);
    expect(pauseRes.ok).toBe(true);
    expect(state.phase).toBe("paused");

    const freezeBefore = bomb.freezeUntil!;
    const speedBefore = bomb.speedUpUntil!;
    const holdBefore = bomb.holdStartAt!;
    const graceBefore = bomb.disconnectGraceAt!;
    const rollBefore = state.nextRollAt!;
    const remBefore = bomb.remainingSec;

    // Pause for 30 full seconds
    const resumeRes = resumeGame(state, t0 + 30_000);
    expect(resumeRes.ok).toBe(true);
    if (resumeRes.ok) {
      expect(resumeRes.pausedDuration).toBe(30_000);
    }
    expect(state.phase).toBe("playing");
    expect(bomb.remainingSec).toBeCloseTo(remBefore, 5);
    expect(bomb.freezeUntil).toBe(freezeBefore + 30_000);
    expect(bomb.speedUpUntil).toBe(speedBefore + 30_000);
    expect(bomb.holdStartAt).toBe(holdBefore + 30_000);
    expect(bomb.disconnectGraceAt).toBe(graceBefore + 30_000);
    expect(state.nextRollAt).toBe(rollBefore + 30_000);

    // Confirm no false explosion on resume
    advanceRoomTo(state, t0 + 30_500, () => 0.5);
    expect(state.phase).toBe("playing");
  });
});

describe("(d) Disconnect Grace (5s) Anti-Cheat", () => {
  it("blocks auto-pass when bombRemaining < 5.0s and explodes offline player", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99);
    const bomb = state.bombs[0];
    const holderId = bomb.holderId;
    bomb.remainingSec = 4.0;

    handlePlayerDisconnect(state, holderId, t0);
    expect(bomb.disconnectEligibleAtStart).toBe(false);
    expect(bomb.disconnectGraceAt).toBeNull();

    // Advance 4.1s -> timer hits 0 -> offline player explodes (OUT)
    advanceRoomTo(state, t0 + 4100, () => 0.99);
    const victim = state.players.find((p) => p.id === holderId)!;
    expect(victim.alive).toBe(false);
    expect(victim.graceUsedCount).toBe(0);
  });

  it("auto-passes once after 5s when bombRemaining >= 5.0s and blocks 2nd auto-pass", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99);
    const bomb = state.bombs[0];
    const firstHolder = state.players.find((p) => p.id === bomb.holderId)!;
    bomb.remainingSec = 30.0;
    firstHolder.score = 0;
    bomb.effectiveHoldSec = 0;

    handlePlayerDisconnect(state, firstHolder.id, t0);
    expect(bomb.disconnectEligibleAtStart).toBe(true);
    expect(bomb.disconnectGraceAt).toBe(t0 + 5000);

    // After 5.0s offline: score & effectiveHoldSec stayed 0, auto-passed, graceUsedCount = 1
    advanceRoomTo(state, t0 + 5000, () => 0.99);
    expect(firstHolder.score).toBe(0);
    expect(firstHolder.graceUsedCount).toBe(1);
    expect(bomb.holderId).not.toBe(firstHolder.id);

    // Reconnect firstHolder and give them the bomb again; 2nd disconnect must NOT auto-pass
    joinOrReconnectPlayer(state, { name: firstHolder.name, sessionToken: firstHolder.sessionToken }, t0 + 6000);
    assignBombToHolder(state, bomb, firstHolder.id, t0 + 6000, () => 0.99);
    handlePlayerDisconnect(state, firstHolder.id, t0 + 6000);
    expect(bomb.disconnectEligibleAtStart).toBe(false);
    expect(bomb.disconnectGraceAt).toBeNull();
  });
});

describe("(e) Fairness, Hold-to-Pass, Unstable Interrupt, Views & Tie-Breaker", () => {
  it("skips visitedInRound during ring pass and prioritizes neverHeld in new round & drop_random", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99);
    const seen = new Set<number>([state.bombs[0].holderId]);

    for (let i = 0; i < 3; i++) {
      const next = selectNextRingTarget(state, state.bombs[0].holderId)!;
      expect(seen.has(next.id)).toBe(false);
      seen.add(next.id);
      assignBombToHolder(state, state.bombs[0], next.id, t0 + i * 100, () => 0.99);
    }
    expect(seen.size).toBe(4);

    // Mark P1 as neverHeld, P2 calmOnly, P3 dangerHeld, P4 calmOnly
    const [p1, p2, p3, p4] = state.players;
    p1.hasEverHeld = false;
    p1.heldThisRound = false;
    p2.hasEverHeld = true;
    p2.heldThisRound = true;
    p2.heldCalmThisRound = true;
    p2.heldDangerThisRound = false;
    p3.hasEverHeld = true;
    p3.heldThisRound = true;
    p3.heldDangerThisRound = true;
    p4.hasEverHeld = true;
    p4.heldThisRound = true;
    p4.heldCalmThisRound = true;
    p4.heldDangerThisRound = false;

    // drop_random must pick neverHeld (p1) first
    const picked = selectRandomFairTarget(state, p2.id, () => 0.9);
    expect(picked?.id).toBe(p1.id);

    // buildRoundOrder places neverHeld first, danger before calmOnly
    const order = buildRoundOrder(state, () => 0.5);
    expect(order[0]).toBe(p1.id);
    expect(order[1]).toBe(p3.id);
    expect(new Set(order.slice(2))).toEqual(new Set([p2.id, p4.id]));
  });

  it("validates Hold to Pass with 120ms network tolerance and hides Host roundOrder / <60% timer", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.99);
    const holderId = state.bombs[0].holderId;

    // Host view must NOT leak roundOrder, while showing nextTarget ring receiver
    const hostCalm = buildHostView(state, t0);
    expect(hostCalm.bombs[0].timerHidden).toBe(false);
    expect(JSON.stringify(hostCalm)).not.toContain("roundOrder");
    expect(hostCalm.bombs[0].nextTarget).not.toBeNull();

    // Holder phone view DOES contain nextTarget
    const holderView = buildPlayerView(state, holderId, t0);
    expect(holderView.bombs[0].nextTarget).not.toBeNull();

    // Below 60%, Host & Mobile hide timer
    state.bombs[0].remainingSec = 55;
    expect(buildHostView(state, t0).bombs[0].timerHidden).toBe(true);
    expect(buildHostView(state, t0).bombs[0].remainingSec).toBeNull();
    expect(buildPlayerView(state, holderId, t0).bombs[0].timerHidden).toBe(true);

    // Hold to Pass: reject early, accept at requiredHoldMs - 120ms
    const hs = handlePassHoldStart(state, holderId, t0, () => 0.99);
    expect(hs.ok).toBe(true);
    const tooEarly = handlePassCommit(state, holderId, t0 + 1000, () => 0.99);
    expect(tooEarly.ok).toBe(false);
    const accepted = handlePassCommit(state, holderId, t0 + 1280, () => 0.99);
    expect(accepted.ok).toBe(true);
  });

  it("locks scoring after unstable 50% interrupt until recharged past interrupted mark", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(4, 100, t0, () => 0.5);
    const bomb = state.bombs[0];
    const holder = state.players.find((p) => p.id === bomb.holderId)!;

    bomb.remainingSec = 15.0; // unstable (< 20%)
    bomb.requiredHoldMs = 2000;
    bomb.holdStartAt = t0 - 1500; // 1500ms elapsed (75%)
    bomb.effectiveHoldSec = 2.0;
    bomb.secretOverholdSec = 8.5;
    holder.score = 0;

    // Trigger interrupt (rng=0.05 < 0.35): resets holdStartAt to now - 1000ms (50%), locks until 1500ms elapsed (500ms recharge)
    const roll = processEffectRolls(state, t0, () => 0.05);
    expect(roll.holdInterrupted).not.toBeNull();
    expect(bomb.unstableScoreLocked).toBe(true);
    expect(bomb.unstableLockedTargetMs).toBe(1500);

    // Advance 400ms (still recharging): 0 score
    advanceRoomTo(state, t0 + 400, () => 0.99);
    expect(holder.score).toBe(0);

    // Advance another 600ms (100ms locked + 500ms unlocked at 20.0/s => 10.0 pts)
    advanceRoomTo(state, t0 + 1000, () => 0.99);
    expect(holder.score).toBeCloseTo(10.0, 5);
  });

  it("applies tie-breaker: score (2dp) -> totalHoldSec -> holdCount -> lower graceUsedCount", () => {
    const state = setupPlayingRoom(4, 100, 10_000);
    const [a, b, c, d] = state.players;
    a.score = 5.0; a.totalHoldSec = 4.0; a.holdCount = 2; a.graceUsedCount = 1;
    b.score = 5.0; b.totalHoldSec = 4.0; b.holdCount = 2; b.graceUsedCount = 0; // beats a (lower grace)
    c.score = 5.0; c.totalHoldSec = 4.0; c.holdCount = 3; c.graceUsedCount = 1; // beats b (higher holdCount)
    d.score = 5.0; d.totalHoldSec = 4.5; d.holdCount = 1; d.graceUsedCount = 1; // beats c (higher totalHoldSec)
    const ranked = rankPlayers([a, b, c, d]);
    expect(ranked.map((r) => r.id)).toEqual([d.id, c.id, b.id, a.id]);
  });

  it("allows Host to kick a player mid-match (reclaiming seat & passing bomb safely)", () => {
    const t0 = 10_000;
    const state = setupPlayingRoom(3, 100, t0, () => 0.99);
    const holderId = state.bombs[0].holderId;
    const res = kickPlayer(state, holderId, t0, () => 0.99);
    expect(res.ok).toBe(true);
    expect(state.players.some((p) => p.id === holderId)).toBe(false);
    expect(state.players).toHaveLength(2);
    expect(state.phase).toBe("playing");
    expect(state.bombs[0].holderId).not.toBe(holderId);
  });
});
