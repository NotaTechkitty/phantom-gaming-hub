import {
  applyCutCommit,
  buildAuditPayload,
  createInitialState,
  formatCode,
  getBatchRange,
  getPaletteFor,
  loadState,
  resetSession,
  saveState,
} from "./stateStore.js";
import { assignBrightColors, cryptoRandomInt, generateHexSeed } from "./rngEngine.js";
import { attachPositiveIntInput, attachPositiveIntListInput, parseExcludeList, parsePositiveInt, validateCustomX, validateSetupPayload } from "./validators.js";
import { createAudioEngine } from "./audioEngine.js";
import { createSpriteProcessor } from "./spriteProcessor.js";
import { createSplashFxEngine } from "./splashFxEngine.js";
import { createUIRenderer } from "./uiRenderer.js";

// ==================== DOM REFERENCES ====================
const el = {
  badgePool: document.getElementById("badgePool"),
  badgeTarget: document.getElementById("badgeTarget"),
  badgeActual: document.getElementById("badgeActual"),
  btnSetup: document.getElementById("btnSetup"),
  btnHelper: document.getElementById("btnHelper"),
  helperModal: document.getElementById("helperModal"),
  btnAuto: document.getElementById("btnAuto"),
  btnReset: document.getElementById("btnReset"),
  btnSound: document.getElementById("btnSound"),
  pillAlive: document.getElementById("pillAlive"),
  pillSafe: document.getElementById("pillSafe"),
  pillMax: document.getElementById("pillMax"),
  pillRound: document.getElementById("pillRound"),
  panelBubbles: document.getElementById("panelBubbles"),
  sidebar: document.getElementById("sidebar"),
  btnShuffleColors: document.getElementById("btnShuffleColors"),
  btnViewWinners: document.getElementById("btnViewWinners"),
  toggleFocus: document.getElementById("toggleFocus"),
  gridStageWrap: document.getElementById("gridStageWrap"),
  bubblesGrid: document.getElementById("bubblesGrid"),
  fxCanvas: document.getElementById("fxCanvas"),
  roundDetailModal: document.getElementById("roundDetailModal"),
  roundDetailTitle: document.getElementById("roundDetailTitle"),
  roundDetailSub: document.getElementById("roundDetailSub"),
  roundDetailBody: document.getElementById("roundDetailBody"),
  btnBatch: document.getElementById("btnBatch"),
  subBatch: document.getElementById("subBatch"),
  btnSingle: document.getElementById("btnSingle"),
  subSingle: document.getElementById("subSingle"),
  btnOpenCustomModal: document.getElementById("btnOpenCustomModal"),
  subCustomBtn: document.getElementById("subCustomBtn"),
  histCount: document.getElementById("histCount"),
  historyList: document.getElementById("historyList"),
  poppedCount: document.getElementById("poppedCount"),
  btnToggleShowAll: document.getElementById("btnToggleShowAll"),
  searchInput: document.getElementById("searchInput"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  searchStatus: document.getElementById("searchStatus"),
  poppedTags: document.getElementById("poppedTags"),
  seedDisplay: document.getElementById("seedDisplay"),
  btnCopySeed: document.getElementById("btnCopySeed"),
  btnExportLog: document.getElementById("btnExportLog"),
  toast: document.getElementById("toast"),
  // Setup modal
  setupModal: document.getElementById("setupModal"),
  setupError: document.getElementById("setupError"),
  setupPoolSection: document.getElementById("setupPoolSection"),
  lockNotice: document.getElementById("lockNotice"),
  rangeFields: document.getElementById("rangeFields"),
  listFields: document.getElementById("listFields"),
  inpMin: document.getElementById("inpMin"),
  inpMax: document.getElementById("inpMax"),
  inpList: document.getElementById("inpList"),
  inpTargetK: document.getElementById("inpTargetK"),
  inpSeed: document.getElementById("inpSeed"),
  inpExclude: document.getElementById("inpExclude"),
  btnClearExclude: document.getElementById("btnClearExclude"),
  excludeSummary: document.getElementById("excludeSummary"),
  excludePickerGrid: document.getElementById("excludePickerGrid"),
  batchPctFields: document.getElementById("batchPctFields"),
  inpMinPct: document.getElementById("inpMinPct"),
  inpMaxPct: document.getElementById("inpMaxPct"),
  ambientBubbles: document.getElementById("ambientBubbles"),
  btnSpriteBadge: document.getElementById("btnSpriteBadge"),
  spriteFileInput: document.getElementById("spriteFileInput"),
  btnImportSprite: document.getElementById("btnImportSprite"),
  btnClearSprite: document.getElementById("btnClearSprite"),
  spriteMetaLine: document.getElementById("spriteMetaLine"),
  spriteStripPreview: document.getElementById("spriteStripPreview"),
  btnTestPopAudio: document.getElementById("btnTestPopAudio"),
  btnTestBloopAudio: document.getElementById("btnTestBloopAudio"),
  btnTestModalBurst: document.getElementById("btnTestModalBurst"),
  btnApplySetup: document.getElementById("btnApplySetup"),
  // Mobile custom
  mobileCustomModal: document.getElementById("mobileCustomModal"),
  mobCustomStats: document.getElementById("mobCustomStats"),
  mobCustomInput: document.getElementById("mobCustomInput"),
  btnMobQuickToK: document.getElementById("btnMobQuickToK"),
  mobPreviewLine: document.getElementById("mobPreviewLine"),
  btnMobConfirmCut: document.getElementById("btnMobConfirmCut"),
  // Winners modal
  winnersModal: document.getElementById("winnersModal"),
  winnersModalTitle: document.getElementById("winnersModalTitle"),
  winnersModalSub: document.getElementById("winnersModalSub"),
  winnersListContainer: document.getElementById("winnersListContainer"),
  btnModalExport: document.getElementById("btnModalExport"),
};

// ==================== CONTROLLER STATE & ENGINES ====================
let state = createInitialState({
  poolMode: "range",
  min: 1,
  max: 100,
  pool: Array.from({ length: 100 }, (_, i) => i + 1),
  targetK: 10,
});

let activeTab = "bubbles";
let isAnimating = false;
let autoTimer = null;
let showAllPopped = false;
let lastSearchCode = null;
let toastTimer = null;

const audioEngine = createAudioEngine(() => ({
  soundOn: state.settings.soundOn,
  ambientBubble: state.settings.ambientBubble,
  isAnimating,
}));

const spriteProcessor = createSpriteProcessor();

const fxEngine = createSplashFxEngine({
  canvasEl: el.fxCanvas,
  stageWrapEl: el.gridStageWrap,
  gridEl: el.bubblesGrid,
  spriteProcessor,
  getSettings: () => state.settings,
});

const ui = createUIRenderer({
  el,
  spriteProcessor,
  fxEngine,
  getState: () => state,
  getUiFlags: () => ({
    isAnimating,
    autoActive: Boolean(autoTimer),
    showAllPopped,
    lastSearchCode,
  }),
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function showToast(msg, ms = 2400) {
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), ms);
}

function copyTextToClipboard(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (ok) {
      showToast(`Copied seed: ${text}`);
      return;
    }
  } catch {
    // fallback below
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(`Copied seed: ${text}`),
      () => showToast(`Seed: ${text}`)
    );
  } else {
    showToast(`Seed: ${text}`);
  }
}

