import type { LobbyConfigPatch, RuleConfig } from "./ruleConfig";

export type RoomPhase = "lobby" | "playing" | "paused" | "intermission" | "finished";
export type PlayerRole = "player" | "spectator";
export type ExplosionReason = "timer" | "overhold";
export type BombRiskZone = "calm" | "hidden" | "unstable";

export interface PlayerState {
  id: number;
  sessionToken: string;
  name: string;
  avatarBg: string;
  role: PlayerRole;
  alive: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  score: number;
  totalHoldSec: number;
  holdCount: number;
  graceUsedCount: number;
  hasEverHeld: boolean;
  heldThisRound: boolean;
  heldCalmThisRound: boolean;
  heldDangerThisRound: boolean;
}

export interface BombState {
  id: string;
  holderId: number;
  roundTotalSec: number;
  remainingSec: number;
  effectiveHoldSec: number;
  calmScoredSecThisTurn: number;
  turnScoreEarned: number;
  turnScoredSec: number;
  /** SERVER-ONLY: never exposed to Host or Mobile clients */
  secretOverholdSec: number;
  isNextRandom: boolean;
  requiredHoldMs: number;
  holdStartAt: number | null;
  freezeUntil: number | null;
  freezeUsedThisTurn: boolean;
  speedUpUntil: number | null;
  speedUpCooldownUntil: number;
  unstableInterruptUsedThisTurn: boolean;
  unstableScoreLocked: boolean;
  unstableLockedTargetMs: number;
  disconnectGraceAt: number | null;
  disconnectEligibleAtStart: boolean;
  /** SERVER-ONLY projected timestamps used by DO alarm */
  explodeAt: number | null;
  overholdAt: number | null;
}

export interface LogEntry {
  id: number;
  text: string;
  ts: number;
}

export interface ExplosionLogEntry {
  round: number;
  subPhase: number;
  playerId: number;
  playerName: string;
  reason: ExplosionReason;
  ts: number;
}

export interface RankedPlayerSummary {
  rank: number;
  id: number;
  name: string;
  avatarBg: string;
  alive: boolean;
  score: number;
  totalHoldSec: number;
  holdCount: number;
  graceUsedCount: number;
}

export interface EndgameSummary {
  winner: RankedPlayerSummary | null;
  survivors: RankedPlayerSummary[];
  eliminated: RankedPlayerSummary[];
  avgGroupHoldSec: number;
  totalRoundsPlayed: number;
  endedEarly: boolean;
  explosionLog: ExplosionLogEntry[];
}

export interface RoomState {
  roomCode: string;
  hostToken: string;
  /** SERVER-ONLY: never exposed to clients */
  roomPassword: string;
  phase: RoomPhase;
  config: RuleConfig;
  currentRound: number;
  subPhasesUsedThisRound: number;
  speedUpsUsedThisRound: number;
  chainJumpsUsedThisRound: number;
  players: PlayerState[];
  nextSeatId: number;
  /** SERVER-ONLY for Host display (never sent to Host client) */
  roundOrder: number[];
  visitedInRound: number[];
  bombs: BombState[];
  lastTickAt: number;
  pausedAt: number | null;
  nextRollAt: number | null;
  roundStartAt: number | null;
  hostReconnectDeadlineAt?: number | null;
  cleanupAt: number;
  logs: LogEntry[];
  scoreLogs: LogEntry[];
  nextLogId: number;
  explosionLog: ExplosionLogEntry[];
  endgameSummary: EndgameSummary | null;
  showTimer: boolean;
}

// ============================================================
// Public Projections (NEVER expose secretOverholdSec/hostToken)
// ============================================================

export interface PublicPlayerSummary {
  id: number;
  name: string;
  avatarBg: string;
  role: PlayerRole;
  alive: boolean;
  connected: boolean;
  score: number;
  totalHoldSec: number;
  holdCount: number;
  graceUsedCount: number;
  isHolding: boolean;
  isFrozen: boolean;
  isDisconnectedGrace: boolean;
}

export interface PublicBombHostView {
  id: string;
  holderId: number;
  holderName: string;
  holderAvatarBg: string;
  roundTotalSec: number;
  remainingSec: number | null;
  timerHidden: boolean;
  riskZone: BombRiskZone;
  effectiveHoldSec: number;
  isFrozen: boolean;
  freezeUntil: number | null;
  isSpeedUp: boolean;
  speedUpUntil: number | null;
  isUnstable: boolean;
  isDisconnectGrace: boolean;
  disconnectGraceAt: number | null;
  warnYellowSec: number;
  warnRedSec: number;
  nextTarget: { id: number; name: string } | null;
}

