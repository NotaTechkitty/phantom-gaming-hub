import {
  RULE_CONFIG,
  clamp,
  mergeRuleConfig,
  type LobbyConfigPatch,
  type RuleConfig,
} from "../shared/ruleConfig";
import type {
  BombRiskZone,
  BombState,
  EndgameSummary,
  ExplosionReason,
  HostView,
  LogEntry,
  NextTargetInfo,
  PlayerState,
  PlayerView,
  PublicBombHostView,
  PublicBombPlayerView,
  PublicPlayerSummary,
  RankedPlayerSummary,
  RoomState,
} from "../shared/types";

const AVATAR_COLORS = [
  "#58b0a5",
  "#c794e8",
  "#f59e0b",
  "#f48fa1",
  "#6aa8d8",
  "#84a98c",
  "#ff9b54",
  "#7ec8d6",
  "#679ed4",
  "#eb8391",
  "#eab069",
  "#88c2df",
  "#cb909f",
  "#22c55e",
  "#ec4899",
];

const MAX_LOGS = 20;
const EPS = 1e-6;

export type RngFn = () => number;

export function randRange(rng: RngFn, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function shuffleInPlace<T>(arr: T[], rng: RngFn): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function addLog(state: RoomState, text: string, now: number): LogEntry {
  const entry: LogEntry = { id: state.nextLogId++, text, ts: now };
  state.logs.push(entry);
  if (state.logs.length > MAX_LOGS) {
    state.logs.splice(0, state.logs.length - MAX_LOGS);
  }
  return entry;
}

export function addScoreLog(state: RoomState, text: string, now: number): LogEntry {
  const entry: LogEntry = { id: state.nextLogId++, text, ts: now };
  state.scoreLogs.push(entry);
  if (state.scoreLogs.length > 10) {
    state.scoreLogs.splice(0, state.scoreLogs.length - 10);
  }
  return entry;
}

export function createInitialRoomState(
  roomCode: string,
  hostToken: string,
  now: number,
  configPatch?: LobbyConfigPatch,
  roomPassword = ""
): RoomState {
  const config = mergeRuleConfig(RULE_CONFIG, configPatch);
  return {
    roomCode: roomCode.toUpperCase(),
    hostToken,
    roomPassword: roomPassword.trim().slice(0, 32),
    phase: "lobby",
    config,
    currentRound: 0,
    subPhasesUsedThisRound: 0,
    speedUpsUsedThisRound: 0,
    chainJumpsUsedThisRound: 0,
    players: [],
    nextSeatId: 1,
    roundOrder: [],
    visitedInRound: [],
    bombs: [],
    lastTickAt: now,
    pausedAt: null,
    nextRollAt: null,
    roundStartAt: null,
    hostReconnectDeadlineAt: null,
    cleanupAt: now + config.cleanup.idleRoomTtlMs,
    logs: [{ id: 1, text: `🏠 Room ${roomCode.toUpperCase()} created.`, ts: now }],
    scoreLogs: [],
    nextLogId: 2,
    explosionLog: [],
    endgameSummary: null,
    showTimer: config.ui.defaultShowTimer,
  };
}

export function sanitizePlayerName(
  rawName: string,
  existingPlayers: PlayerState[],
  maxLen: number
): string {
  const cleaned = (rawName || "").trim().replace(/\s+/g, " ").slice(0, maxLen).trim();
  const base = cleaned || "PLAYER";
  const taken = new Set(existingPlayers.map((p) => p.name.toUpperCase()));
  if (!taken.has(base.toUpperCase())) return base.toUpperCase();

  for (let suffix = 2; suffix < 100; suffix++) {
    const suffixStr = ` ${suffix}`;
    const candidate = `${base.slice(0, Math.max(1, maxLen - suffixStr.length)).trim()}${suffixStr}`.toUpperCase();
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, Math.max(1, maxLen - 3))} ${Math.floor(Math.random() * 90 + 10)}`.toUpperCase();
}

export function joinOrReconnectPlayer(
  state: RoomState,
  input: { name: string; sessionToken: string },
  now: number
): { ok: true; player: PlayerState; reconnected: boolean } | { ok: false; error: string } {
  const existing = state.players.find((p) => p.sessionToken === input.sessionToken);
  if (existing) {
    existing.connected = true;
    existing.disconnectedAt = null;
    for (const bomb of state.bombs) {
      if (bomb.holderId === existing.id) {
        bomb.disconnectGraceAt = null;
        bomb.disconnectEligibleAtStart = false;
      }
    }
    state.cleanupAt = now + state.config.cleanup.idleRoomTtlMs;
    addLog(state, `🔄 #${existing.id} ${existing.name} reconnected.`, now);
    return { ok: true, player: existing, reconnected: true };
  }

  if (state.phase === "lobby") {
    const activeCount = state.players.filter((p) => p.role === "player").length;
    if (activeCount >= state.config.maxPlayers) {
      return { ok: false, error: `Room is full (${state.config.maxPlayers} players).` };
    }
    const id = state.nextSeatId++;
    const name = sanitizePlayerName(input.name, state.players, state.config.maxNameLength);
    const player: PlayerState = {
      id,
      sessionToken: input.sessionToken,
      name,
      avatarBg: AVATAR_COLORS[(id - 1) % AVATAR_COLORS.length],
      role: "player",
      alive: true,
      connected: true,
      disconnectedAt: null,
      score: 0,
      totalHoldSec: 0,
      holdCount: 0,
      graceUsedCount: 0,
      hasEverHeld: false,
      heldThisRound: false,
      heldCalmThisRound: false,
      heldDangerThisRound: false,
    };
    state.players.push(player);
    state.cleanupAt = now + state.config.cleanup.idleRoomTtlMs;
    addLog(state, `👋 #${player.id} ${player.name} joined the lobby.`, now);
    return { ok: true, player, reconnected: false };
  }

  // Late join during an active/paused/intermission/finished match -> Spectator
  const id = state.nextSeatId++;
  const name = sanitizePlayerName(input.name, state.players, state.config.maxNameLength);
  const spectator: PlayerState = {
    id,
    sessionToken: input.sessionToken,
    name,
    avatarBg: "#8c9298",
    role: "spectator",
    alive: false,
    connected: true,
    disconnectedAt: null,
    score: 0,
    totalHoldSec: 0,
    holdCount: 0,
    graceUsedCount: 0,
    hasEverHeld: false,
    heldThisRound: false,
    heldCalmThisRound: false,
    heldDangerThisRound: false,
  };
  state.players.push(spectator);
  state.cleanupAt = now + state.config.cleanup.idleRoomTtlMs;
  addLog(state, `👀 #${spectator.id} ${spectator.name} joined as Spectator.`, now);
  return { ok: true, player: spectator, reconnected: false };
}