function createAmbientBubbles() {
  const container = el.ambientBubbles;
  if (!container) return;
  container.innerHTML = "";
  for (let i = 0; i < 12; i++) {
    const b = document.createElement("div");
    b.className = "ambient-bubble";
    const size = 24 + Math.random() * 58;
    b.style.width = `${size.toFixed(0)}px`;
    b.style.height = `${size.toFixed(0)}px`;
    b.style.left = `${(3 + Math.random() * 93).toFixed(1)}%`;
    b.style.setProperty("--dur", `${(14 + Math.random() * 14).toFixed(1)}s`);
    b.style.setProperty("--delay", `${(-Math.random() * 22).toFixed(1)}s`);
    b.style.setProperty("--drift-x", `${((Math.random() - 0.5) * 64).toFixed(0)}px`);
    container.appendChild(b);
  }
}

function handleShowAllPopped() {
  showAllPopped = true;
  ui.renderPoppedList(handleShowAllPopped);
}

function renderAll(opts = {}) {
  ui.renderAll({ ...opts, onShowAllClick: handleShowAllPopped });
}

// ==================== SPRITE LOADING ====================
function loadSpriteFromFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      try {
        const result = spriteProcessor.processSpriteSheetImage(img, file.name, 6);
        state.settings.fxMode = "hybrid";
        saveState(state);
        ui.updateSpriteUI();
        showToast(`Loaded ${result.frames.length} sprite frames from ${file.name}!`);
      } catch (err) {
        showToast(`Sprite load error: ${err.message}`);
      }
    };
    img.onerror = () => showToast("Could not decode image file.");
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

function tryAutoLoadDefaultSprite() {
  if (location.protocol !== "http:" && location.protocol !== "https:") {
    ui.updateSpriteUI();
    return;
  }
  const img = new Image();
  img.onload = () => {
    try {
      spriteProcessor.processSpriteSheetImage(img, "./bubble_splash.webp", 6);
      state.settings.fxMode = "hybrid";
      saveState(state);
      ui.updateSpriteUI();
    } catch {
      spriteProcessor.clearSpriteSheet();
      ui.updateSpriteUI();
    }
  };
  img.onerror = () => ui.updateSpriteUI();
  img.src = "./bubble_splash.webp";
}

