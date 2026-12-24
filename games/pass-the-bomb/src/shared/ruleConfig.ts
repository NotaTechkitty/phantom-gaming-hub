export interface RuleConfig {
  rounds: number;
  intermissionSec: number;
  minPlayers: number;
  maxPlayers: number;
  maxNameLength: number;
  bombsPerRoom: number;
  roundSec: {
    secPerAlive: number;
    minSec: number;
    maxSec: number;
    jitterPct: number;
    overrideSec: number | null;
  };
  holdToPass: {
    defaultRequiredMs: number;
    minRequiredMs: number;
    maxRequiredMs: number;
    networkToleranceMs: number;
  };
  scoring: {
    hiddenThresholdRatio: number;
    unstableThresholdRatio: number;
    calmMultiplier: number;
    calmCapSecPerTurn: number;
    hiddenMultiplier: number;
    unstableMultiplier: number;
  };
  overhold: {
    minSec: number;
    maxSec: number;
    warnYellowSec: number;
    warnRedSec: number;
    subPhaseThresholdRatio: number;
    subPhaseMinRemainingSec: number;
    maxSubPhasesPerRound: number;
  };
  freeze: {
    windowMinSec: number;
    windowMaxSec: number;
    minTimeRatio: number;
    chancePerSec: number;
    durationMinSec: number;
    durationMaxSec: number;
    maxPerTurn: number;
  };
  speedUp: {
    maxTimeRatio: number;
    chancePerSec: number;
    multiplier: number;
    durationMinSec: number;
    durationMaxSec: number;
    cooldownSec: number;
    maxPerRound: number;
  };
  dropRandom: {
    maxTimeRatio: number;
    chancePerTurn: number;
  };
  unstable: {
    maxTimeRatio: number;
    requiredHoldMinMs: number;
    requiredHoldMaxMs: number;
    interruptChancePerSec: number;
    interruptResetPct: number;
    maxInterruptsPerTurn: number;
    chainJumpEnabled: boolean;
    chainJumpMinRemainingSec: number;
    chainJumpMaxPerRound: number;
  };
  fairness: {
    weightAlpha: number;
    avgFloorSec: number;
    minWeight: number;
    maxWeight: number;
  };
  disconnect: {
    graceSec: number;
    minBombRemainingForAutoPassSec: number;
    maxAutoPassPerMatch: number;
  };
  cleanup: {
    idleRoomTtlMs: number;
  };
  ui: {
    defaultShowTimer: boolean;
  };
}

export interface LobbyConfigPatch {
  rounds?: number;
  intermissionSec?: number;
  minPlayers?: number;
  maxPlayers?: number;
  roundSecOverride?: number | null;
  defaultRequiredHoldMs?: number;
  showTimer?: boolean;
  chainJumpEnabled?: boolean;
}