export interface HostView {
  roomCode: string;
  hasPassword: boolean;
  phase: RoomPhase;
  currentRound: number;
  totalRounds: number;
  subPhasesUsedThisRound: number;
  showTimer: boolean;
  roundStartAt: number | null;
  pausedAt: number | null;
  minPlayers: number;
  configSummary: {
    rounds: number;
    intermissionSec: number;
    minPlayers: number;
    maxPlayers: number;
    roundSecOverride: number | null;
    defaultRequiredHoldMs: number;
    showTimer: boolean;
    chainJumpEnabled: boolean;
  };
  aliveCount: number;
  totalPlayers: number;
  players: PublicPlayerSummary[];
  bombs: PublicBombHostView[];
  logs: LogEntry[];
  endgameSummary: EndgameSummary | null;
}

export type NextTargetInfo =
  | { isRandom: true }
  | { isRandom: false; id: number; name: string; avatarBg: string };

export interface PublicBombPlayerView {
  id: string;
  holderId: number;
  holderName: string;
  holderAvatarBg: string;
  roundTotalSec: number;
  remainingSec: number | null;
  timerHidden: boolean;
  riskZone: BombRiskZone;
  effectiveHoldSec: number;
  requiredHoldMs: number;
  holdStartAt: number | null;
  isFrozen: boolean;
  freezeUntil: number | null;
  isSpeedUp: boolean;
  speedUpUntil: number | null;
  isUnstable: boolean;
  unstableScoreLocked: boolean;
  currentMultiplier: number;
  calmCapReached: boolean;
  isDisconnectGrace: boolean;
  warnYellowSec: number;
  warnRedSec: number;
  /** ONLY populated when the recipient IS the current bomb holder */
  nextTarget: NextTargetInfo | null;
}

export interface PlayerView {
  roomCode: string;
  hasPassword: boolean;
  phase: RoomPhase;
  currentRound: number;
  totalRounds: number;
  roundStartAt: number | null;
  showTimer: boolean;
  hostDisconnected?: boolean;
  hostReconnectDeadlineAt?: number | null;
  me: PublicPlayerSummary | null;
  isHolding: boolean;
  aliveCount: number;
  totalPlayers: number;
  players: PublicPlayerSummary[];
  bombs: PublicBombPlayerView[];
  logs: LogEntry[];
  scoreLogs: LogEntry[];
  endgameSummary: EndgameSummary | null;
}

// ============================================================
// WebSocket Protocol
// ============================================================

export type ClientMessage =
  | { type: "HOST_UPDATE_CONFIG"; patch: LobbyConfigPatch }
  | { type: "HOST_KICK_PLAYER"; playerId: number }
  | { type: "HOST_START_MATCH" }
  | { type: "HOST_PAUSE_TOGGLE" }
  | { type: "HOST_FINISH_MATCH" }
  | { type: "HOST_TOGGLE_TIMER"; showTimer: boolean }
  | { type: "HOST_RESET_LOBBY" }
  | { type: "HOST_CLOSE_ROOM" }
  | { type: "HOST_RECONNECT"; roomCode: string; hostToken: string }
  | { type: "PASS_HOLD_START" }
  | { type: "PASS_HOLD_CANCEL" }
  | { type: "PASS_COMMIT" }
  | { type: "PING"; clientTs: number };

export interface DeltaPacket {
  reason: string;
  bomb?: Partial<PublicBombHostView | PublicBombPlayerView> & { id: string };
  logs?: LogEntry[];
  playersPatch?: PublicPlayerSummary[];
  holdInterrupted?: {
    resetPct: number;
    newHoldStartAt: number;
    requiredHoldMs: number;
    scoreLocked: boolean;
  };
  eventBanner?: string;
}

export type ServerMessage =
  | { type: "FULL_STATE"; role: "host"; serverNow: number; state: HostView }
  | {
      type: "FULL_STATE";
      role: "player";
      serverNow: number;
      state: PlayerView;
      sessionToken?: string;
      receivedBomb?: boolean;
    }
  | {
      type: "DELTA";
      serverNow: number;
      delta: DeltaPacket;
      receivedBomb?: boolean;
      hostState?: HostView;
      playerState?: PlayerView;
    }
  | { type: "PASS_REJECTED"; serverNow: number; reason: string }
  | { type: "KICKED"; serverNow: number; reason: string }
  | { type: "ROOM_CLOSED"; serverNow: number; reason: string }
  | { type: "ERROR"; serverNow: number; message: string; code?: string }
  | { type: "PONG"; serverNow: number; clientTs: number };

export interface SocketAttachment {
  role: "host" | "player";
  playerId: number | null;
  sessionToken: string | null;
  roomCode: string;
}