export function kickPlayer(
  state: RoomState,
  playerId: number,
  now: number,
  rng: RngFn = Math.random
): { ok: true; kicked: PlayerState; newHolderId?: number } | { ok: false; error: string } {
  if (state.phase === "finished") {
    return { ok: false, error: "Cannot kick players after match has finished." };
  }
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return { ok: false, error: "Player not found." };

  const kicked = state.players[idx];
  const wasHolding = state.bombs.some((b) => b.holderId === playerId);
  let newHolderId: number | undefined;

  if (state.phase !== "lobby" && wasHolding && state.bombs.length > 0) {
    const bomb = state.bombs[0];
    const nextTarget = selectNextRingTarget(state, playerId);
    state.players.splice(idx, 1);
    state.roundOrder = state.roundOrder.filter((id) => id !== playerId);
    state.visitedInRound = state.visitedInRound.filter((id) => id !== playerId);
    addLog(state, `🚫 #${kicked.id} ${kicked.name} was kicked by Host (seat freed).`, now);

    if (nextTarget) {
      assignBombToHolder(state, bomb, nextTarget.id, now, rng);
      newHolderId = nextTarget.id;
      addLog(state, `💣 Bomb moved to #${nextTarget.id} ${nextTarget.name}.`, now);
    } else {
      finishMatch(state, now, true);
    }
    return { ok: true, kicked, newHolderId };
  }

  state.players.splice(idx, 1);
  state.roundOrder = state.roundOrder.filter((id) => id !== playerId);
  state.visitedInRound = state.visitedInRound.filter((id) => id !== playerId);
  addLog(state, `🚫 #${kicked.id} ${kicked.name} was kicked by Host (seat freed).`, now);

  if (state.phase !== "lobby") {
    const aliveLeft = state.players.filter((p) => p.role === "player" && p.alive);
    if (aliveLeft.length === 0) {
      finishMatch(state, now, true);
    }
  }
  return { ok: true, kicked };
}

export function updateLobbyConfig(
  state: RoomState,
  patch: LobbyConfigPatch
): { ok: true; config: RuleConfig } | { ok: false; error: string } {
  if (state.phase !== "lobby") {
    return { ok: false, error: "Config can only be changed in the lobby." };
  }
  state.config = mergeRuleConfig(state.config, patch);
  if (typeof patch.showTimer === "boolean") {
    state.showTimer = patch.showTimer;
  }
  return { ok: true, config: state.config };
}

export function resetToLobby(state: RoomState, now: number): void {
  state.phase = "lobby";
  state.currentRound = 0;
  state.subPhasesUsedThisRound = 0;
  state.speedUpsUsedThisRound = 0;
  state.chainJumpsUsedThisRound = 0;
  state.roundOrder = [];
  state.visitedInRound = [];
  state.bombs = [];
  state.lastTickAt = now;
  state.pausedAt = null;
  state.nextRollAt = null;
  state.roundStartAt = null;
  state.explosionLog = [];
  state.scoreLogs = [];
  state.endgameSummary = null;
  state.cleanupAt = now + state.config.cleanup.idleRoomTtlMs;

  // Keep connected players and promote spectators back to players for next match
  state.players = state.players
    .filter((p) => p.connected)
    .map((p, idx) => ({
      ...p,
      role: "player",
      alive: true,
      avatarBg: AVATAR_COLORS[idx % AVATAR_COLORS.length],
      disconnectedAt: null,
      score: 0,
      totalHoldSec: 0,
      holdCount: 0,
      graceUsedCount: 0,
      hasEverHeld: false,
      heldThisRound: false,
      heldCalmThisRound: false,
      heldDangerThisRound: false,
    }));

  addLog(state, "🔄 Returned to Lobby for a new match.", now);
}

export function computeRoundDurationSec(
  aliveCount: number,
  config: RuleConfig,
  rng: RngFn = Math.random
): number {
  if (config.roundSec.overrideSec !== null && config.roundSec.overrideSec > 0) {
    return config.roundSec.overrideSec;
  }
  const base = clamp(
    aliveCount * config.roundSec.secPerAlive,
    config.roundSec.minSec,
    config.roundSec.maxSec
  );
  const jitter = 1 + (rng() * 2 - 1) * config.roundSec.jitterPct;
  return Math.max(10, Math.round(base * jitter));
}

export function getTimeRatio(bomb: BombState): number {
  if (bomb.roundTotalSec <= 0) return 0;
  return clamp(bomb.remainingSec / bomb.roundTotalSec, 0, 1);
}

export function getRiskZone(bomb: BombState, config: RuleConfig): BombRiskZone {
  const ratio = getTimeRatio(bomb);
  if (ratio >= config.scoring.hiddenThresholdRatio) return "calm";
  if (ratio >= config.scoring.unstableThresholdRatio) return "hidden";
  return "unstable";
}

export function isBombFrozen(bomb: BombState, now: number): boolean {
  return bomb.freezeUntil !== null && now < bomb.freezeUntil;
}

export function isBombSpeedUp(bomb: BombState, now: number): boolean {
  return bomb.speedUpUntil !== null && now < bomb.speedUpUntil;
}

export function isHolderDisconnected(state: RoomState, bomb: BombState): boolean {
  const holder = state.players.find((p) => p.id === bomb.holderId);
  return !!holder && !holder.connected;
}

export function buildRoundOrder(state: RoomState, rng: RngFn = Math.random): number[] {
  const alive = state.players.filter((p) => p.role === "player" && p.alive);
  const neverHeld = alive.filter((p) => !p.hasEverHeld).map((p) => p.id);
  const dangerOrMissed = alive
    .filter((p) => p.hasEverHeld && (p.heldDangerThisRound || !p.heldThisRound))
    .map((p) => p.id);
  const calmOnly = alive
    .filter((p) => p.hasEverHeld && p.heldCalmThisRound && !p.heldDangerThisRound)
    .map((p) => p.id);

  shuffleInPlace(neverHeld, rng);
  shuffleInPlace(dangerOrMissed, rng);
  shuffleInPlace(calmOnly, rng);

  state.roundOrder = [...neverHeld, ...dangerOrMissed, ...calmOnly];
  state.visitedInRound = [];

  for (const p of alive) {
    p.heldThisRound = false;
    p.heldCalmThisRound = false;
    p.heldDangerThisRound = false;
  }

  return state.roundOrder;
}

export function recomputeBombProjections(state: RoomState, bomb: BombState, now: number): void {
  if (state.phase !== "playing" || bomb.remainingSec <= 0) {
    bomb.explodeAt = null;
    bomb.overholdAt = null;
    return;
  }

  const speedUpActive = isBombSpeedUp(bomb, now);
  const speedMult = speedUpActive ? state.config.speedUp.multiplier : 1.0;

  if (speedUpActive && bomb.speedUpUntil !== null) {
    const timeToSpeedEndSec = Math.max(0, (bomb.speedUpUntil - now) / 1000);
    const drainDuringSpeed = timeToSpeedEndSec * speedMult;
    if (bomb.remainingSec <= drainDuringSpeed) {
      bomb.explodeAt = now + (bomb.remainingSec / speedMult) * 1000;
    } else {
      const remAfterSpeed = bomb.remainingSec - drainDuringSpeed;
      bomb.explodeAt = bomb.speedUpUntil + remAfterSpeed * 1000;
    }
  } else {
    bomb.explodeAt = now + bomb.remainingSec * 1000;
  }

  const frozen = isBombFrozen(bomb, now);
  const disconnected = isHolderDisconnected(state, bomb);
  const remainingHoldSec = Math.max(0, bomb.secretOverholdSec - bomb.effectiveHoldSec);

  if (disconnected) {
    bomb.overholdAt = null;
  } else if (frozen && bomb.freezeUntil !== null) {
    bomb.overholdAt = bomb.freezeUntil + remainingHoldSec * 1000;
  } else {
    bomb.overholdAt = now + remainingHoldSec * 1000;
  }
}

