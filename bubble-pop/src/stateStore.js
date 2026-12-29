import { BRIGHT_PALETTES, CLASSIC_PALETTE, STORAGE_KEY, getDefaultSettings } from "./config.js";
import { assignBrightColors, fisherYatesShuffle, generateHexSeed } from "./rngEngine.js";

export function createInitialState({
  poolMode = "range",
  min = 1,
  max = 100,
  pool = null,
  excludedList = [],
  targetK = 10,
  customSeed = "",
  prevSettings = null,
} = {}) {
  const excludedSet = new Set(excludedList || []);
  const finalPool = pool || Array.from({ length: max - min + 1 }, (_, i) => min + i).filter((n) => !excludedSet.has(n));
  const seed = customSeed && customSeed.trim() ? customSeed.trim() : generateHexSeed();
  const colorSeed = generateHexSeed();
  const prefersReduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const settings = getDefaultSettings(prevSettings, prefersReduced);

  return {
    version: 1,
    poolMode,
    min,
    max,
    pool: finalPool,
    excludedList: [...excludedSet].sort((a, b) => a - b),
    targetK,
    seed,
    colorSeed,
    colorMap: assignBrightColors(finalPool, colorSeed),
    deck: fisherYatesShuffle(finalPool, seed),
    cursor: 0,
    aliveList: [...finalPool],
    history: [],
    settings,
    createdAt: new Date().toISOString(),
  };
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.pool) || !Array.isArray(parsed.deck)) {
      return null;
    }
    if (
      parsed.pool.length < 2 ||
      !Number.isInteger(parsed.targetK) ||
      parsed.targetK < 1 ||
      parsed.targetK >= parsed.pool.length
    ) {
      return null;
    }
    if (typeof parsed.settings.ambientBubble !== "boolean") parsed.settings.ambientBubble = true;
    parsed.settings.fxMode = "hybrid";
    parsed.settings.lowFx = false;
    if (typeof parsed.settings.tintSprite !== "boolean") parsed.settings.tintSprite = true;
    if (!Array.isArray(parsed.excludedList)) parsed.excludedList = [];
    return parsed;
  } catch {
    return null;
  }
}

export function applyCutCommit(state, { action, x, cutsIntoK, stage1Removed, stage2Removed, newlyRemoved }) {
  state.cursor += x;
  const removeSet = new Set(newlyRemoved);
  state.aliveList = state.aliveList.filter((c) => !removeSet.has(c));

  const record = {
    round: state.history.length + 1,
    action,
    cutCount: x,
    cutsIntoK,
    stage1Removed,
    stage2Removed,
    newlyRemoved,
    remainingCount: state.aliveList.length,
    ts: new Date().toISOString(),
  };
  state.history.push(record);
  saveState(state);
  return { state, record };
}

export function startNewRoundWithSurvivors(state) {
  if (state.aliveList.length < 2) return null;
  const survivors = [...state.aliveList];
  const nextK = survivors.length > 2 ? Math.max(1, Math.floor(survivors.length / 2)) : 1;
  const nextState = createInitialState({
    poolMode: "list",
    min: Math.min(...survivors),
    max: Math.max(...survivors),
    pool: survivors,
    targetK: nextK,
    prevSettings: state.settings,
  });
  saveState(nextState);
  return { state: nextState, survivorsCount: survivors.length, nextK };
}

export function resetSession(state) {
  const excluded = Array.isArray(state.excludedList) ? [...state.excludedList] : [];
  const nextState = createInitialState({
    poolMode: state.poolMode,
    min: state.min,
    max: state.max,
    pool: state.poolMode === "list" || excluded.length > 0 ? [...state.pool] : null,
    excludedList: excluded,
    targetK: state.targetK,
    prevSettings: state.settings,
  });
  saveState(nextState);
  return nextState;
}

export function buildAuditPayload(state) {
  return {
    game: "OutNumber: Bubble Pop",
    exportedAt: new Date().toISOString(),
    seed: state.seed,
    colorSeed: state.colorSeed,
    poolSize: state.pool.length,
    excludedNonParticipants: state.excludedList || [],
    targetK: state.targetK,
    actualWinnersCount: state.aliveList.length,
    underTargetBy: Math.max(0, state.targetK - state.aliveList.length),
    originalPool: state.pool,
    fisherYatesRemovalOrder: state.deck,
    survivingWinners: state.aliveList,
    rounds: state.history,
    algorithm: "Fisher-Yates with sfc32 PRNG seeded via crypto.getRandomValues / custom hex seed",
  };
}

export function getBatchRange(state, aliveCount = state.aliveList.length, targetK = state.targetK) {
  const safeCut = Math.max(0, aliveCount - targetK);
  if (safeCut <= 0) return null;
  if (safeCut === 1) return { minX: 1, maxX: 1 };
  if (state.settings.batchMode === "full") return { minX: 1, maxX: safeCut };
  const minX = Math.max(1, Math.floor((safeCut * state.settings.batchMinPct) / 100));
  const maxX = Math.max(minX, Math.min(safeCut, Math.floor((safeCut * state.settings.batchMaxPct) / 100)));
  return { minX, maxX };
}

export function getPaletteFor(state, code) {
  if (!state.settings.rainbow) return CLASSIC_PALETTE;
  const idx = state.colorMap[code] ?? 0;
  return BRIGHT_PALETTES[idx % BRIGHT_PALETTES.length];
}

export function formatCode(pool, code) {
  const maxVal = Math.max(...pool);
  const pad = maxVal >= 1000 ? 4 : maxVal >= 100 ? 3 : 2;
  return String(code).padStart(pad, "0");
}