// ==================== SEARCH ====================
function runSearch() {
  const raw = el.searchInput.value.trim();
  el.btnClearSearch.style.display = raw ? "block" : "none";
  lastSearchCode = null;
  el.bubblesGrid.querySelectorAll(".search-hit").forEach((n) => n.classList.remove("search-hit"));

  if (!raw) {
    el.searchStatus.className = "search-status";
    el.searchStatus.textContent = "";
    return;
  }
  const parsed = parsePositiveInt(raw, { label: "Search" });
  if (!parsed.ok) {
    el.searchStatus.className = "search-status missing";
    el.searchStatus.textContent = parsed.reason;
    return;
  }
  const code = parsed.value;
  if (!state.pool.includes(code)) {
    el.searchStatus.className = "search-status missing";
    el.searchStatus.textContent = `#${formatCode(state.pool, code)} is not in current pool.`;
    return;
  }
  lastSearchCode = code;
  const aliveSet = new Set(state.aliveList);
  if (aliveSet.has(code)) {
    el.searchStatus.className = "search-status alive";
    el.searchStatus.textContent = `#${formatCode(state.pool, code)} is still ALIVE!`;
  } else {
    const hitRound = state.history.find((r) => r.newlyRemoved.includes(code));
    el.searchStatus.className = "search-status popped";
    el.searchStatus.textContent = hitRound
      ? `#${formatCode(state.pool, code)} popped in Round ${hitRound.round} (${hitRound.action}).`
      : `#${formatCode(state.pool, code)} is popped.`;
  }
  const node = el.bubblesGrid.querySelector(`[data-code="${code}"]`);
  if (node) {
    node.classList.add("search-hit");
    node.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

// ==================== ANIMATED EXECUTION ====================
async function animatePopSequence(codes, isOver = false) {
  if (!codes || codes.length === 0) return;
  const visualCodes = fxEngine.orderCodesBySplashWave(codes);
  const poppedSet = new Set(codes);
  const total = state.pool.length;
  const baseProgress = state.cursor / total;
  const waveSize = visualCodes.length;
  const stepDelay = waveSize > 60 ? 55 : waveSize > 35 ? 85 : waveSize > 15 ? 130 : 210;
  const showPerBubbleLabel = waveSize < 6;

  const posMap = new Map();
  const positions = [];
  for (const c of visualCodes) {
    const pos = fxEngine.getBubbleCenterRelative(c);
    if (pos) {
      posMap.set(c, pos);
      positions.push(pos);
    }
  }
  let cx = 0, cy = 0;
  if (positions.length > 0) {
    cx = positions.reduce((s, p) => s + p.x, 0) / positions.length;
    cy = positions.reduce((s, p) => s + p.y, 0) / positions.length;
  }

  if (isOver) {
    await wait(55);
    fxEngine.triggerStageWave(true);
    if (positions.length > 0) {
      fxEngine.spawnTidalRing(cx, cy, Math.max(150, Math.min(340, waveSize * 28)), true);
    }
  } else if (waveSize >= 6) {
    fxEngine.triggerStageWave(false);
    if (positions.length > 0) {
      fxEngine.spawnTidalRing(cx, cy, Math.max(120, Math.min(280, waveSize * 14)), false);
    }
  }

  const popAudioDelay = state.settings.fxMode === "hybrid" && spriteProcessor.getStatus().ready ? 0.08 : 0;
  let lastPopAudioMs = 0;

  for (let i = 0; i < visualCodes.length; i++) {
    const code = visualCodes[i];
    const node = el.bubblesGrid.querySelector(`[data-code="${code}"]`);
    const pos = posMap.get(code) || null;
    const pal = getPaletteFor(state, code);

    if (node) {
      node.classList.add("popping-burst");
      if (isOver) node.classList.add("over");
    }
    fxEngine.spawnSplashAt(pos, pal, { isOver, waveSize, showLabel: showPerBubbleLabel });
    if (i < 10 || i % 3 === 0) fxEngine.bounceNeighbors(pos, poppedSet);
    const nowMs = performance.now();
    if (i === 0 || nowMs - lastPopAudioMs >= 42) {
      audioEngine.playPopSound(baseProgress + (i / total) * 0.4, isOver, popAudioDelay);
      lastPopAudioMs = nowMs;
    }
    if (stepDelay > 0 && i < visualCodes.length - 1) await wait(stepDelay);
  }

  if (positions.length > 0 && waveSize >= 6) {
    fxEngine.spawnComboBadge(cx, cy, isOver ? `FOAM TWIST! -${waveSize}` : `SPLASH ×${waveSize}!`, isOver);
  }

  if (waveSize >= 3) {
    audioEngine.playBubblingCluster(Math.min(7, Math.max(3, Math.floor(waveSize / 4))), 0.055, 260);
  }
  await wait(620);
}

async function executeCut(action, rawCustomX = null) {
  if (isAnimating) return;
  const aliveCount = state.aliveList.length;
  if (aliveCount <= 1) {
    showToast("Only 1 survivor left. Game ended.");
    return;
  }
  const safeCut = Math.max(0, aliveCount - state.targetK);
  let x = 0;
  let cutsIntoK = false;
  let stage1Count = 0;

  if (action === "batch") {
    if (safeCut <= 0) {
      showToast(`Target K=${state.targetK} reached. Use Custom Cut.`);
      return;
    }
    const range = getBatchRange(state, aliveCount, state.targetK);
    x = cryptoRandomInt(range.minX, range.maxX);
    stage1Count = x;
  } else if (action === "single") {
    if (safeCut <= 0 && !state.settings.allowSingleOver) {
      showToast(`Target K=${state.targetK} reached. Use Custom Cut.`);
      return;
    }
    x = 1;
    cutsIntoK = aliveCount - 1 < state.targetK;
    stage1Count = cutsIntoK ? 0 : 1;
  } else if (action === "custom") {
    const check = validateCustomX(rawCustomX, aliveCount, state.targetK);
    if (!check.ok) {
      showToast(check.reason);
      return;
    }
    x = check.x;
    cutsIntoK = check.cutsIntoK;
    stage1Count = check.stage1Count;
  } else {
    return;
  }

  isAnimating = true;
  ui.renderControls();
  audioEngine.ensureAudio();

  const newlyRemoved = state.deck.slice(state.cursor, state.cursor + x);
  const stage1Removed = newlyRemoved.slice(0, stage1Count);
  const stage2Removed = newlyRemoved.slice(stage1Count);

  if (activeTab !== "bubbles") switchTab("bubbles");

  if (!state.settings.lowFx && aliveCount > 2) {
    const flashes = Math.min(4, Math.max(2, Math.floor(aliveCount / 25)));
    for (let f = 0; f < flashes; f++) {
      const pick = state.aliveList[cryptoRandomInt(0, state.aliveList.length - 1)];
      const node = el.bubblesGrid.querySelector(`[data-code="${pick}"]`);
      if (node) {
        node.classList.add("scanning");
        audioEngine.playBubbleBloop({ pitchShift: 0.9 + f * 0.14, volume: 0.055, duration: 0.065 });
        await wait(85);
        node.classList.remove("scanning");
      }
    }
  }

  // Cut naturally in one smooth sequence without pausing or warning banners
  await animatePopSequence(newlyRemoved, false);

  applyCutCommit(state, {
    action,
    x,
    cutsIntoK,
    stage1Removed,
    stage2Removed,
    newlyRemoved,
  });

  el.mobCustomInput.value = "";
  isAnimating = false;
  renderAll();
  if (el.searchInput.value.trim()) runSearch();

  if (state.aliveList.length <= state.targetK) {
    stopAuto();
    audioEngine.playVictoryFanfare();
    audioEngine.playApplause();
  }
}

// ==================== AUTO MODE ====================
function stopAuto() {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  ui.renderHeaderAndStats();
}

function toggleAuto() {
  if (autoTimer) {
    stopAuto();
    return;
  }
  if (state.aliveList.length <= state.targetK) {
    showToast("Target K already reached.");
    return;
  }
  executeCut("batch");
  autoTimer = setInterval(() => {
    if (isAnimating) return;
    if (state.aliveList.length <= state.targetK) {
      stopAuto();
      return;
    }
    executeCut("batch");
  }, 2500);
  ui.renderHeaderAndStats();
}

// ==================== MOBILE VIEW SWITCHING ====================
function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });

  const isMob = window.innerWidth <= 720;
  el.sidebar.classList.remove("mobile-show-hist", "mobile-show-out");

  if (tab === "bubbles" || !isMob) {
    el.panelBubbles.classList.remove("hidden-panel");
    ui.renderGrid();
  } else if (tab === "hist") {
    el.panelBubbles.classList.add("hidden-panel");
    el.sidebar.classList.add("mobile-show-hist");
  } else if (tab === "out") {
    el.panelBubbles.classList.add("hidden-panel");
    el.sidebar.classList.add("mobile-show-out");
  }
}