export function assignBombToHolder(
  state: RoomState,
  bomb: BombState,
  holderId: number,
  now: number,
  rng: RngFn = Math.random
): void {
  bomb.holderId = holderId;
  bomb.effectiveHoldSec = 0;
  bomb.calmScoredSecThisTurn = 0;
  bomb.turnScoreEarned = 0;
  bomb.turnScoredSec = 0;
  bomb.secretOverholdSec = randRange(rng, state.config.overhold.minSec, state.config.overhold.maxSec);
  bomb.freezeUntil = null;
  bomb.freezeUsedThisTurn = false;
  bomb.holdStartAt = null;
  bomb.unstableInterruptUsedThisTurn = false;
  bomb.unstableScoreLocked = false;
  bomb.unstableLockedTargetMs = 0;
  bomb.disconnectGraceAt = null;
  bomb.disconnectEligibleAtStart = false;

  const holder = state.players.find((p) => p.id === holderId);
  if (holder) {
    holder.holdCount += 1;
    holder.hasEverHeld = true;
    holder.heldThisRound = true;
    if (!state.visitedInRound.includes(holderId)) {
      state.visitedInRound.push(holderId);
    }
    if (!holder.connected) {
      setupDisconnectGraceIfEligible(state, bomb, holder, now);
    }
  }

  const ratio = getTimeRatio(bomb);
  // Lock isNextRandom at start of turn (cannot flip mid-hold!)
  bomb.isNextRandom =
    ratio < state.config.dropRandom.maxTimeRatio && rng() < state.config.dropRandom.chancePerTurn;

  if (ratio < state.config.unstable.maxTimeRatio) {
    bomb.requiredHoldMs = Math.round(
      randRange(rng, state.config.unstable.requiredHoldMinMs, state.config.unstable.requiredHoldMaxMs)
    );
  } else {
    bomb.requiredHoldMs = state.config.holdToPass.defaultRequiredMs;
  }

  recomputeBombProjections(state, bomb, now);
}

function setupDisconnectGraceIfEligible(
  state: RoomState,
  bomb: BombState,
  holder: PlayerState,
  now: number
): void {
  const canAutoPass =
    bomb.remainingSec >= state.config.disconnect.minBombRemainingForAutoPassSec &&
    holder.graceUsedCount < state.config.disconnect.maxAutoPassPerMatch;
  if (canAutoPass) {
    bomb.disconnectEligibleAtStart = true;
    bomb.disconnectGraceAt = now + state.config.disconnect.graceSec * 1000;
  } else {
    bomb.disconnectEligibleAtStart = false;
    bomb.disconnectGraceAt = null;
  }
}

export function startMatch(
  state: RoomState,
  now: number,
  rng: RngFn = Math.random
): { ok: true } | { ok: false; error: string } {
  const readyPlayers = state.players.filter((p) => p.role === "player" && p.connected);
  if (readyPlayers.length < 1) {
    return {
      ok: false,
      error: "Need at least 1 connected player to start.",
    };
  }
  const belowRecommended = readyPlayers.length < state.config.minPlayers;

  // Remove offline lobby ghosts before starting
  state.players = state.players.filter((p) => p.role === "player" && p.connected);
  for (const p of state.players) {
    p.alive = true;
    p.score = 0;
    p.totalHoldSec = 0;
    p.holdCount = 0;
    p.graceUsedCount = 0;
    p.hasEverHeld = false;
    p.heldThisRound = false;
    p.heldCalmThisRound = false;
    p.heldDangerThisRound = false;
    p.disconnectedAt = null;
  }

  state.currentRound = 1;
  state.explosionLog = [];
  state.scoreLogs = [];
  state.endgameSummary = null;
  state.logs = [];
  if (belowRecommended) {
    addLog(
      state,
      `⚠️ Host started early with ${readyPlayers.length}/${state.config.minPlayers} recommended players.`,
      now
    );
  }
  startRound(state, now, rng);
  return { ok: true };
}

export function startRound(state: RoomState, now: number, rng: RngFn = Math.random): void {
  const alive = state.players.filter((p) => p.role === "player" && p.alive);
  if (alive.length === 0) {
    finishMatch(state, now, true);
    return;
  }

  state.phase = "playing";
  state.subPhasesUsedThisRound = 0;
  state.speedUpsUsedThisRound = 0;
  state.chainJumpsUsedThisRound = 0;
  state.pausedAt = null;
  state.roundStartAt = null;
  state.lastTickAt = now;
  state.nextRollAt = now + 1000;

  buildRoundOrder(state, rng);

  const onlineOrder = state.roundOrder.filter((id) =>
    state.players.some((p) => p.id === id && p.connected && p.alive)
  );
  const firstHolderId = onlineOrder[0] ?? state.roundOrder[0];

  const roundTotalSec = computeRoundDurationSec(alive.length, state.config, rng);

  const bomb: BombState = {
    id: "bomb-1",
    holderId: firstHolderId,
    roundTotalSec,
    remainingSec: roundTotalSec,
    effectiveHoldSec: 0,
    calmScoredSecThisTurn: 0,
    turnScoreEarned: 0,
    turnScoredSec: 0,
    secretOverholdSec: state.config.overhold.minSec,
    isNextRandom: false,
    requiredHoldMs: state.config.holdToPass.defaultRequiredMs,
    holdStartAt: null,
    freezeUntil: null,
    freezeUsedThisTurn: false,
    speedUpUntil: null,
    speedUpCooldownUntil: 0,
    unstableInterruptUsedThisTurn: false,
    unstableScoreLocked: false,
    unstableLockedTargetMs: 0,
    disconnectGraceAt: null,
    disconnectEligibleAtStart: false,
    explodeAt: null,
    overholdAt: null,
  };

  state.bombs = [bomb];
  assignBombToHolder(state, bomb, firstHolderId, now, rng);

  const holder = state.players.find((p) => p.id === firstHolderId);
  addLog(
    state,
    `🔥 Round ${state.currentRound}/${state.config.rounds} started! #${firstHolderId} ${holder?.name ?? ""} holds the bomb.`,
    now
  );
}

export function peekNextRingTarget(state: RoomState, currentHolderId: number): PlayerState | null {
  const onlineOthers = state.players.filter(
    (p) => p.role === "player" && p.alive && p.connected && p.id !== currentHolderId
  );
  const pool =
    onlineOthers.length > 0
      ? onlineOthers
      : state.players.filter((p) => p.role === "player" && p.alive && p.id !== currentHolderId);
  if (pool.length === 0) return null;

  const poolIds = new Set(pool.map((p) => p.id));
  const order = state.roundOrder.length > 0 ? state.roundOrder : state.players.map((p) => p.id);
  const startIdx = Math.max(0, order.indexOf(currentHolderId));

  for (let step = 1; step <= order.length; step++) {
    const id = order[(startIdx + step) % order.length];
    if (poolIds.has(id) && !state.visitedInRound.includes(id)) {
      return pool.find((p) => p.id === id) ?? null;
    }
  }

  for (let step = 1; step <= order.length; step++) {
    const id = order[(startIdx + step) % order.length];
    if (poolIds.has(id)) {
      return pool.find((p) => p.id === id) ?? null;
    }
  }

  return pool[0] ?? null;
}

export function selectNextRingTarget(state: RoomState, currentHolderId: number): PlayerState | null {
  const onlineOthers = state.players.filter(
    (p) => p.role === "player" && p.alive && p.connected && p.id !== currentHolderId
  );
  const pool =
    onlineOthers.length > 0
      ? onlineOthers
      : state.players.filter((p) => p.role === "player" && p.alive && p.id !== currentHolderId);
  if (pool.length === 0) return null;

  const poolIds = new Set(pool.map((p) => p.id));
  const order = state.roundOrder.length > 0 ? state.roundOrder : state.players.map((p) => p.id);
  const startIdx = Math.max(0, order.indexOf(currentHolderId));

  // Pass 1: skip players already in visitedInRound
  for (let step = 1; step <= order.length; step++) {
    const id = order[(startIdx + step) % order.length];
    if (poolIds.has(id) && !state.visitedInRound.includes(id)) {
      return pool.find((p) => p.id === id) ?? null;
    }
  }

  // Everyone online & alive has held this round -> reset visitedInRound
  state.visitedInRound = [currentHolderId];
  for (let step = 1; step <= order.length; step++) {
    const id = order[(startIdx + step) % order.length];
    if (poolIds.has(id)) {
      return pool.find((p) => p.id === id) ?? null;
    }
  }

  return pool[0] ?? null;
}