export const RULE_CONFIG: Readonly<RuleConfig> = Object.freeze({
  rounds: 4,
  intermissionSec: 6,
  minPlayers: 3,
  maxPlayers: 20,
  maxNameLength: 16,
  bombsPerRoom: 1,
  roundSec: Object.freeze({
    secPerAlive: 4.5,
    minSec: 45,
    maxSec: 95,
    jitterPct: 0.12,
    overrideSec: null,
  }),
  holdToPass: Object.freeze({
    defaultRequiredMs: 1400,
    minRequiredMs: 1200,
    maxRequiredMs: 1500,
    networkToleranceMs: 120,
  }),
  scoring: Object.freeze({
    hiddenThresholdRatio: 0.6,
    unstableThresholdRatio: 0.2,
    calmMultiplier: 5.0,
    calmCapSecPerTurn: 3.0,
    hiddenMultiplier: 12.5,
    unstableMultiplier: 20.0,
  }),
  overhold: Object.freeze({
    minSec: 6.0,
    maxSec: 8.5,
    warnYellowSec: 4.0,
    warnRedSec: 6.0,
    subPhaseThresholdRatio: 0.5,
    subPhaseMinRemainingSec: 35,
    maxSubPhasesPerRound: 1,
  }),
  freeze: Object.freeze({
    windowMinSec: 4.0,
    windowMaxSec: 5.5,
    minTimeRatio: 0.2,
    chancePerSec: 0.18,
    durationMinSec: 3.0,
    durationMaxSec: 4.0,
    maxPerTurn: 1,
  }),
  speedUp: Object.freeze({
    maxTimeRatio: 0.7,
    chancePerSec: 0.12,
    multiplier: 1.5,
    durationMinSec: 8.0,
    durationMaxSec: 12.0,
    cooldownSec: 12.0,
    maxPerRound: 2,
  }),
  dropRandom: Object.freeze({
    maxTimeRatio: 0.5,
    chancePerTurn: 0.28,
  }),
  unstable: Object.freeze({
    maxTimeRatio: 0.2,
    requiredHoldMinMs: 1900,
    requiredHoldMaxMs: 2200,
    interruptChancePerSec: 0.35,
    interruptResetPct: 0.5,
    maxInterruptsPerTurn: 1,
    chainJumpEnabled: false,
    chainJumpMinRemainingSec: 3.0,
    chainJumpMaxPerRound: 1,
  }),
  fairness: Object.freeze({
    weightAlpha: 0.6,
    avgFloorSec: 10,
    minWeight: 0.25,
    maxWeight: 3.0,
  }),
  disconnect: Object.freeze({
    graceSec: 5.0,
    minBombRemainingForAutoPassSec: 5.0,
    maxAutoPassPerMatch: 1,
  }),
  cleanup: Object.freeze({
    idleRoomTtlMs: 30 * 60 * 1000,
  }),
  ui: Object.freeze({
    defaultShowTimer: true,
  }),
});

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function cloneRuleConfig(base: RuleConfig = RULE_CONFIG): RuleConfig {
  return {
    ...base,
    roundSec: { ...base.roundSec },
    holdToPass: { ...base.holdToPass },
    scoring: { ...base.scoring },
    overhold: { ...base.overhold },
    freeze: { ...base.freeze },
    speedUp: { ...base.speedUp },
    dropRandom: { ...base.dropRandom },
    unstable: { ...base.unstable },
    fairness: { ...base.fairness },
    disconnect: { ...base.disconnect },
    cleanup: { ...base.cleanup },
    ui: { ...base.ui },
  };
}

export function mergeRuleConfig(
  base: RuleConfig = RULE_CONFIG,
  patch?: LobbyConfigPatch
): RuleConfig {
  const next = cloneRuleConfig(base);
  if (!patch) return next;

  if (typeof patch.maxPlayers === "number" && Number.isFinite(patch.maxPlayers)) {
    next.maxPlayers = clamp(Math.round(patch.maxPlayers), 2, 20);
  }
  if (typeof patch.rounds === "number" && Number.isFinite(patch.rounds)) {
    next.rounds = clamp(Math.round(patch.rounds), 1, 10);
  }
  if (typeof patch.intermissionSec === "number" && Number.isFinite(patch.intermissionSec)) {
    next.intermissionSec = clamp(Math.round(patch.intermissionSec), 2, 20);
  }
  if (typeof patch.minPlayers === "number" && Number.isFinite(patch.minPlayers)) {
    next.minPlayers = clamp(Math.round(patch.minPlayers), 2, next.maxPlayers);
  }
  if (patch.roundSecOverride === null) {
    next.roundSec.overrideSec = null;
  } else if (
    typeof patch.roundSecOverride === "number" &&
    Number.isFinite(patch.roundSecOverride)
  ) {
    next.roundSec.overrideSec = clamp(Math.round(patch.roundSecOverride), 10, 300);
  }
  if (
    typeof patch.defaultRequiredHoldMs === "number" &&
    Number.isFinite(patch.defaultRequiredHoldMs)
  ) {
    next.holdToPass.defaultRequiredMs = clamp(
      Math.round(patch.defaultRequiredHoldMs),
      next.holdToPass.minRequiredMs,
      next.holdToPass.maxRequiredMs
    );
  }
  if (typeof patch.showTimer === "boolean") {
    next.ui.defaultShowTimer = patch.showTimer;
  }
  if (typeof patch.chainJumpEnabled === "boolean") {
    next.unstable.chainJumpEnabled = patch.chainJumpEnabled;
  }

  return next;
}