// ==================== SETUP MODAL & EXCLUDE PICKER ====================
function getDraftBasePool() {
  const poolMode = document.querySelector('input[name="poolMode"]:checked')?.value || "range";
  if (poolMode === "range") {
    const minRes = parsePositiveInt(el.inpMin.value);
    const maxRes = parsePositiveInt(el.inpMax.value);
    if (!minRes.ok || !maxRes.ok || minRes.value >= maxRes.value || maxRes.value - minRes.value + 1 > 500) {
      return [];
    }
    return Array.from({ length: maxRes.value - minRes.value + 1 }, (_, i) => minRes.value + i);
  }
  const tokens = el.inpList.value.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
  const seen = new Set();
  for (const tok of tokens) {
    const p = parsePositiveInt(tok);
    if (p.ok) seen.add(p.value);
    if (seen.size > 500) break;
  }
  return [...seen];
}

function getExcludedDraftSet() {
  const res = parseExcludeList(el.inpExclude.value);
  return res.ok ? res.set : new Set();
}

function syncExcludeChipsAndSummary(gameStarted = state.history.length > 0) {
  const basePool = getDraftBasePool();
  const excludedSet = getExcludedDraftSet();
  const baseSet = new Set(basePool);
  let activeExcluded = 0;
  for (const n of excludedSet) {
    if (baseSet.has(n)) activeExcluded++;
  }
  const activeCount = Math.max(0, basePool.length - activeExcluded);
  el.excludeSummary.textContent = `${activeExcluded} excluded • ${activeCount} active`;
  el.excludeSummary.classList.toggle("has-excluded", activeExcluded > 0);

  const chips = el.excludePickerGrid.children;
  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i];
    const code = Number(chip.dataset.excludeCode);
    chip.classList.toggle("is-excluded", excludedSet.has(code));
    chip.disabled = gameStarted;
  }
}