export function selectRandomFairTarget(
  state: RoomState,
  currentHolderId: number,
  rng: RngFn = Math.random
): PlayerState | null {
  const onlineOthers = state.players.filter(
    (p) => p.role === "player" && p.alive && p.connected && p.id !== currentHolderId
  );
  const pool =
    onlineOthers.length > 0
      ? onlineOthers
      : state.players.filter((p) => p.role === "player" && p.alive && p.id !== currentHolderId);
  if (pool.length === 0) return null;

  // Priority 1: neverHeld online alive players
  const neverHeld = pool.filter((p) => !p.hasEverHeld);
  if (neverHeld.length > 0) {
    return neverHeld[Math.floor(rng() * neverHeld.length)];
  }

  // Priority 2: inverse totalHoldSec weighting
  const { weightAlpha, avgFloorSec, minWeight, maxWeight } = state.config.fairness;
  const avgH = pool.reduce((sum, p) => sum + p.totalHoldSec, 0) / pool.length;
  const denom = Math.max(avgH, avgFloorSec);
  const weights = pool.map((p) => {
    const delta = avgH - p.totalHoldSec;
    return clamp(1 + weightAlpha * (delta / denom), minWeight, maxWeight);
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  let pick = rng() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    pick -= weights[i];
    if (pick <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export interface AdvanceEvents {
  exploded: boolean;
  roundEnded: boolean;
  gameOver: boolean;
  subPhaseStarted: boolean;
  effectsChanged: boolean;
  passed: boolean;
  holdInterrupted: {
    resetPct: number;
    newHoldStartAt: number;
    requiredHoldMs: number;
    scoreLocked: boolean;
  } | null;
  banner: string | null;
}

function emptyEvents(): AdvanceEvents {
  return {
    exploded: false,
    roundEnded: false,
    gameOver: false,
    subPhaseStarted: false,
    effectsChanged: false,
    passed: false,
    holdInterrupted: null,
    banner: null,
  };
}

/**
 * Advances continuous bomb time, effectiveHoldSec, and risk-zone scoring
 * across exact sub-step boundaries in (state.lastTickAt, now].
 */
export function advanceRoomTo(
  state: RoomState,
  now: number,
  rng: RngFn = Math.random
): AdvanceEvents {
  const ev = emptyEvents();
  if (state.phase !== "playing" || state.bombs.length === 0) {
    return ev;
  }

  let t = state.lastTickAt;
  if (now <= t) {
    for (const bomb of state.bombs) {
      recomputeBombProjections(state, bomb, now);
    }
    return ev;
  }

  const bomb = state.bombs[0];
  let guard = 0;

  while (t < now - EPS && state.phase === "playing" && guard++ < 64) {
    const holder = state.players.find((p) => p.id === bomb.holderId);
    const frozen = isBombFrozen(bomb, t);
    const speedUp = isBombSpeedUp(bomb, t);
    const disconnected = !!holder && !holder.connected;
    const drainRate = speedUp ? state.config.speedUp.multiplier : 1.0;

    // Next boundary timestamp inside (t, now]
    let nextT = now;

    if (frozen && bomb.freezeUntil !== null && bomb.freezeUntil > t + EPS) {
      nextT = Math.min(nextT, bomb.freezeUntil);
    }
    if (speedUp && bomb.speedUpUntil !== null && bomb.speedUpUntil > t + EPS) {
      nextT = Math.min(nextT, bomb.speedUpUntil);
    }
    if (disconnected && bomb.disconnectGraceAt !== null && bomb.disconnectGraceAt > t + EPS) {
      nextT = Math.min(nextT, bomb.disconnectGraceAt);
    }

    // Risk zone crossing boundaries (0.60 and 0.20)
    const ratioBefore = getTimeRatio(bomb);
    const hiddenRem = bomb.roundTotalSec * state.config.scoring.hiddenThresholdRatio;
    const unstableRem = bomb.roundTotalSec * state.config.scoring.unstableThresholdRatio;
    // If bombRemaining is already at the exact 60% or 20% threshold, we classify strictly below it.
    if (ratioBefore > state.config.scoring.hiddenThresholdRatio + EPS) {
      const dtToHidden = (bomb.remainingSec - hiddenRem) / drainRate;
      nextT = Math.min(nextT, t + dtToHidden * 1000);
    } else if (ratioBefore > state.config.scoring.unstableThresholdRatio + EPS) {
      const dtToUnstable = (bomb.remainingSec - unstableRem) / drainRate;
      nextT = Math.min(nextT, t + dtToUnstable * 1000);
    }

    // Bomb timer reaches 0
    if (bomb.remainingSec > EPS) {
      const dtToZero = bomb.remainingSec / drainRate;
      nextT = Math.min(nextT, t + dtToZero * 1000);
    }

    // Unstable score-lock unlock boundary
    if (
      !frozen &&
      !disconnected &&
      bomb.unstableScoreLocked &&
      bomb.holdStartAt !== null
    ) {
      const unlockAt = bomb.holdStartAt + bomb.unstableLockedTargetMs;
      if (unlockAt > t + EPS) {
        nextT = Math.min(nextT, unlockAt);
      }
    }

    // Overhold boom boundary (only when not frozen & not disconnected)
    if (!frozen && !disconnected) {
      const dtToOverhold = Math.max(0, bomb.secretOverholdSec - bomb.effectiveHoldSec);
      nextT = Math.min(nextT, t + dtToOverhold * 1000);
    }

    const dtSec = Math.max(0, (nextT - t) / 1000);

    // 1. Drain bomb remaining timer (affected by speed_up)
    bomb.remainingSec = Math.max(0, bomb.remainingSec - dtSec * drainRate);

    // 2. Advance effectiveHoldSec & score in REAL seconds (NOT affected by speed_up)
    if (!frozen && !disconnected && holder && holder.alive) {
      bomb.effectiveHoldSec += dtSec;

      if (!bomb.unstableScoreLocked && dtSec > 0) {
        if (ratioBefore > state.config.scoring.hiddenThresholdRatio + EPS) {
          const allowance = Math.max(
            0,
            state.config.scoring.calmCapSecPerTurn - bomb.calmScoredSecThisTurn
          );
          const scorable = Math.min(dtSec, allowance);
          if (scorable > 0) {
            const pts = scorable * state.config.scoring.calmMultiplier;
            bomb.calmScoredSecThisTurn += scorable;
            bomb.turnScoreEarned += pts;
            bomb.turnScoredSec += scorable;
            holder.score += pts;
            holder.totalHoldSec += scorable;
          }
          holder.heldCalmThisRound = true;
        } else if (ratioBefore > state.config.scoring.unstableThresholdRatio + EPS) {
          const pts = dtSec * state.config.scoring.hiddenMultiplier;
          bomb.turnScoreEarned += pts;
          bomb.turnScoredSec += dtSec;
          holder.score += pts;
          holder.totalHoldSec += dtSec;
          holder.heldDangerThisRound = true;
        } else {
          const pts = dtSec * state.config.scoring.unstableMultiplier;
          bomb.turnScoreEarned += pts;
          bomb.turnScoredSec += dtSec;
          holder.score += pts;
          holder.totalHoldSec += dtSec;
          holder.heldDangerThisRound = true;
        }
      }

      if (bomb.unstableScoreLocked && bomb.holdStartAt !== null) {
        if (nextT - bomb.holdStartAt >= bomb.unstableLockedTargetMs - EPS) {
          bomb.unstableScoreLocked = false;
          bomb.unstableLockedTargetMs = 0;
        }
      }
    }

    t = nextT;

    // 3. Expire completed effects at boundary t
    if (bomb.freezeUntil !== null && t >= bomb.freezeUntil - EPS) {
      bomb.freezeUntil = null;
      ev.effectsChanged = true;
      addLog(state, "🔥 Freeze wore off!", t);
    }
    if (bomb.speedUpUntil !== null && t >= bomb.speedUpUntil - EPS) {
      bomb.speedUpUntil = null;
      ev.effectsChanged = true;
      addLog(state, "⏱️ Bomb Speed Up ended.", t);
    }

    // 4. Check timer explosion (priority if both happen simultaneously)
    if (bomb.remainingSec <= EPS) {
      bomb.remainingSec = 0;
      const result = handleBombExplosion(state, bomb, "timer", t, rng);
      ev.exploded = true;
      ev.roundEnded = result.roundEnded;
      ev.gameOver = result.gameOver;
      ev.subPhaseStarted = result.subPhaseStarted;
      ev.banner = result.banner;
      state.lastTickAt = t;
      return ev;
    }

    // 5. Check secret overhold explosion
    if (
      !frozen &&
      !disconnected &&
      bomb.effectiveHoldSec >= bomb.secretOverholdSec - EPS
    ) {
      const result = handleBombExplosion(state, bomb, "overhold", t, rng);
      ev.exploded = true;
      ev.roundEnded = result.roundEnded;
      ev.gameOver = result.gameOver;
      ev.subPhaseStarted = result.subPhaseStarted;
      ev.banner = result.banner;
      state.lastTickAt = t;
      return ev;
    }

    // 6. Auto-pass after disconnect grace expires (if eligible & bomb still > 0)
    if (
      disconnected &&
      bomb.disconnectGraceAt !== null &&
      t >= bomb.disconnectGraceAt - EPS &&
      holder &&
      bomb.disconnectEligibleAtStart &&
      holder.graceUsedCount < state.config.disconnect.maxAutoPassPerMatch
    ) {
      const nextTarget = bomb.isNextRandom
        ? selectRandomFairTarget(state, holder.id, rng)
        : selectNextRingTarget(state, holder.id);
      holder.graceUsedCount += 1;
      bomb.disconnectGraceAt = null;
      bomb.disconnectEligibleAtStart = false;
      if (nextTarget) {
        assignBombToHolder(state, bomb, nextTarget.id, t, rng);
        ev.passed = true;
        ev.banner = `📡 #${holder.id} ${holder.name} disconnected → auto-passed to #${nextTarget.id} ${nextTarget.name}`;
        addLog(state, ev.banner, t);
      }
    }
  }

  state.lastTickAt = now;
  if (state.phase === "playing") {
    recomputeBombProjections(state, bomb, now);
  }
  return ev;
}

function handleBombExplosion(
  state: RoomState,
  bomb: BombState,
  reason: ExplosionReason,
  now: number,
  rng: RngFn
): {
  roundEnded: boolean;
  gameOver: boolean;
  subPhaseStarted: boolean;
  banner: string;
} {
  const prevRemaining = bomb.remainingSec;
  const prevRatio = getTimeRatio(bomb);
  const victim = state.players.find((p) => p.id === bomb.holderId);

  if (victim) {
    victim.alive = false;
    victim.role = "spectator";
    victim.score = round2(victim.score);
    victim.totalHoldSec = round2(victim.totalHoldSec);
  }

  state.explosionLog.push({
    round: state.currentRound,
    subPhase: state.subPhasesUsedThisRound,
    playerId: bomb.holderId,
    playerName: victim?.name ?? "UNKNOWN",
    reason,
    ts: now,
  });

  const reasonLabel = reason === "overhold" ? "OVERHOLD BOOM" : "TIME UP";
  const banner = `💥 ${reasonLabel}! #${bomb.holderId} ${victim?.name ?? ""} is OUT!`;
  addLog(state, banner, now);

  const aliveLeft = state.players.filter((p) => p.role === "player" && p.alive);
  if (aliveLeft.length <= 1) {
    finishMatch(state, now, true);
    return { roundEnded: true, gameOver: true, subPhaseStarted: false, banner };
  }

  // Overhold sub-phase patch: max 1 sub-phase per round if exploded at timeRatio > 0.50
  if (
    reason === "overhold" &&
    prevRatio > state.config.overhold.subPhaseThresholdRatio &&
    state.subPhasesUsedThisRound < state.config.overhold.maxSubPhasesPerRound
  ) {
    state.subPhasesUsedThisRound += 1;
    // Never reset bombRemaining higher than before the explosion
    bomb.remainingSec = Math.min(
      prevRemaining,
      Math.max(state.config.overhold.subPhaseMinRemainingSec, prevRemaining)
    );
    bomb.speedUpUntil = null;
    bomb.freezeUntil = null;
    bomb.holdStartAt = null;
    bomb.disconnectGraceAt = null;
    bomb.disconnectEligibleAtStart = false;

    buildRoundOrder(state, rng);
    const nextHolderId =
      state.roundOrder.find((id) =>
        state.players.some((p) => p.id === id && p.connected && p.alive)
      ) ?? aliveLeft[0].id;
    assignBombToHolder(state, bomb, nextHolderId, now, rng);
    state.nextRollAt = now + 1000;
    state.lastTickAt = now;

    const nextHolder = state.players.find((p) => p.id === nextHolderId);
    addLog(
      state,
      `🔁 Sub-phase continues Round ${state.currentRound}! #${nextHolderId} ${nextHolder?.name ?? ""} receives the bomb.`,
      now
    );
    return { roundEnded: false, gameOver: false, subPhaseStarted: true, banner };
  }

  // Round ends
  if (state.currentRound >= state.config.rounds) {
    finishMatch(state, now, false);
    return { roundEnded: true, gameOver: true, subPhaseStarted: false, banner };
  }

  // Intermission before next round
  state.phase = "intermission";
  state.currentRound += 1;
  state.roundStartAt = now + state.config.intermissionSec * 1000;
  state.nextRollAt = null;
  bomb.explodeAt = null;
  bomb.overholdAt = null;
  bomb.freezeUntil = null;
  bomb.speedUpUntil = null;
  bomb.holdStartAt = null;
  bomb.disconnectGraceAt = null;
  addLog(
    state,
    `⏳ Next round (${state.currentRound}/${state.config.rounds}) starts in ${state.config.intermissionSec}s.`,
    now
  );
  return { roundEnded: true, gameOver: false, subPhaseStarted: false, banner };
}

export function processEffectRolls(
  state: RoomState,
  now: number,
  rng: RngFn = Math.random
): AdvanceEvents {
  const ev = emptyEvents();
  if (state.phase !== "playing" || state.bombs.length === 0) return ev;

  const bomb = state.bombs[0];
  const ratio = getTimeRatio(bomb);
  const frozen = isBombFrozen(bomb, now);
  const disconnected = isHolderDisconnected(state, bomb);

  // 1. Freeze roll: only 4.0s <= effectiveHoldSec <= 5.5s, timeRatio >= 0.20, max 1/turn
  if (
    !frozen &&
    !disconnected &&
    !bomb.freezeUsedThisTurn &&
    bomb.effectiveHoldSec >= state.config.freeze.windowMinSec &&
    bomb.effectiveHoldSec <= state.config.freeze.windowMaxSec &&
    ratio >= state.config.freeze.minTimeRatio &&
    rng() < state.config.freeze.chancePerSec
  ) {
    const durSec = randRange(
      rng,
      state.config.freeze.durationMinSec,
      state.config.freeze.durationMaxSec
    );
    bomb.freezeUntil = now + durSec * 1000;
    bomb.freezeUsedThisTurn = true;
    bomb.holdStartAt = null; // cancel active hold bar
    ev.effectsChanged = true;
    ev.banner = `❄️ HOLDER FREEZE! Locked for ${durSec.toFixed(1)}s`;
    addLog(state, ev.banner, now);
  }

  // 2. Speed Up roll: timeRatio < 0.70, cooldown 12s, max 2/round
  if (
    !isBombSpeedUp(bomb, now) &&
    now >= bomb.speedUpCooldownUntil &&
    state.speedUpsUsedThisRound < state.config.speedUp.maxPerRound &&
    ratio < state.config.speedUp.maxTimeRatio &&
    rng() < state.config.speedUp.chancePerSec
  ) {
    const durSec = randRange(
      rng,
      state.config.speedUp.durationMinSec,
      state.config.speedUp.durationMaxSec
    );
    bomb.speedUpUntil = now + durSec * 1000;
    bomb.speedUpCooldownUntil = bomb.speedUpUntil + state.config.speedUp.cooldownSec * 1000;
    state.speedUpsUsedThisRound += 1;
    ev.effectsChanged = true;
    ev.banner = `⚡ BOMB SPEED UP! (${state.config.speedUp.multiplier}× drain for ${Math.round(durSec)}s)`;
    addLog(state, ev.banner, now);
  }

  // 3. Unstable 50% hold-bar interrupt (timeRatio < 0.20, NOT frozen, max 1/turn)
  if (
    !isBombFrozen(bomb, now) &&
    !disconnected &&
    ratio < state.config.unstable.maxTimeRatio &&
    !bomb.unstableInterruptUsedThisTurn &&
    bomb.holdStartAt !== null
  ) {
    const elapsedMs = now - bomb.holdStartAt;
    const resetProgressMs = Math.round(
      bomb.requiredHoldMs * state.config.unstable.interruptResetPct
    );
    if (
      elapsedMs > resetProgressMs + 100 &&
      elapsedMs < bomb.requiredHoldMs - 100 &&
      rng() < state.config.unstable.interruptChancePerSec
    ) {
      bomb.unstableInterruptUsedThisTurn = true;
      bomb.unstableScoreLocked = true;
      bomb.unstableLockedTargetMs = elapsedMs;
      bomb.holdStartAt = now - resetProgressMs;
      ev.effectsChanged = true;
      ev.holdInterrupted = {
        resetPct: state.config.unstable.interruptResetPct,
        newHoldStartAt: bomb.holdStartAt,
        requiredHoldMs: bomb.requiredHoldMs,
        scoreLocked: true,
      };
      ev.banner = "⚠️ UNSTABLE! Hold bar slipped back to 50%!";
      addLog(state, ev.banner, now);
    }
  }

  // Optional chain jump (disabled by default in v2.1)
  if (
    state.config.unstable.chainJumpEnabled &&
    ratio < state.config.unstable.maxTimeRatio &&
    bomb.remainingSec >= state.config.unstable.chainJumpMinRemainingSec &&
    state.chainJumpsUsedThisRound < state.config.unstable.chainJumpMaxPerRound &&
    !isBombFrozen(bomb, now) &&
    rng() < 0.08
  ) {
    const target = selectRandomFairTarget(state, bomb.holderId, rng);
    if (target) {
      state.chainJumpsUsedThisRound += 1;
      assignBombToHolder(state, bomb, target.id, now, rng);
      ev.passed = true;
      ev.banner = `⚡ CHAIN JUMP! Bomb jumped to #${target.id} ${target.name}!`;
      addLog(state, ev.banner, now);
    }
  }

  state.nextRollAt = now + 1000;
  recomputeBombProjections(state, bomb, now);
  return ev;
}

export function handlePassHoldStart(
  state: RoomState,
  playerId: number,
  now: number,
  rng: RngFn = Math.random
): { ok: true; holdStartAt: number; requiredHoldMs: number } | { ok: false; reason: string } {
  advanceRoomTo(state, now, rng);
  if (state.phase !== "playing" || state.bombs.length === 0) {
    return { ok: false, reason: "Match is not active." };
  }
  const bomb = state.bombs[0];
  if (bomb.holderId !== playerId) {
    return { ok: false, reason: "You are not holding the bomb." };
  }
  if (isBombFrozen(bomb, now)) {
    return { ok: false, reason: "You are frozen!" };
  }
  if (bomb.holdStartAt === null) {
    bomb.holdStartAt = now;
  }
  return { ok: true, holdStartAt: bomb.holdStartAt, requiredHoldMs: bomb.requiredHoldMs };
}

export function handlePassHoldCancel(
  state: RoomState,
  playerId: number,
  now: number,
  rng: RngFn = Math.random
): boolean {
  advanceRoomTo(state, now, rng);
  if (state.bombs.length === 0) return false;
  const bomb = state.bombs[0];
  if (bomb.holderId !== playerId) return false;
  bomb.holdStartAt = null;
  // Note: if player releases after an unstable interrupt, keep unstableScoreLocked cleared
  // only once they have no pending interrupt? Spec says lock during recharge back to mark;
  // resetting on cancel clears the partial hold and next hold starts from 0 (unlock handled cleanly).
  bomb.unstableScoreLocked = false;
  bomb.unstableLockedTargetMs = 0;
  return true;
}

export function handlePassCommit(
  state: RoomState,
  playerId: number,
  now: number,
  rng: RngFn = Math.random
):
  | { ok: true; fromId: number; toPlayer: PlayerState; wasRandom: boolean }
  | { ok: false; reason: string; events?: AdvanceEvents } {
  const advEvents = advanceRoomTo(state, now, rng);
  if (state.phase !== "playing" || state.bombs.length === 0) {
    return { ok: false, reason: "Match is not active.", events: advEvents };
  }
  const bomb = state.bombs[0];
  if (bomb.holderId !== playerId) {
    return { ok: false, reason: "You are not holding the bomb.", events: advEvents };
  }
  if (isBombFrozen(bomb, now)) {
    return { ok: false, reason: "Frozen! Wait until freeze ends.", events: advEvents };
  }
  if (bomb.holdStartAt === null) {
    return { ok: false, reason: "Hold not started.", events: advEvents };
  }

  const heldMs = now - bomb.holdStartAt;
  const minAllowedMs = bomb.requiredHoldMs - state.config.holdToPass.networkToleranceMs;
  if (heldMs < minAllowedMs) {
    return {
      ok: false,
      reason: `Hold incomplete (${Math.round(heldMs)}ms / ${bomb.requiredHoldMs}ms).`,
      events: advEvents,
    };
  }

  const fromPlayer = state.players.find((p) => p.id === playerId);
  const wasRandom = bomb.isNextRandom;
  const earned = round2(bomb.turnScoreEarned);
  const scoredSec = round2(bomb.turnScoredSec);
  const zoneBefore = getRiskZone(bomb, state.config);
  const multBefore =
    zoneBefore === "calm"
      ? state.config.scoring.calmMultiplier
      : zoneBefore === "hidden"
      ? state.config.scoring.hiddenMultiplier
      : state.config.scoring.unstableMultiplier;
  const totalAfter = round2(fromPlayer?.score ?? 0);

  const target = wasRandom
    ? selectRandomFairTarget(state, playerId, rng)
    : selectNextRingTarget(state, playerId);

  if (!target) {
    return { ok: false, reason: "No valid receiver available.", events: advEvents };
  }

  assignBombToHolder(state, bomb, target.id, now, rng);
  const msg = wasRandom
    ? `🎲 #${playerId} ${fromPlayer?.name ?? ""} dropped bomb randomly to #${target.id} ${target.name}!`
    : `#${playerId} ${fromPlayer?.name ?? ""} passed to #${target.id} ${target.name}`;
  addLog(state, msg, now);

  const scoreMsg = `#${playerId} ${fromPlayer?.name ?? ""}: +${earned.toFixed(1)} pts (${scoredSec.toFixed(1)}s ×${multBefore}) → ${totalAfter.toFixed(1)} total`;
  addScoreLog(state, scoreMsg, now);
  addLog(state, `📊 ${scoreMsg}`, now);

  return { ok: true, fromId: playerId, toPlayer: target, wasRandom };
}

export function handlePlayerDisconnect(
  state: RoomState,
  playerId: number,
  now: number,
  rng: RngFn = Math.random
): AdvanceEvents {
  const ev = advanceRoomTo(state, now, rng);
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return ev;

  player.connected = false;
  player.disconnectedAt = now;
  addLog(state, `📴 #${player.id} ${player.name} disconnected.`, now);

  if (state.phase === "playing" && state.bombs.length > 0) {
    const bomb = state.bombs[0];
    if (bomb.holderId === playerId) {
      bomb.holdStartAt = null;
      bomb.unstableScoreLocked = false;
      bomb.unstableLockedTargetMs = 0;
      setupDisconnectGraceIfEligible(state, bomb, player, now);
      recomputeBombProjections(state, bomb, now);
      ev.effectsChanged = true;
    }
  }
  return ev;
}

export function pauseGame(
  state: RoomState,
  now: number,
  rng: RngFn = Math.random
): { ok: true } | { ok: false; error: string } {
  if (state.phase !== "playing") {
    return { ok: false, error: "Game is not currently playing." };
  }
  advanceRoomTo(state, now, rng);
  if (state.phase !== "playing") {
    return { ok: false, error: "Game ended before pausing." };
  }
  state.phase = "paused";
  state.pausedAt = now;
  addLog(state, "⏸️ Game paused by Host.", now);
  return { ok: true };
}

export function resumeGame(
  state: RoomState,
  now: number
): { ok: true; pausedDuration: number } | { ok: false; error: string } {
  if (state.phase !== "paused" || state.pausedAt === null) {
    return { ok: false, error: "Game is not paused." };
  }

  const pausedDuration = Math.max(0, now - state.pausedAt);

  if (state.nextRollAt !== null) state.nextRollAt += pausedDuration;
  if (state.roundStartAt !== null) state.roundStartAt += pausedDuration;

  for (const bomb of state.bombs) {
    if (bomb.explodeAt !== null) bomb.explodeAt += pausedDuration;
    if (bomb.overholdAt !== null) bomb.overholdAt += pausedDuration;
    if (bomb.freezeUntil !== null) bomb.freezeUntil += pausedDuration;
    if (bomb.speedUpUntil !== null) bomb.speedUpUntil += pausedDuration;
    if (bomb.speedUpCooldownUntil > 0) bomb.speedUpCooldownUntil += pausedDuration;
    if (bomb.holdStartAt !== null) bomb.holdStartAt += pausedDuration;
    if (bomb.disconnectGraceAt !== null) bomb.disconnectGraceAt += pausedDuration;
  }

  for (const p of state.players) {
    if (p.disconnectedAt !== null) p.disconnectedAt += pausedDuration;
  }

  state.lastTickAt = now;
  state.pausedAt = null;
  state.phase = "playing";

  for (const bomb of state.bombs) {
    recomputeBombProjections(state, bomb, now);
  }

  addLog(state, "▶️ Game resumed by Host.", now);
  return { ok: true, pausedDuration };
}

export function rankPlayers(players: PlayerState[]): RankedPlayerSummary[] {
  const sorted = [...players].sort((a, b) => {
    const scoreDiff = Math.round(b.score * 100) - Math.round(a.score * 100);
    if (scoreDiff !== 0) return scoreDiff;
    const holdDiff = round2(b.totalHoldSec) - round2(a.totalHoldSec);
    if (Math.abs(holdDiff) > EPS) return holdDiff;
    if (b.holdCount !== a.holdCount) return b.holdCount - a.holdCount;
    if (a.graceUsedCount !== b.graceUsedCount) return a.graceUsedCount - b.graceUsedCount;
    return a.id - b.id;
  });

  return sorted.map((p, idx) => ({
    rank: idx + 1,
    id: p.id,
    name: p.name,
    avatarBg: p.avatarBg,
    alive: p.alive,
    score: round2(p.score),
    totalHoldSec: round2(p.totalHoldSec),
    holdCount: p.holdCount,
    graceUsedCount: p.graceUsedCount,
  }));
}

export function finishMatch(state: RoomState, now: number, endedEarly: boolean): void {
  state.phase = "finished";
  state.nextRollAt = null;
  state.roundStartAt = null;
  state.pausedAt = null;
  state.cleanupAt = now + state.config.cleanup.idleRoomTtlMs;

  for (const bomb of state.bombs) {
    bomb.explodeAt = null;
    bomb.overholdAt = null;
    bomb.freezeUntil = null;
    bomb.speedUpUntil = null;
    bomb.holdStartAt = null;
    bomb.disconnectGraceAt = null;
  }

  const participants = state.players.filter(
    (p) => p.role === "player" || state.explosionLog.some((e) => e.playerId === p.id)
  );
  const survivors = rankPlayers(participants.filter((p) => p.alive));
  const eliminated = rankPlayers(participants.filter((p) => !p.alive));
  const avgGroupHoldSec =
    participants.length > 0
      ? round2(
          participants.reduce((sum, p) => sum + p.totalHoldSec, 0) / participants.length
        )
      : 0;

  const summary: EndgameSummary = {
    winner: survivors[0] ?? null,
    survivors,
    eliminated,
    avgGroupHoldSec,
    totalRoundsPlayed: state.currentRound,
    endedEarly,
    explosionLog: [...state.explosionLog],
  };

  state.endgameSummary = summary;
  addLog(
    state,
    summary.winner
      ? `🏆 Game Over! Winner: #${summary.winner.id} ${summary.winner.name} (${summary.winner.score.toFixed(2)} pts)`
      : "🏁 Game Over!",
    now
  );
}

/**
 * Single unified alarm scheduler timestamp across all timers.
 */
export function computeNextAlarmAt(state: RoomState, now: number): number | null {
  const candidates: number[] = [];

  if (typeof state.hostReconnectDeadlineAt === "number") {
    candidates.push(state.hostReconnectDeadlineAt);
  }

  if (state.phase === "playing") {
    if (state.nextRollAt !== null) candidates.push(state.nextRollAt);
    for (const bomb of state.bombs) {
      if (bomb.explodeAt !== null) candidates.push(bomb.explodeAt);
      if (bomb.overholdAt !== null) candidates.push(bomb.overholdAt);
      if (bomb.freezeUntil !== null) candidates.push(bomb.freezeUntil);
      if (bomb.speedUpUntil !== null) candidates.push(bomb.speedUpUntil);
      if (bomb.disconnectGraceAt !== null) candidates.push(bomb.disconnectGraceAt);
    }
  } else if (state.phase === "intermission") {
    if (state.roundStartAt !== null) candidates.push(state.roundStartAt);
  } else if (state.phase === "lobby" || state.phase === "finished") {
    if (state.cleanupAt > now) candidates.push(state.cleanupAt);
  }

  if (candidates.length === 0) return null;
  const earliest = Math.min(...candidates);
  return Math.max(now + 20, Math.ceil(earliest));
}

// ============================================================
// Public View Projectors (zero leaks of secretOverholdSec/hostToken)
// ============================================================

function toPublicPlayer(state: RoomState, p: PlayerState, now: number): PublicPlayerSummary {
  const bomb = state.bombs.find((b) => b.holderId === p.id && p.alive);
  return {
    id: p.id,
    name: p.name,
    avatarBg: p.avatarBg,
    role: p.role,
    alive: p.alive,
    connected: p.connected,
    score: round2(p.score),
    totalHoldSec: round2(p.totalHoldSec),
    holdCount: p.holdCount,
    graceUsedCount: p.graceUsedCount,
    isHolding: Boolean(bomb),
    isFrozen: Boolean(bomb && isBombFrozen(bomb, now)),
    isDisconnectedGrace: Boolean(bomb && bomb.disconnectGraceAt !== null),
  };
}

export function buildHostView(state: RoomState, now: number): HostView {
  const players = state.players.map((p) => toPublicPlayer(state, p, now));
  const aliveCount = state.players.filter((p) => p.role === "player" && p.alive).length;
  const totalPlayers = state.players.filter((p) => p.role === "player").length;

  const bombs: PublicBombHostView[] = state.bombs.map((bomb) => {
    const holder = state.players.find((p) => p.id === bomb.holderId);
    const ratio = getTimeRatio(bomb);
    const timerHidden = ratio < state.config.scoring.hiddenThresholdRatio;
    const riskZone = getRiskZone(bomb, state.config);
    const ringNext = peekNextRingTarget(state, bomb.holderId);
    return {
      id: bomb.id,
      holderId: bomb.holderId,
      holderName: holder?.name ?? "",
      holderAvatarBg: holder?.avatarBg ?? "#ff9b54",
      roundTotalSec: bomb.roundTotalSec,
      remainingSec: timerHidden ? null : Math.max(0, bomb.remainingSec),
      timerHidden,
      riskZone,
      effectiveHoldSec: Math.max(0, bomb.effectiveHoldSec),
      isFrozen: isBombFrozen(bomb, now),
      freezeUntil: bomb.freezeUntil,
      isSpeedUp: isBombSpeedUp(bomb, now),
      speedUpUntil: bomb.speedUpUntil,
      isUnstable: riskZone === "unstable",
      isDisconnectGrace: bomb.disconnectGraceAt !== null,
      disconnectGraceAt: bomb.disconnectGraceAt,
      warnYellowSec: state.config.overhold.warnYellowSec,
      warnRedSec: state.config.overhold.warnRedSec,
      nextTarget: ringNext ? { id: ringNext.id, name: ringNext.name } : null,
    };
  });

  return {
    roomCode: state.roomCode,
    hasPassword: Boolean(state.roomPassword),
    phase: state.phase,
    currentRound: state.currentRound,
    totalRounds: state.config.rounds,
    subPhasesUsedThisRound: state.subPhasesUsedThisRound,
    showTimer: state.showTimer,
    roundStartAt: state.roundStartAt,
    pausedAt: state.pausedAt,
    minPlayers: state.config.minPlayers,
    configSummary: {
      rounds: state.config.rounds,
      intermissionSec: state.config.intermissionSec,
      minPlayers: state.config.minPlayers,
      maxPlayers: state.config.maxPlayers,
      roundSecOverride: state.config.roundSec.overrideSec,
      defaultRequiredHoldMs: state.config.holdToPass.defaultRequiredMs,
      showTimer: state.showTimer,
      chainJumpEnabled: state.config.unstable.chainJumpEnabled,
    },
    aliveCount,
    totalPlayers,
    players,
    bombs,
    logs: state.logs.slice(-8),
    endgameSummary: state.endgameSummary,
  };
}

export function buildPlayerView(state: RoomState, playerId: number | null, now: number): PlayerView {
  const players = state.players.map((p) => toPublicPlayer(state, p, now));
  const meState = playerId !== null ? state.players.find((p) => p.id === playerId) ?? null : null;
  const me = meState ? toPublicPlayer(state, meState, now) : null;
  const aliveCount = state.players.filter((p) => p.role === "player" && p.alive).length;
  const totalPlayers = state.players.filter((p) => p.role === "player").length;

  const bombs: PublicBombPlayerView[] = state.bombs.map((bomb) => {
    const holder = state.players.find((p) => p.id === bomb.holderId);
    const isMyBomb = meState !== null && meState.alive && bomb.holderId === meState.id;
    const ratio = getTimeRatio(bomb);
    const timerHidden = ratio < state.config.scoring.hiddenThresholdRatio;
    const riskZone = getRiskZone(bomb, state.config);

    let nextTarget: NextTargetInfo | null = null;
    if (isMyBomb) {
      // Always display next player in ring list on player UI regardless of hidden random effect
      const ringNext = peekNextRingTarget(state, bomb.holderId);
      nextTarget = ringNext
        ? { isRandom: false, id: ringNext.id, name: ringNext.name, avatarBg: ringNext.avatarBg }
        : null;
    }

    return {
      id: bomb.id,
      holderId: bomb.holderId,
      holderName: holder?.name ?? "",
      holderAvatarBg: holder?.avatarBg ?? "#ff9b54",
      roundTotalSec: bomb.roundTotalSec,
      remainingSec: timerHidden ? null : Math.max(0, bomb.remainingSec),
      timerHidden,
      riskZone,
      effectiveHoldSec: Math.max(0, bomb.effectiveHoldSec),
      requiredHoldMs: bomb.requiredHoldMs,
      holdStartAt: isMyBomb ? bomb.holdStartAt : null,
      isFrozen: isBombFrozen(bomb, now),
      freezeUntil: bomb.freezeUntil,
      isSpeedUp: isBombSpeedUp(bomb, now),
      speedUpUntil: bomb.speedUpUntil,
      isUnstable: riskZone === "unstable",
      unstableScoreLocked: isMyBomb ? bomb.unstableScoreLocked : false,
      currentMultiplier:
        isBombFrozen(bomb, now) || (isMyBomb && bomb.unstableScoreLocked) || bomb.disconnectGraceAt !== null
          ? 0
          : riskZone === "calm"
          ? bomb.calmScoredSecThisTurn >= state.config.scoring.calmCapSecPerTurn - EPS
            ? 0
            : state.config.scoring.calmMultiplier
          : riskZone === "hidden"
          ? state.config.scoring.hiddenMultiplier
          : state.config.scoring.unstableMultiplier,
      calmCapReached:
        riskZone === "calm" &&
        bomb.calmScoredSecThisTurn >= state.config.scoring.calmCapSecPerTurn - EPS,
      isDisconnectGrace: bomb.disconnectGraceAt !== null,
      warnYellowSec: state.config.overhold.warnYellowSec,
      warnRedSec: state.config.overhold.warnRedSec,
      nextTarget,
    };
  });

  return {
    roomCode: state.roomCode,
    hasPassword: Boolean(state.roomPassword),
    phase: state.phase,
    currentRound: state.currentRound,
    totalRounds: state.config.rounds,
    roundStartAt: state.roundStartAt,
    showTimer: state.showTimer,
    hostDisconnected:
      typeof state.hostReconnectDeadlineAt === "number" &&
      state.hostReconnectDeadlineAt > now,
    hostReconnectDeadlineAt: state.hostReconnectDeadlineAt ?? null,
    me,
    isHolding: Boolean(me && me.alive && state.bombs.some((b) => b.holderId === me.id)),
    aliveCount,
    totalPlayers,
    players,
    bombs,
    logs: state.logs.slice(-6),
    scoreLogs: me
      ? state.scoreLogs.filter((l) => l.text.startsWith(`#${me.id} `)).slice(-5)
      : [],
    endgameSummary: state.endgameSummary,
  };
}