function renderExcludePicker(gameStarted = state.history.length > 0) {
  const basePool = getDraftBasePool();
  const excludedSet = getExcludedDraftSet();
  el.excludePickerGrid.innerHTML = "";
  if (basePool.length === 0) {
    el.excludePickerGrid.innerHTML = `<span style="font-size:0.76rem;font-weight:700;color:var(--ink-muted);">Enter a valid Range or List above to pick numbers.</span>`;
    syncExcludeChipsAndSummary(gameStarted);
    return;
  }
  const frag = document.createDocumentFragment();
  for (const code of basePool) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "exclude-chip" + (excludedSet.has(code) ? " is-excluded" : "");
    btn.dataset.excludeCode = String(code);
    btn.textContent = String(code);
    btn.disabled = gameStarted;
    frag.appendChild(btn);
  }
  el.excludePickerGrid.appendChild(frag);
  syncExcludeChipsAndSummary(gameStarted);
}

function openSetupModal() {
  const gameStarted = state.history.length > 0;
  el.setupError.classList.remove("show");
  el.setupPoolSection.classList.toggle("locked", gameStarted);
  el.lockNotice.textContent = gameStarted ? "• Locked after Round 1 (Reset to change)" : "";

  document.querySelector(`input[name="poolMode"][value="${state.poolMode}"]`).checked = true;
  el.rangeFields.classList.toggle("hidden-panel", state.poolMode !== "range");
  el.listFields.classList.toggle("hidden-panel", state.poolMode !== "list");

  const fullListForEdit = state.poolMode === "list"
    ? [...state.pool, ...(state.excludedList || [])].sort((a, b) => a - b)
    : [];

  el.inpMin.value = String(state.min);
  el.inpMax.value = String(state.max);
  el.inpList.value = state.poolMode === "list" ? fullListForEdit.join(", ") : "";
  el.inpTargetK.value = String(state.targetK);
  el.inpSeed.value = "";
  el.inpExclude.value = Array.isArray(state.excludedList) && state.excludedList.length > 0
    ? state.excludedList.join(", ")
    : "";

  [el.inpMin, el.inpMax, el.inpList, el.inpTargetK, el.inpSeed, el.inpExclude].forEach((i) => (i.disabled = gameStarted));
  el.btnClearExclude.disabled = gameStarted;
  document.querySelectorAll('input[name="poolMode"]').forEach((r) => (r.disabled = gameStarted));
  document.querySelectorAll("[data-preset]").forEach((b) => (b.disabled = gameStarted));

  renderExcludePicker(gameStarted);

  document.querySelector(`input[name="batchMode"][value="${state.settings.batchMode}"]`).checked = true;
  el.batchPctFields.classList.toggle("hidden-panel", state.settings.batchMode !== "smooth");
  el.inpMinPct.value = String(state.settings.batchMinPct);
  el.inpMaxPct.value = String(state.settings.batchMaxPct);
  ui.updateSpriteUI();

  el.setupModal.classList.add("open");
}

function showSetupError(msg) {
  el.setupError.textContent = msg;
  el.setupError.classList.add("show");
}

function applySetup() {
  el.setupError.classList.remove("show");
  const gameStarted = state.history.length > 0;
  const poolMode = document.querySelector('input[name="poolMode"]:checked').value;
  const batchMode = document.querySelector('input[name="batchMode"]:checked').value;

  const validated = validateSetupPayload({
    gameStarted,
    poolMode,
    minRaw: el.inpMin.value,
    maxRaw: el.inpMax.value,
    listRaw: el.inpList.value,
    excludeRaw: el.inpExclude.value,
    targetKRaw: el.inpTargetK.value,
    customSeedRaw: el.inpSeed.value,
    batchMode,
    minPctRaw: el.inpMinPct.value,
    maxPctRaw: el.inpMaxPct.value,
    prevBatchMinPct: state.settings.batchMinPct,
    prevBatchMaxPct: state.settings.batchMaxPct,
  });

  if (!validated.ok) return showSetupError(validated.reason);

  const newSettings = {
    ...state.settings,
    batchMode: validated.value.batchMode,
    batchMinPct: validated.value.minPct,
    batchMaxPct: validated.value.maxPct,
  };

  if (!gameStarted) {
    state = createInitialState({
      poolMode: validated.value.poolMode,
      min: validated.value.min,
      max: validated.value.max,
      pool: validated.value.pool,
      excludedList: validated.value.excludedList,
      targetK: validated.value.targetK,
      customSeed: validated.value.customSeed,
      prevSettings: newSettings,
    });
    const exNote = validated.value.excludedList.length > 0
      ? `, ${validated.value.excludedList.length} excluded`
      : "";
    showToast(`New game ready! (${validated.value.pool.length} bubbles${exNote}, Target K=${validated.value.targetK})`);
  } else {
    state.settings = newSettings;
    showToast("Display & rule preferences updated.");
  }

  el.setupModal.classList.remove("open");
  saveState(state);
  renderAll({ forceRebuildGrid: !gameStarted });
}

// ==================== EXPORT & SESSION ACTIONS ====================
function exportLogJson() {
  const payload = buildAuditPayload(state);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `outnumber-bubble-pop-seed-${state.seed}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Exported JSON audit log & seed!");
}

function resetGame() {
  stopAuto();
  if (isAnimating) return;
  fxEngine.stopFxLoop();
  audioEngine.stopAmbientBubbling();
  state = resetSession(state);
  lastSearchCode = null;
  showAllPopped = false;
  el.searchInput.value = "";
  el.btnClearSearch.style.display = "none";
  el.searchStatus.className = "search-status";
  el.mobCustomInput.value = "";
  renderAll({ forceRebuildGrid: true });
  audioEngine.playBubblingCluster(5, 0.06, 300);
  audioEngine.scheduleAmbientBubbling();
  showToast(`Session reset! New Seed: ${state.seed}`);
}

function cleanupResources() {
  stopAuto();
  audioEngine.stopAmbientBubbling();
  fxEngine.stopFxLoop();
}

// ==================== EVENT BINDINGS ====================
function bindEvents() {
  [
    el.mobCustomInput, el.searchInput,
    el.inpMin, el.inpMax, el.inpTargetK, el.inpMinPct, el.inpMaxPct,
  ].forEach((input) => {
    attachPositiveIntInput(input, (msg) => showToast(msg, 1800));
  });
  attachPositiveIntListInput(el.inpExclude, (msg) => showToast(msg, 1800));

  // Optimization #3: Single delegated click listener on #bubblesGrid
  el.bubblesGrid.addEventListener("click", (e) => {
    const bubbleEl = e.target.closest(".bubble.alive");
    if (!bubbleEl || !el.bubblesGrid.contains(bubbleEl)) return;
    const code = Number(bubbleEl.dataset.code);
    if (!Number.isFinite(code)) return;
    const p = getPaletteFor(state, code);
    bubbleEl.classList.remove("wobble");
    void bubbleEl.offsetWidth;
    bubbleEl.classList.add("wobble");
    audioEngine.playBubbleBloop({ pitchShift: 0.95 + Math.random() * 0.35, volume: 0.085, duration: 0.075 });
    fxEngine.spawnMiniBubblesAt(fxEngine.getBubbleCenterRelative(code), p, 3);
  });

  // Delegated click listener on #historyList
  el.historyList.addEventListener("click", (e) => {
    const row = e.target.closest(".history-row");
    if (!row || !el.historyList.contains(row)) return;
    const roundNum = Number(row.dataset.round);
    const rec = state.history.find((r) => r.round === roundNum);
    if (rec) ui.openRoundDetailModal(rec);
  });

  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  el.btnSetup.addEventListener("click", openSetupModal);
  el.btnHelper.addEventListener("click", () => el.helperModal.classList.add("open"));
  el.btnAuto.addEventListener("click", toggleAuto);
  el.btnReset.addEventListener("click", resetGame);
  el.btnSound.addEventListener("click", () => {
    state.settings.soundOn = !state.settings.soundOn;
    saveState(state);
    ui.renderHeaderAndStats();
    if (state.settings.soundOn) {
      audioEngine.ensureAudio();
      audioEngine.playBubblingCluster(3, 0.07, 180);
    }
    showToast(state.settings.soundOn ? "Sound ON (Pop & Bubbling)" : "Sound OFF");
  });

  el.btnTestPopAudio.addEventListener("click", () => {
    audioEngine.ensureAudio();
    audioEngine.playPopSound(0.25, false);
    setTimeout(() => audioEngine.playPopSound(0.7, false), 150);
    setTimeout(() => audioEngine.playPopSound(0.5, true), 340);
  });

  const runTestBubblingDemo = () => {
    if (activeTab !== "bubbles") switchTab("bubbles");
    audioEngine.ensureAudio();
    audioEngine.playBubblingCluster(8, 0.085, 650);
    const aliveNodes = Array.from(el.bubblesGrid.querySelectorAll(".bubble.alive"));
    if (aliveNodes.length === 0) return;
    const count = Math.min(6, aliveNodes.length);
    for (let i = 0; i < count; i++) {
      const pickNode = aliveNodes[cryptoRandomInt(0, aliveNodes.length - 1)];
      const code = Number(pickNode.dataset.code);
      setTimeout(() => {
        const pos = fxEngine.getBubbleCenterRelative(code);
        const pal = getPaletteFor(state, code);
        pickNode.classList.remove("wobble");
        void pickNode.offsetWidth;
        pickNode.classList.add("wobble");
        fxEngine.spawnMiniBubblesAt(pos, pal, 5);
      }, i * 110);
    }
    showToast("🫧 Test Bubbling Demo (Audio + Rising Bubbles)", 1800);
  };

  el.btnTestBloopAudio.addEventListener("click", () => {
    el.setupModal.classList.remove("open");
    setTimeout(runTestBubblingDemo, 80);
  });

  const runTestBurst = () => {
    if (activeTab !== "bubbles") switchTab("bubbles");
    audioEngine.ensureAudio();
    const aliveNodes = Array.from(el.bubblesGrid.querySelectorAll(".bubble.alive"));
    if (aliveNodes.length === 0) return;
    const pickNode = aliveNodes[cryptoRandomInt(0, aliveNodes.length - 1)];
    const code = Number(pickNode.dataset.code);
    const pos = fxEngine.getBubbleCenterRelative(code);
    const pal = getPaletteFor(state, code);
    pickNode.classList.remove("wobble");
    void pickNode.offsetWidth;
    pickNode.classList.add("wobble");
    fxEngine.spawnSplashAt(pos, pal, { isOver: false, waveSize: 1, showLabel: true });
    fxEngine.bounceNeighbors(pos, new Set([code]));
    const isHybridReady = state.settings.fxMode === "hybrid" && spriteProcessor.getStatus().ready;
    audioEngine.playPopSound(0.45, false, isHybridReady ? 0.08 : 0);
    const modeName = state.settings.fxMode === "hybrid" && spriteProcessor.getStatus().ready
      ? "Hybrid Sprite Sheet"
      : "Procedural Canvas 2D";
    showToast(`Test burst (#${formatCode(state.pool, code)}) — ${modeName}`, 1600);
  };

  el.btnTestModalBurst.addEventListener("click", () => {
    el.setupModal.classList.remove("open");
    saveState(state);
    ui.updateSpriteUI();
    setTimeout(runTestBurst, 80);
  });

  el.btnImportSprite.addEventListener("click", () => el.spriteFileInput.click());
  el.spriteFileInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) loadSpriteFromFile(file);
    e.target.value = "";
  });
  el.btnClearSprite.addEventListener("click", () => {
    spriteProcessor.clearSpriteSheet();
    tryAutoLoadDefaultSprite();
    showToast("Reverted to default bubble_splash.webp sprite!");
  });

  el.btnShuffleColors.addEventListener("click", () => {
    state.colorSeed = generateHexSeed();
    state.colorMap = assignBrightColors(state.pool, state.colorSeed);
    saveState(state);
    ui.renderGrid();
    ui.renderPoppedList(handleShowAllPopped);
    audioEngine.playBubblingCluster(5, 0.065, 280);
    showToast("Randomized bright bubble colors!");
  });

  el.toggleFocus.addEventListener("change", () => {
    state.settings.focusSurvivors = el.toggleFocus.checked;
    saveState(state);
    ui.renderGrid({ forceRebuild: true });
  });

  el.btnBatch.addEventListener("click", () => executeCut("batch"));
  el.btnSingle.addEventListener("click", () => executeCut("single"));

  el.btnOpenCustomModal.addEventListener("click", () => {
    ui.updateCustomPreview(el.mobCustomInput.value);
    el.mobileCustomModal.classList.add("open");
    setTimeout(() => el.mobCustomInput.focus(), 120);
  });
  el.mobCustomInput.addEventListener("input", () => {
    ui.updateCustomPreview(el.mobCustomInput.value);
  });
  el.mobCustomInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !el.btnMobConfirmCut.disabled) {
      const val = el.mobCustomInput.value;
      el.mobileCustomModal.classList.remove("open");
      executeCut("custom", val);
    }
  });
  document.querySelectorAll("[data-mob-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.mobCustomInput.value = btn.dataset.mobQuick;
      ui.updateCustomPreview(el.mobCustomInput.value);
    });
  });
  el.btnMobQuickToK.addEventListener("click", () => {
    const safeCut = Math.max(0, state.aliveList.length - state.targetK);
    if (safeCut > 0) {
      el.mobCustomInput.value = String(safeCut);
      ui.updateCustomPreview(el.mobCustomInput.value);
    }
  });
  el.btnMobConfirmCut.addEventListener("click", () => {
    const val = el.mobCustomInput.value;
    el.mobileCustomModal.classList.remove("open");
    executeCut("custom", val);
  });

  document.querySelectorAll('input[name="poolMode"]').forEach((r) => {
    r.addEventListener("change", () => {
      el.rangeFields.classList.toggle("hidden-panel", r.value !== "range" || !r.checked);
      el.listFields.classList.toggle("hidden-panel", r.value !== "list" || !r.checked);
      renderExcludePicker();
    });
  });
  [el.inpMin, el.inpMax, el.inpList].forEach((inp) => {
    inp.addEventListener("input", () => renderExcludePicker());
  });
  el.inpExclude.addEventListener("input", () => syncExcludeChipsAndSummary());
  el.btnClearExclude.addEventListener("click", () => {
    if (state.history.length > 0) return;
    el.inpExclude.value = "";
    syncExcludeChipsAndSummary();
  });
  el.excludePickerGrid.addEventListener("click", (e) => {
    const chip = e.target.closest(".exclude-chip");
    if (!chip || state.history.length > 0) return;
    const code = Number(chip.dataset.excludeCode);
    if (!Number.isFinite(code)) return;
    const currentSet = getExcludedDraftSet();
    if (currentSet.has(code)) currentSet.delete(code);
    else currentSet.add(code);
    el.inpExclude.value = [...currentSet].sort((a, b) => a - b).join(", ");
    syncExcludeChipsAndSummary();
  });
  document.querySelectorAll('input[name="batchMode"]').forEach((r) => {
    r.addEventListener("change", () => {
      el.batchPctFields.classList.toggle("hidden-panel", r.value !== "smooth" || !r.checked);
    });
  });
  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [mn, mx, k] = btn.dataset.preset.split(",");
      document.querySelector('input[name="poolMode"][value="range"]').checked = true;
      el.rangeFields.classList.remove("hidden-panel");
      el.listFields.classList.add("hidden-panel");
      el.inpMin.value = mn;
      el.inpMax.value = mx;
      el.inpTargetK.value = k;
      renderExcludePicker();
    });
  });
  el.btnApplySetup.addEventListener("click", applySetup);

  el.searchInput.addEventListener("input", runSearch);
  el.btnClearSearch.addEventListener("click", () => {
    el.searchInput.value = "";
    runSearch();
  });
  el.btnToggleShowAll.addEventListener("click", () => {
    showAllPopped = !showAllPopped;
    ui.renderPoppedList(handleShowAllPopped);
  });

  el.btnCopySeed.addEventListener("click", () => copyTextToClipboard(state.seed));
  el.btnExportLog.addEventListener("click", exportLogJson);
  el.btnModalExport.addEventListener("click", exportLogJson);
  el.btnViewWinners.addEventListener("click", ui.openWinnersModal);

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.close)?.classList.remove("open");
    });
  });
  document.querySelectorAll(".modal-backdrop").forEach((bd) => {
    bd.addEventListener("click", (e) => {
      if (e.target === bd) bd.classList.remove("open");
    });
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (window.innerWidth > 720 && (activeTab === "hist" || activeTab === "out")) {
        switchTab("bubbles");
      }
      ui.renderGrid();
      fxEngine.resizeFxCanvas();
    }, 120);
  });

  window.addEventListener("pagehide", cleanupResources);
  window.addEventListener("beforeunload", cleanupResources);
}

// ==================== INIT ====================
function init() {
  const restored = loadState();
  if (restored) state = restored;
  createAmbientBubbles();
  bindEvents();
  renderAll({ forceRebuildGrid: true });
  tryAutoLoadDefaultSprite();
  audioEngine.scheduleAmbientBubbling();
  window.addEventListener(
    "pointerdown",
    () => {
      if (state.settings.soundOn) audioEngine.ensureAudio();
    },
    { once: true }
  );
  if (restored && state.history.length > 0) {
    showToast(`Restored session • Round ${state.history.length} (${state.aliveList.length} alive)`);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
