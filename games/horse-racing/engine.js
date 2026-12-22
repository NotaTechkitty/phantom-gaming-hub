/**
 * 2D Horse Racing Derby — BIO-TURF ARENA Engine
 * - Fair Duck-Racing speed waves + gentle pack cohesion (0–60%) + free sprint (65%+).
 * - Controlled Boost Surge (1.45x, 1.5–2.5s) & Meteor Strike (max 3 concurrent:
 *   0.6s warning -> 0.5s impact slowdown -> 1.5–2.0s stunned -> recover).
 * - Sub-frame finish-line interpolation, Photo-Finish scanline & confetti.
 * - Instant Pause / Resume, 1x / 2x speed toggle, Reset, and Low-FX Mode.
 */

(function () {
  const PACE_SCALE = 0.78;

  const MAP_TIERS = {
    small: {
      size: "small",
      label: "SMALL TRACK",
      rangeText: "2–30 horses",
      minTrack: 2400,
      maxTrack: 3000,
      trackPerSec: 32,
      laneCount: 4,
      horseRadiusDesktop: 16,
      horseRadiusMobile: 13.5,
      bottomMarginDesktop: 16,
      bottomMarginMobile: 10
    },
    medium: {
      size: "medium",
      label: "MEDIUM TRACK",
      rangeText: "31–100 horses",
      minTrack: 3400,
      maxTrack: 4200,
      trackPerSec: 42,
      laneCount: 6,
      horseRadiusDesktop: 13,
      horseRadiusMobile: 11,
      bottomMarginDesktop: 12,
      bottomMarginMobile: 8
    },
    large: {
      size: "large",
      label: "LARGE TRACK",
      rangeText: "101–200 horses",
      minTrack: 4600,
      maxTrack: 5800,
      trackPerSec: 54,
      laneCount: 10,
      horseRadiusDesktop: 10.2,
      horseRadiusMobile: 8.8,
      bottomMarginDesktop: 10,
      bottomMarginMobile: 6
    }
  };

  function getMapProfileForCount(activeCount) {
    if (activeCount <= 30) return MAP_TIERS.small;
    if (activeCount <= 100) return MAP_TIERS.medium;
    return MAP_TIERS.large;
  }

  // DOM References
  const canvas = document.getElementById("race-canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const hudTopEl = document.getElementById("hud-top");
  const hudLeaderboard = document.getElementById("hud-leaderboard");
  const btnToggleLb = document.getElementById("btn-toggle-lb");

  const setupPanel = document.getElementById("setup-panel");
  const resultModal = document.getElementById("result-modal");

  const inputBotCount = document.getElementById("input-bot-count");
  const inputDuration = document.getElementById("input-duration");
  const inputPrefix = document.getElementById("input-prefix");
  const prefixPreview = document.getElementById("prefix-preview");
  const inputManualList = document.getElementById("input-manual-list");
  const manualCountHint = document.getElementById("manual-count-hint");
  const inputFileImport = document.getElementById("input-file-import");
  const importStatus = document.getElementById("import-status");
  const inputTopK = document.getElementById("input-top-k");

  const chkEnableBoost = document.getElementById("chk-enable-boost");
  const chkEnableMeteor = document.getElementById("chk-enable-meteor");
  const chkLowFx = document.getElementById("chk-low-fx");

  const inputExcludeIds = document.getElementById("input-exclude-ids");
  const btnClearExcludes = document.getElementById("btn-clear-excludes");
  const excludeChips = document.getElementById("exclude-chips");
  const setupRoundInfo = document.getElementById("setup-round-info");
  const setupMapInfo = document.getElementById("setup-map-info");
  const setupActivePreview = document.getElementById("setup-active-preview");

  const modeTabs = document.querySelectorAll(".mode-tab");
  const modePanes = document.querySelectorAll(".mode-pane");
  const presetBtns = document.querySelectorAll(".preset-btn");
  const countPresetBtns = document.querySelectorAll(".count-preset-btn");
  const durationPresetBtns = document.querySelectorAll(".duration-preset-btn");

  const btnToggleSetup = document.getElementById("btn-toggle-setup");
  const btnCloseSetup = document.getElementById("btn-close-setup");
  const btnHeaderStart = document.getElementById("btn-header-start");
  const btnHeaderReset = document.getElementById("btn-header-reset");
  const btnSpeedToggle = document.getElementById("btn-speed-toggle");
  const speedToggleText = document.getElementById("speed-toggle-text");
  const btnSetupStart = document.getElementById("btn-setup-start");
  const btnSetupReset = document.getElementById("btn-setup-reset");

  const btnResultSetup = document.getElementById("btn-result-setup");
  const btnResultRaceAgain = document.getElementById("btn-result-race-again");
  const btnResultNextRound = document.getElementById("btn-result-next-round");

  const hudRound = document.getElementById("hud-round");
  const hudMapBadge = document.getElementById("hud-map-badge");
  const hudTime = document.getElementById("hud-time");
  const hudTarget = document.getElementById("hud-target");
  const hudLeaderName = document.getElementById("hud-leader-name");
  const hudLeaderPct = document.getElementById("hud-leader-pct");
  const hudProgressFill = document.getElementById("hud-progress-fill");
  const hudActive = document.getElementById("hud-active");
  const hudStunned = document.getElementById("hud-stunned");
  const lbWinRule = document.getElementById("lb-win-rule");
  const lbList = document.getElementById("lb-list");
  const lbTicker = document.getElementById("lb-ticker");

  const bottomProgressFill = document.getElementById("bottom-progress-fill");
  const bottomProgressDot = document.getElementById("bottom-progress-dot");
  const bottomPct = document.getElementById("bottom-pct");
  const bottomSpeedPill = document.getElementById("bottom-speed-pill");

  const resultBadge = document.getElementById("result-badge");
  const resultTitle = document.getElementById("result-title");
  const resultSummary = document.getElementById("result-summary");
  const resultList = document.getElementById("result-list");
  const chkExcludeWinners = document.getElementById("chk-exclude-winners");
  const resultExcludePicks = document.getElementById("result-exclude-picks");
  const resultNextHint = document.getElementById("result-next-hint");

  const lbRows = [];
  function initLeaderboardPool() {
    lbList.innerHTML = "";
    for (let i = 0; i < 5; i++) {
      const rank = i + 1;
      const li = document.createElement("li");
      li.className = "lb-item is-hidden";
      li.innerHTML = `
        <span class="lb-rank ${rank <= 3 ? `rank-${rank}` : ""}">${rank}</span>
        <span class="lb-dot"></span>
        <span class="lb-name"></span>
        <span class="lb-status"></span>
      `;
      lbList.appendChild(li);
      lbRows.push({
        li,
        dot: li.querySelector(".lb-dot"),
        name: li.querySelector(".lb-name"),
        status: li.querySelector(".lb-status")
      });
    }
  }

  // Application State
  let idMode = "auto";
  let importedNames = [];
  let excludedList = [];
  let pendingWinnerExcludes = new Set();
  let rafId = null;
  let lastFrameTime = 0;
  let hudUpdateAccumulator = 0;
  let resizeTimer = null;
  let tickerQueue = [];

  const state = {
    phase: "idle", // "idle" | "running" | "paused" | "slowmo" | "finished"
    pausedFromPhase: "running",
    round: 1,
    speedMultiplier: 1,
    mapProfile: MAP_TIERS.medium,
    slowmoTimer: 0,
    elapsedTime: 0,
    animTime: 0,
    targetDuration: 20,
    topK: 3,
    trackLength: 3800,
    startOffsetX: 110,
    cameraX: 0,
    bots: [],
    rankedBots: [],
    finishedBots: [],
    stunnedCount: 0,
    meteorSpawnTimer: 1.6,
    activeMeteors: [],
    scorchMarks: [],
    confetti: [],
    photoFinishTimer: 0,
    config: {
      enableBoost: true,
      enableMeteor: true,
      lowFx: false
    }
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function normalizeKey(str) {
    return String(str || "").trim().toLowerCase();
  }

  function makeShortLabel(name) {
    const trimmed = String(name).trim();
    if (trimmed.length <= 6) return trimmed;
    return trimmed.slice(0, 5) + "…";
  }

  function parseManualNames() {
    return inputManualList.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .slice(0, 200);
  }

  function parseExcludeInput(rawText) {
    const seen = new Set();
    const list = [];
    String(rawText || "")
      .split(/[,;\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((item) => {
        const key = normalizeKey(item);
        if (!seen.has(key)) {
          seen.add(key);
          list.push(item);
        }
      });
    return list;
  }

  function syncExcludeUI(updateInputText) {
    if (updateInputText) {
      inputExcludeIds.value = excludedList.join(", ");
    }
    excludeChips.innerHTML = "";
    const frag = document.createDocumentFragment();
    excludedList.forEach((idText, idx) => {
      const chip = document.createElement("span");
      chip.className = "exclude-chip";
      const label = document.createElement("span");
      label.textContent = idText;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.textContent = "✕";
      removeBtn.title = `Restore ${idText}`;
      removeBtn.addEventListener("click", () => {
        excludedList.splice(idx, 1);
        syncExcludeUI(true);
        updateSetupPreview();
        if (state.phase === "idle") prepareRace();
      });
      chip.appendChild(label);
      chip.appendChild(removeBtn);
      frag.appendChild(chip);
    });
    excludeChips.appendChild(frag);
  }

  function buildFullRosterNames() {
    if (idMode === "manual") {
      const manual = parseManualNames();
      if (manual.length >= 2) return manual;
    }
    if (idMode === "import" && importedNames.length >= 2) {
      return importedNames.slice(0, 200);
    }

    const count = clamp(parseInt(inputBotCount.value, 10) || 100, 2, 200);
    const prefix = inputPrefix.value;
    const padLen = count >= 100 ? 3 : 2;
    const names = [];
    for (let i = 1; i <= count; i++) {
      names.push(`${prefix}${String(i).padStart(padLen, "0")}`);
    }
    return names;
  }

  function getFilteredRoster() {
    const fullNames = buildFullRosterNames();
    const excludeSet = new Set(excludedList.map(normalizeKey));
    const filtered = fullNames.filter((name, idx) => {
      const norm = normalizeKey(name);
      if (excludeSet.has(norm)) return false;
      const rawNum = String(idx + 1);
      if (idMode === "auto" && excludeSet.has(rawNum)) return false;
      return true;
    });
    return {
      fullCount: fullNames.length,
      activeNames: filtered,
      excludedCount: fullNames.length - filtered.length
    };
  }

  function syncPresetHighlights() {
    const countVal = parseInt(inputBotCount.value, 10);
    countPresetBtns.forEach((btn) => {
      btn.classList.toggle("is-active", parseInt(btn.dataset.count, 10) === countVal);
    });
    const durVal = parseInt(inputDuration.value, 10);
    durationPresetBtns.forEach((btn) => {
      btn.classList.toggle("is-active", parseInt(btn.dataset.duration, 10) === durVal);
    });
  }

  function updateSetupPreview() {
    const { fullCount, activeNames, excludedCount } = getFilteredRoster();
    const activeCount = activeNames.length;
    const mapProfile = getMapProfileForCount(Math.max(2, activeCount));

    setupRoundInfo.textContent = `🏁 Round ${state.round}`;
    setupMapInfo.textContent = `🗺 ${mapProfile.label} (${mapProfile.rangeText})`;

    if (activeCount < 2) {
      setupActivePreview.textContent = `⚠️ Only ${activeCount}/${fullCount} horses left (min 2)`;
      setupActivePreview.style.color = "#EF4444";
    } else {
      setupActivePreview.textContent =
        excludedCount > 0
          ? `${activeCount}/${fullCount} horses racing (${excludedCount} excluded)`
          : `${activeCount} horses racing`;
      setupActivePreview.style.color = "";
    }

    syncPresetHighlights();
    syncTopKBounds(Math.max(1, activeCount));
  }

  function createHorses(names, baseSpeed) {
    const total = names.length;
    const laneIndices = Array.from({ length: total }, (_, idx) => idx);
    for (let i = laneIndices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [laneIndices[i], laneIndices[j]] = [laneIndices[j], laneIndices[i]];
    }

    const palette = HorseRenderer.getPalette();
    const horses = names.map((name, idx) => {
      const jitter = randRange(-0.18, 0.18) / total;
      const laneRatio = clamp((laneIndices[idx] + 0.5) / total + jitter, 0.02, 0.98);
      const variantIndex = idx % palette.length;
      return {
        id: idx + 1,
        name,
        shortLabel: makeShortLabel(name),
        variantIndex,
        color: palette[variantIndex],
        laneRatio,
        x: 0,
        vx: 0,
        targetSpeed: baseSpeed * randRange(0.90, 1.10),
        nextDecisionTimer: randRange(0.5, 1.1),
        waveFreq1: randRange(0.55, 1.05),
        waveFreq2: randRange(1.25, 2.05),
        wavePhase1: randRange(0, Math.PI * 2),
        wavePhase2: randRange(0, Math.PI * 2),
        boostTimer: 0,
        boostMultiplier: 1,
        meteorImpactTimer: 0,
        stunTimer: 0,
        targetedByMeteor: false,
        eventCooldown: randRange(1.0, 2.2),
        status: "running", // "running" | "finished"
        finishTime: null,
        rank: idx + 1,
        animOffset: Math.random() * 4,
        animator: typeof MechaHorseAnimator !== "undefined"
          ? MechaHorseAnimator.create("run", Math.random() * 4)
          : null
      };
    });

    horses.sort((a, b) => a.laneRatio - b.laneRatio);
    return horses;
  }

  function compareHorsesForRank(a, b) {
    if (a.status === "finished" && b.status === "finished") {
      return a.finishTime - b.finishTime;
    }
    if (a.status === "finished") return -1;
    if (b.status === "finished") return 1;
    return b.x - a.x;
  }

  function sortRankingsInPlace() {
    state.rankedBots.sort(compareHorsesForRank);
    for (let i = 0; i < state.rankedBots.length; i++) {
      state.rankedBots[i].rank = i + 1;
    }
  }

  function pushTicker(message) {
    tickerQueue.unshift(message);
    if (tickerQueue.length > 2) tickerQueue.length = 2;
    lbTicker.textContent = tickerQueue.join(" • ");
  }

  function resetTicker(defaultMsg) {
    tickerQueue = [];
    lbTicker.textContent = defaultMsg || "Ready at Bio-Turf Arena";
  }

  function syncSpeedUI() {
    const isFast = state.speedMultiplier === 2;
    speedToggleText.textContent = isFast ? "2x" : "1x";
    btnSpeedToggle.classList.toggle("is-active", isFast);
    bottomSpeedPill.textContent = isFast ? "2x SPEED" : "1x SPEED";
    bottomSpeedPill.classList.toggle("is-fast", isFast);
  }

  function syncStartButtonState() {
    const iconEl = btnHeaderStart.querySelector(".btn-icon");
    const labelEl = btnHeaderStart.querySelector(".btn-text");
    btnHeaderStart.classList.remove("is-paused");

    if (state.phase === "running" || state.phase === "slowmo") {
      if (iconEl) iconEl.textContent = "⏸";
      if (labelEl) labelEl.textContent = "Pause";
      btnHeaderStart.setAttribute("aria-label", "Pause race");
      btnHeaderStart.title = "Pause Race";
    } else if (state.phase === "paused") {
      if (iconEl) iconEl.textContent = "▶";
      if (labelEl) labelEl.textContent = "Resume";
      btnHeaderStart.classList.add("is-paused");
      btnHeaderStart.setAttribute("aria-label", "Resume race");
      btnHeaderStart.title = "Resume Race";
    } else {
      if (iconEl) iconEl.textContent = "▶";
      if (labelEl) labelEl.textContent = "Start";
      btnHeaderStart.setAttribute("aria-label", "Start race");
      btnHeaderStart.title = "Start Race";
    }
  }

  function updatePrefixPreview() {
    const count = clamp(parseInt(inputBotCount.value, 10) || 100, 2, 200);
    const prefix = inputPrefix.value;
    const padLen = count >= 100 ? 3 : 2;
    const first = `${prefix}${String(1).padStart(padLen, "0")}`;
    const second = `${prefix}${String(2).padStart(padLen, "0")}`;
    const last = `${prefix}${String(count).padStart(padLen, "0")}`;
    prefixPreview.textContent = `${first}, ${second} ... ${last}`;
  }

  function syncTopKBounds(count) {
    const safeMax = Math.max(1, count);
    const currentK = parseInt(inputTopK.value, 10) || 1;
    const safeK = clamp(currentK, 1, safeMax);
    inputTopK.max = String(safeMax);
    inputTopK.value = String(safeK);
    presetBtns.forEach((btn) => {
      btn.classList.toggle("is-active", parseInt(btn.dataset.k, 10) === safeK);
    });
  }

  function readConfigFromUI() {
    state.config.enableBoost = Boolean(chkEnableBoost.checked);
    state.config.enableMeteor = Boolean(chkEnableMeteor.checked);
    state.config.lowFx = Boolean(chkLowFx.checked);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function startLoop() {
    if (rafId !== null) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(gameLoop);
  }

  function renderStaticFrame() {
    HorseRenderer.renderFrame(ctx, state);
  }

  function spawnConfettiBurst() {
    if (state.config.lowFx) return;
    const colors = ["#00E5FF", "#FACC15", "#10B981", "#F97316", "#EC4899", "#FFFFFF"];
    const count = 75;
    for (let i = 0; i < count; i++) {
      state.confetti.push({
        worldX: state.trackLength + randRange(-25, 25),
        y: randRange(20, 260),
        vx: randRange(-140, 110),
        vy: randRange(-110, 70),
        w: randRange(5, 9),
        h: randRange(3, 6),
        color: colors[i % colors.length],
        life: randRange(1.2, 2.2)
      });
    }
  }

  function prepareRace() {
    stopLoop();
    readConfigFromUI();

    const { fullCount, activeNames } = getFilteredRoster();
    if (activeNames.length < 2) {
      updateSetupPreview();
      return false;
    }

    if (idMode === "manual" || idMode === "import") {
      inputBotCount.value = String(fullCount);
    }

    const activeCount = activeNames.length;
    syncTopKBounds(activeCount);

    const duration = Math.max(10, parseFloat(inputDuration.value) || 20);
    inputDuration.value = String(duration);

    const topK = clamp(parseInt(inputTopK.value, 10) || 3, 1, activeCount);
    const mapProfile = getMapProfileForCount(activeCount);
    const trackLength = clamp(
      Math.round(mapProfile.minTrack + (duration - 10) * mapProfile.trackPerSec),
      mapProfile.minTrack,
      mapProfile.maxTrack
    );
    const baseSpeed = (trackLength / duration) * PACE_SCALE;

    state.phase = "idle";
    state.pausedFromPhase = "running";
    state.mapProfile = mapProfile;
    state.slowmoTimer = 0;
    state.elapsedTime = 0;
    state.animTime = 0;
    state.targetDuration = duration;
    state.topK = topK;
    state.trackLength = trackLength;
    state.startOffsetX = HorseRenderer.getViewWidth() < 600 ? 58 : 110;
    state.cameraX = 0;
    state.bots = createHorses(activeNames, baseSpeed);
    state.rankedBots = state.bots.slice();
    state.finishedBots = [];
    state.stunnedCount = 0;
    state.meteorSpawnTimer = randRange(1.4, 2.0);
    state.activeMeteors = [];
    state.scorchMarks = [];
    state.confetti = [];
    state.photoFinishTimer = 0;

    HorseRenderer.setMapProfile(mapProfile);
    HorseRenderer.buildHorseCaches(state.bots);

    resetTicker(`Ready • ${activeCount} horses at START`);
    syncStartButtonState();
    syncSpeedUI();
    hudRound.textContent = `R${state.round}`;
    hudMapBadge.textContent = mapProfile.label;
    hudTarget.textContent = `/ ${duration}s`;
    lbWinRule.textContent = `WIN: TOP ${topK}`;
    updateSetupPreview();
    updateHUD();
    renderStaticFrame();
    return true;
  }

  function startRace() {
    if (!prepareRace()) {
      setupPanel.classList.remove("is-hidden");
      return;
    }

    setupPanel.classList.add("is-hidden");
    resultModal.classList.add("is-hidden");

    if (window.innerWidth <= 480 || window.innerHeight <= 480) {
      hudLeaderboard.classList.add("is-collapsed");
    }

    state.phase = "running";
    syncStartButtonState();
    hudUpdateAccumulator = 0;
    pushTicker(`🏁 R${state.round}: ${state.bots.length} horses launched!`);
    startLoop();
  }

  function toggleStartPause() {
    if (state.phase === "idle" || state.phase === "finished") {
      startRace();
      return;
    }
    if (state.phase === "running" || state.phase === "slowmo") {
      state.pausedFromPhase = state.phase;
      state.phase = "paused";
      stopLoop();
      syncStartButtonState();
      pushTicker("⏸ Race paused");
      return;
    }
    if (state.phase === "paused") {
      state.phase = state.pausedFromPhase || "running";
      syncStartButtonState();
      pushTicker("▶ Race resumed");
      startLoop();
    }
  }

  function raceAgainSameRoster() {
    startRace();
  }

  function startNextRoundRemoveWinners() {
    if (chkExcludeWinners.checked && pendingWinnerExcludes.size > 0) {
      const existingNorm = new Set(excludedList.map(normalizeKey));
      pendingWinnerExcludes.forEach((name) => {
        const norm = normalizeKey(name);
        if (!existingNorm.has(norm)) {
          existingNorm.add(norm);
          excludedList.push(name);
        }
      });
      syncExcludeUI(true);
    }

    const { activeNames } = getFilteredRoster();
    if (activeNames.length < 2) {
      resultModal.classList.add("is-hidden");
      setupPanel.classList.remove("is-hidden");
      updateSetupPreview();
      return;
    }

    state.round += 1;
    startRace();
  }

  function resetRace(openSetup) {
    resultModal.classList.add("is-hidden");
    if (openSetup) {
      setupPanel.classList.remove("is-hidden");
    }
    prepareRace();
  }

  function updateResultNextHint() {
    const { activeNames } = getFilteredRoster();
    const extraCount = chkExcludeWinners.checked ? pendingWinnerExcludes.size : 0;
    const remaining = Math.max(0, activeNames.length - extraCount);
    const nextMap = getMapProfileForCount(Math.max(2, remaining));

    if (remaining < 2) {
      resultNextHint.textContent = `⚠️ Only ${remaining} horses left (min 2). Uncheck some or edit IDs in Setup.`;
      resultNextHint.style.color = "#EF4444";
      btnResultNextRound.textContent = "Setting";
    } else {
      resultNextHint.textContent = `Round ${state.round + 1}: ${remaining} horses queued • Auto ${nextMap.label}`;
      resultNextHint.style.color = "";
      btnResultNextRound.textContent = `Round ${state.round + 1}`;
    }
  }

  function showResultModal() {
    const winners = state.finishedBots.slice(0, state.topK);
    resultBadge.textContent = `🏁 ROUND ${state.round} COMPLETE • ${state.mapProfile.label}`;
    resultTitle.textContent = `TOP ${winners.length} BIO-TURF PODIUM`;
    resultSummary.textContent = `Starters: ${state.bots.length} horses • Finish Time: ${state.elapsedTime.toFixed(2)}s`;

    resultList.innerHTML = "";
    const fragment = document.createDocumentFragment();
    winners.forEach((horse, idx) => {
      const rank = idx + 1;
      const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
      const li = document.createElement("li");
      li.className = `result-row${rank === 1 ? " top-1" : ""}`;
      li.innerHTML = `
        <span class="result-rank">${medal}</span>
        <span class="result-color" style="background:${horse.color}"></span>
        <span class="result-name"></span>
        <span class="result-time">${horse.finishTime.toFixed(2)}s</span>
      `;
      li.querySelector(".result-name").textContent = horse.name;
      fragment.appendChild(li);
    });
    resultList.appendChild(fragment);

    pendingWinnerExcludes = new Set(winners.map((h) => h.name));
    chkExcludeWinners.checked = true;

    resultExcludePicks.innerHTML = "";
    const pickFrag = document.createDocumentFragment();
    winners.forEach((horse) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pick-chip is-selected";
      btn.textContent = `✕ ${horse.name}`;
      btn.addEventListener("click", () => {
        if (pendingWinnerExcludes.has(horse.name)) {
          pendingWinnerExcludes.delete(horse.name);
          btn.classList.remove("is-selected");
        } else {
          pendingWinnerExcludes.add(horse.name);
          btn.classList.add("is-selected");
          chkExcludeWinners.checked = true;
        }
        if (pendingWinnerExcludes.size === 0) {
          chkExcludeWinners.checked = false;
        }
        updateResultNextHint();
      });
      pickFrag.appendChild(btn);
    });
    resultExcludePicks.appendChild(pickFrag);

    updateResultNextHint();
    resultModal.classList.remove("is-hidden");
  }

  function trySpawnMeteor(simDt, leaderProgress) {
    if (!state.config.enableMeteor || state.phase !== "running") return;
    if (state.elapsedTime < 1.6 || leaderProgress >= 0.94) return;
    if (state.activeMeteors.length >= 4) return;

    state.meteorSpawnTimer -= simDt;
    if (state.meteorSpawnTimer > 0) return;
    state.meteorSpawnTimer = randRange(0.75, 1.35);

    const tierTop3 = [];
    const tierTop10 = [];
    const tierTop25 = [];
    const tierRest = [];
    for (let i = 0; i < state.bots.length; i++) {
      const h = state.bots[i];
      if (h.status !== "running") continue;
      if (h.stunTimer > 0 || h.meteorImpactTimer > 0) continue;
      if (h.targetedByMeteor || h.eventCooldown > 0) continue;
      const p = h.x / state.trackLength;
      if (p < 0.06 || p > 0.95) continue;
      if (h.rank <= 3) tierTop3.push(h);
      else if (h.rank <= 10) tierTop10.push(h);
      else if (h.rank <= 25) tierTop25.push(h);
      else tierRest.push(h);
    }

    const tiers = [
      { list: tierTop3, weight: 0.42 },
      { list: tierTop10, weight: 0.34 },
      { list: tierTop25, weight: 0.16 },
      { list: tierRest, weight: 0.08 }
    ].filter((t) => t.list.length > 0);
    if (tiers.length === 0) return;

    let totalWeight = 0;
    for (let i = 0; i < tiers.length; i++) {
      totalWeight += tiers[i].weight;
    }
    let roll = Math.random() * totalWeight;
    let chosenList = tiers[tiers.length - 1].list;
    for (let i = 0; i < tiers.length; i++) {
      roll -= tiers[i].weight;
      if (roll <= 0) {
        chosenList = tiers[i].list;
        break;
      }
    }

    const target = chosenList[Math.floor(Math.random() * chosenList.length)];
    target.targetedByMeteor = true;
    state.activeMeteors.push({
      horse: target,
      phase: "warning",
      timer: 0.6,
      duration: 0.6,
      impactX: target.x,
      laneRatio: target.laneRatio
    });
  }

  function updateMeteorsAndEffects(simDt, rawDt) {
    // 1. Active meteors: warning (0.6s) -> impact (0.5s)
    for (let i = state.activeMeteors.length - 1; i >= 0; i--) {
      const m = state.activeMeteors[i];
      m.timer -= simDt;
      if (m.phase === "warning") {
        if (m.timer <= 0) {
          const h = m.horse;
          if (!h || h.status !== "running") {
            if (h) h.targetedByMeteor = false;
            state.activeMeteors.splice(i, 1);
            continue;
          }
          m.phase = "impact";
          m.duration = 0.5;
          m.timer = 0.5;
          m.impactX = h.x;
          m.laneRatio = h.laneRatio;

          h.boostTimer = 0;
          h.boostMultiplier = 1;
          h.meteorImpactTimer = 0.5;
          h.stunTimer = randRange(1.5, 2.0);
          if (h.animator) h.animator.triggerMeteorHit();

          state.scorchMarks.push({
            worldX: h.x,
            laneRatio: h.laneRatio,
            timer: 3.0,
            maxDuration: 3.0
          });
          pushTicker(`☄️ Meteor hit ${h.name}!`);
        }
      } else if (m.timer <= 0) {
        state.activeMeteors.splice(i, 1);
      }
    }

    // 2. Fading scorch marks (3.0s)
    for (let i = state.scorchMarks.length - 1; i >= 0; i--) {
      state.scorchMarks[i].timer -= simDt;
      if (state.scorchMarks[i].timer <= 0) {
        state.scorchMarks.splice(i, 1);
      }
    }

    // 3. Photo-finish scanline
    if (state.photoFinishTimer > 0) {
      state.photoFinishTimer = Math.max(0, state.photoFinishTimer - rawDt);
    }

    // 4. Finish confetti
    for (let i = state.confetti.length - 1; i >= 0; i--) {
      const c = state.confetti[i];
      c.worldX += c.vx * rawDt;
      c.y += c.vy * rawDt;
      c.vy += 180 * rawDt;
      c.life -= rawDt * 0.75;
      if (c.life <= 0) {
        state.confetti.splice(i, 1);
      }
    }
  }

  function stepSimulation(rawDt) {
    const timeScale = state.phase === "slowmo" ? 0.25 : state.speedMultiplier;
    const simDt = rawDt * timeScale;
    const prevElapsed = state.elapsedTime;
    state.elapsedTime += simDt;
    state.animTime += rawDt * (state.phase === "slowmo" ? 0.55 : state.speedMultiplier);

    const baseSpeed = (state.trackLength / state.targetDuration) * PACE_SCALE;
    const launchRamp = clamp(state.elapsedTime / 1.4, 0.12, 1);
    const horses = state.bots;
    const count = horses.length;

    // Pack meanX for fair cohesion tether in 0%–60%
    let sumX = 0;
    let runningCount = 0;
    let stunnedNow = 0;
    let maxX = 0;
    for (let i = 0; i < count; i++) {
      const h = horses[i];
      if (h.x > maxX) maxX = h.x;
      if (h.status === "running") {
        sumX += h.x;
        runningCount += 1;
      }
    }
    const meanX = runningCount > 0 ? sumX / runningCount : maxX;
    const leaderProgress = state.trackLength > 0 ? clamp(maxX / state.trackLength, 0, 1) : 0;

    trySpawnMeteor(simDt, leaderProgress);
    updateMeteorsAndEffects(simDt, rawDt);

    const newlyFinished = [];
    for (let i = 0; i < count; i++) {
      const horse = horses[i];

      if (horse.status === "finished") {
        horse.vx = Math.max(0, horse.vx - baseSpeed * 1.45 * simDt);
        horse.x += horse.vx * simDt;
        if (horse.animator) {
          horse.animator.setState("run");
          horse.animator.update(simDt, clamp(horse.vx / Math.max(1, baseSpeed), 0, 1.3));
        }
        continue;
      }

      const progress = clamp(horse.x / state.trackLength, 0, 1);

      // Meteor impact phase (0.5s sharp deceleration)
      if (horse.meteorImpactTimer > 0) {
        horse.meteorImpactTimer -= simDt;
        horse.vx *= Math.max(0, 1 - 6.5 * simDt);
        horse.x += horse.vx * simDt;
        stunnedNow += 1;
        if (horse.animator) horse.animator.update(simDt, 1);
        continue;
      }

      // Stunned phase (1.5–2.0s full stop, auto-transitions intro [0,1] -> loop [2,3])
      if (horse.stunTimer > 0) {
        horse.stunTimer -= simDt;
        horse.vx = 0;
        stunnedNow += 1;
        if (horse.animator) horse.animator.update(simDt, 1);
        if (horse.stunTimer <= 0) {
          horse.stunTimer = 0;
          horse.targetedByMeteor = false;
          horse.eventCooldown = randRange(3.0, 4.5);
          if (horse.animator) horse.animator.setState("run");
        }
        continue;
      }

      horse.nextDecisionTimer -= simDt;
      if (horse.nextDecisionTimer <= 0) {
        horse.nextDecisionTimer = randRange(0.5, 1.1);
        horse.targetSpeed = baseSpeed * randRange(0.88, 1.12);
      }

      if (horse.boostTimer > 0) {
        horse.boostTimer -= simDt;
        if (horse.boostTimer <= 0) {
          horse.boostTimer = 0;
          horse.boostMultiplier = 1;
          if (horse.animator) horse.animator.setState("run");
        }
      }

      if (horse.eventCooldown > 0) {
        horse.eventCooldown -= simDt;
      } else if (
        state.config.enableBoost &&
        state.phase === "running" &&
        state.elapsedTime > 1.4 &&
        progress < 0.96 &&
        !horse.targetedByMeteor
      ) {
        // Prioritize Boost Surge for trailing horses (comeback mechanic)
        const rankRatio = horse.rank / Math.max(1, count);
        const boostRate =
          rankRatio > 0.70
            ? 0.058
            : rankRatio > 0.35
              ? 0.036
              : horse.rank > 5
                ? 0.018
                : 0.008;
        if (Math.random() < boostRate * simDt) {
          horse.boostTimer = randRange(1.6, 2.5);
          horse.boostMultiplier = 1.45;
          horse.eventCooldown = randRange(3.0, 4.8);
          if (horse.animator) horse.animator.setState("boost");
          if (horse.rank <= 15 || (rankRatio > 0.70 && Math.random() < 0.18)) {
            pushTicker(`⚡ ${horse.name} surging from #${horse.rank}!`);
          }
        }
      }

      // Smooth Duck-Racing wave + full cohesion tether (no early-finish assist for leaders)
      const smoothWave =
        0.14 * Math.sin(state.elapsedTime * horse.waveFreq1 + horse.wavePhase1) +
        0.08 * Math.sin(state.elapsedTime * horse.waveFreq2 + horse.wavePhase2);
      const cohesionWeight = progress < 0.60 ? 1.0 : progress < 0.65 ? (0.65 - progress) / 0.05 : 0;
      const tetherFactor = clamp(
        1 + ((meanX - horse.x) / (state.trackLength * 0.18)) * 0.22 * cohesionWeight,
        0.84,
        1.18
      );

      const desiredSpeed =
        (baseSpeed * (1 + smoothWave) * 0.55 + horse.targetSpeed * 0.45) *
        tetherFactor *
        horse.boostMultiplier *
        launchRamp;

      const lerpRate = horse.vx < desiredSpeed ? 2.2 : 3.2;
      horse.vx += (desiredSpeed - horse.vx) * Math.min(1, lerpRate * simDt);

      const prevX = horse.x;
      horse.x += horse.vx * simDt;

      if (horse.animator) {
        horse.animator.setState(horse.boostTimer > 0 ? "boost" : "run");
        const baseScale = clamp(horse.vx / Math.max(1, baseSpeed), 0.35, 1.5) * 0.85;
        horse.animator.update(simDt, horse.boostTimer > 0 ? baseScale * 1.15 : baseScale);
      }

      // Sub-frame finish-line interpolation
      if (horse.x >= state.trackLength) {
        const frac = clamp((state.trackLength - prevX) / Math.max(0.0001, horse.x - prevX), 0, 1);
        horse.status = "finished";
        horse.finishTime = prevElapsed + simDt * frac;
        newlyFinished.push(horse);
      }
    }

    state.stunnedCount = stunnedNow;

    if (newlyFinished.length > 0) {
      newlyFinished.sort((a, b) => a.finishTime - b.finishTime);
      for (let i = 0; i < newlyFinished.length; i++) {
        const fin = newlyFinished[i];
        state.finishedBots.push(fin);
        if (state.finishedBots.length === 1) {
          state.photoFinishTimer = 0.65;
          spawnConfettiBurst();
        }
        if (state.finishedBots.length <= state.topK) {
          pushTicker(`🏁 #${state.finishedBots.length} ${fin.name} (${fin.finishTime.toFixed(2)}s)!`);
        }
      }
      if (state.finishedBots.length >= state.topK && state.phase === "running") {
        state.phase = "slowmo";
        state.slowmoTimer = 1.25;
      }
    }

    sortRankingsInPlace();

    const leader = state.rankedBots[0];
    if (leader) {
      const vw = HorseRenderer.getViewWidth();
      const focusRatio = vw < 768 ? 0.68 : 0.74;
      const maxCameraX = Math.max(0, state.startOffsetX + state.trackLength - vw * 0.85);
      const targetCamX = clamp(
        state.startOffsetX + leader.x - vw * focusRatio,
        0,
        maxCameraX
      );
      state.cameraX += (targetCamX - state.cameraX) * Math.min(1, 5.8 * rawDt);
    }

    if (state.phase === "slowmo") {
      state.slowmoTimer -= rawDt;
      if (state.slowmoTimer <= 0) {
        state.phase = "finished";
        syncStartButtonState();
        updateHUD();
        renderStaticFrame();
        stopLoop();
        showResultModal();
      }
    }
  }

  function updateHUD() {
    hudTime.textContent = `${state.elapsedTime.toFixed(2).padStart(5, "0")}s`;

    const leader = state.rankedBots[0];
    const progressPct = leader
      ? Math.min(100, Math.round((leader.x / state.trackLength) * 100))
      : 0;

    hudLeaderName.textContent = leader ? `LEAD: ${leader.name}` : "LEAD: —";
    hudLeaderPct.textContent = `${progressPct}%`;
    hudProgressFill.style.width = `${progressPct}%`;

    bottomProgressFill.style.width = `${progressPct}%`;
    bottomProgressDot.style.left = `${progressPct}%`;
    bottomPct.textContent = `${progressPct}%`;

    const activeCount = Math.max(0, state.bots.length - state.stunnedCount);
    hudActive.textContent = `${activeCount} / ${state.bots.length}`;
    hudStunned.textContent = `☄️ ${state.stunnedCount}`;

    const count = Math.min(5, state.rankedBots.length);
    for (let i = 0; i < 5; i++) {
      const row = lbRows[i];
      if (i >= count) {
        row.li.classList.add("is-hidden");
        continue;
      }
      const horse = state.rankedBots[i];
      const pct = Math.min(100, Math.round((horse.x / state.trackLength) * 100));
      let statusText = `${pct}%`;
      if (horse.status === "finished") statusText = `🏁 ${horse.finishTime.toFixed(1)}s`;
      else if (horse.boostTimer > 0) statusText = `⚡ ${pct}%`;
      else if (horse.stunTimer > 0 || horse.meteorImpactTimer > 0) statusText = `☄️ ${pct}%`;

      row.li.classList.remove("is-hidden");
      row.dot.style.backgroundColor = horse.color;
      row.name.textContent = horse.name;
      row.status.textContent = statusText;
    }
  }

  function gameLoop(now) {
    if (state.phase !== "running" && state.phase !== "slowmo") {
      rafId = null;
      return;
    }

    const rawDt = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 0.016;
    lastFrameTime = now;

    stepSimulation(rawDt);
    hudUpdateAccumulator += rawDt;
    if (hudUpdateAccumulator >= 0.08) {
      hudUpdateAccumulator = 0;
      updateHUD();
    }

    HorseRenderer.renderFrame(ctx, state);

    if (state.phase === "running" || state.phase === "slowmo") {
      rafId = requestAnimationFrame(gameLoop);
    } else {
      rafId = null;
    }
  }

  function handleFileImport(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "").trim();
      let parsed = [];

      try {
        if (file.name.toLowerCase().endsWith(".json")) {
          const data = JSON.parse(text);
          const arr = Array.isArray(data) ? data : Array.isArray(data.horses) ? data.horses : Array.isArray(data.bots) ? data.bots : [];
          parsed = arr
            .map((item) => {
              if (typeof item === "string" || typeof item === "number") return String(item).trim();
              if (item && typeof item === "object") {
                const candidate = item.name ?? item.id ?? item.title ?? Object.values(item)[0];
                return candidate != null ? String(candidate).trim() : "";
              }
              return "";
            })
            .filter(Boolean);
        } else {
          const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          parsed = lines
            .map((line) => line.split(",")[0].replace(/^"|"$/g, "").trim())
            .filter(Boolean);
          if (parsed.length > 2 && /^(id|name|horse|bot|player|stt|ten)$/i.test(parsed[0])) {
            parsed.shift();
          }
        }
      } catch (_) {
        importStatus.textContent = "Failed to read file! Please check JSON/CSV format.";
        return;
      }

      parsed = parsed.slice(0, 200);
      if (parsed.length < 2) {
        importStatus.textContent = "File must contain at least 2 valid entries.";
        return;
      }

      importedNames = parsed;
      inputBotCount.value = String(parsed.length);
      importStatus.textContent = `Loaded ${parsed.length} horses from "${file.name}".`;
      updateSetupPreview();
      if (state.phase === "idle") prepareRace();
    };
    reader.readAsText(file, "UTF-8");
  }

  function handleResize() {
    const { dprChanged } = HorseRenderer.syncViewport(canvas, ctx, hudTopEl);
    state.startOffsetX = HorseRenderer.getViewWidth() < 600 ? 58 : 110;
    if (state.bots.length > 0 && (dprChanged || window.innerWidth <= 768)) {
      HorseRenderer.buildHorseCaches(state.bots);
    }
    renderStaticFrame();
  }

  // Event Listeners
  btnToggleLb.addEventListener("click", () => {
    hudLeaderboard.classList.toggle("is-collapsed");
  });

  btnSpeedToggle.addEventListener("click", () => {
    state.speedMultiplier = state.speedMultiplier === 1 ? 2 : 1;
    syncSpeedUI();
    pushTicker(`⏩ Speed set to ${state.speedMultiplier}x`);
  });

  chkEnableBoost.addEventListener("change", readConfigFromUI);
  chkEnableMeteor.addEventListener("change", readConfigFromUI);
  chkLowFx.addEventListener("change", () => {
    readConfigFromUI();
    if (state.phase === "idle" || state.phase === "paused" || state.phase === "finished") {
      renderStaticFrame();
    }
  });

  countPresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      idMode = "auto";
      modeTabs.forEach((t) => t.classList.toggle("is-active", t.dataset.mode === "auto"));
      modePanes.forEach((p) => p.classList.toggle("is-active", p.dataset.pane === "auto"));
      inputBotCount.value = btn.dataset.count;
      updatePrefixPreview();
      updateSetupPreview();
    });
  });

  durationPresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      inputDuration.value = btn.dataset.duration;
      syncPresetHighlights();
    });
  });

  chkExcludeWinners.addEventListener("change", () => {
    const isChecked = chkExcludeWinners.checked;
    const chips = resultExcludePicks.querySelectorAll(".pick-chip");
    if (isChecked) {
      if (pendingWinnerExcludes.size === 0) {
        state.finishedBots.slice(0, state.topK).forEach((h) => pendingWinnerExcludes.add(h.name));
      }
      chips.forEach((chip) => {
        const name = chip.textContent.replace(/^✕\s*/, "");
        chip.classList.toggle("is-selected", pendingWinnerExcludes.has(name));
      });
    } else {
      chips.forEach((chip) => chip.classList.remove("is-selected"));
    }
    updateResultNextHint();
  });

  inputExcludeIds.addEventListener("input", () => {
    excludedList = parseExcludeInput(inputExcludeIds.value);
    syncExcludeUI(false);
    updateSetupPreview();
  });

  btnClearExcludes.addEventListener("click", () => {
    excludedList = [];
    syncExcludeUI(true);
    updateSetupPreview();
    if (state.phase === "idle") prepareRace();
  });

  modeTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      idMode = tab.dataset.mode;
      modeTabs.forEach((t) => t.classList.toggle("is-active", t === tab));
      modePanes.forEach((p) => p.classList.toggle("is-active", p.dataset.pane === idMode));
      if (idMode === "manual") {
        const manual = parseManualNames();
        if (manual.length >= 2) inputBotCount.value = String(manual.length);
      } else if (idMode === "import" && importedNames.length >= 2) {
        inputBotCount.value = String(importedNames.length);
      }
      updateSetupPreview();
      if (state.phase === "idle") prepareRace();
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      inputTopK.value = btn.dataset.k;
      updateSetupPreview();
    });
  });

  inputTopK.addEventListener("input", () => {
    const { activeNames } = getFilteredRoster();
    syncTopKBounds(Math.max(1, activeNames.length));
  });

  inputBotCount.addEventListener("input", () => {
    updatePrefixPreview();
    updateSetupPreview();
  });

  inputDuration.addEventListener("input", syncPresetHighlights);

  inputPrefix.addEventListener("input", () => {
    updatePrefixPreview();
    updateSetupPreview();
  });

  inputManualList.addEventListener("input", () => {
    const manual = parseManualNames();
    manualCountHint.textContent = `${manual.length} valid lines (auto-updates total count)`;
    if (idMode === "manual" && manual.length >= 2) {
      inputBotCount.value = String(manual.length);
    }
    updateSetupPreview();
  });

  inputFileImport.addEventListener("change", (e) => {
    handleFileImport(e.target.files[0]);
  });

  btnToggleSetup.addEventListener("click", () => {
    setupPanel.classList.toggle("is-hidden");
    if (!setupPanel.classList.contains("is-hidden")) {
      updateSetupPreview();
    }
  });

  btnCloseSetup.addEventListener("click", () => {
    setupPanel.classList.add("is-hidden");
  });

  btnSetupStart.addEventListener("click", startRace);
  btnHeaderStart.addEventListener("click", toggleStartPause);
  btnHeaderReset.addEventListener("click", () => resetRace(false));

  btnSetupReset.addEventListener("click", () => {
    idMode = "auto";
    importedNames = [];
    excludedList = [];
    state.round = 1;
    state.speedMultiplier = 1;
    inputBotCount.value = "100";
    inputDuration.value = "20";
    inputPrefix.value = "#";
    inputTopK.value = "3";
    inputManualList.value = "";
    chkEnableBoost.checked = true;
    chkEnableMeteor.checked = true;
    chkLowFx.checked = false;
    manualCountHint.textContent = "0 valid lines (auto-updates total count)";
    importStatus.textContent = "No file loaded yet (supports JSON array or CSV column).";
    modeTabs.forEach((t) => t.classList.toggle("is-active", t.dataset.mode === "auto"));
    modePanes.forEach((p) => p.classList.toggle("is-active", p.dataset.pane === "auto"));
    syncExcludeUI(true);
    updatePrefixPreview();
    prepareRace();
  });

  btnResultSetup.addEventListener("click", () => {
    resultModal.classList.add("is-hidden");
    setupPanel.classList.remove("is-hidden");
    updateSetupPreview();
  });
  btnResultRaceAgain.addEventListener("click", raceAgainSameRoster);
  btnResultNextRound.addEventListener("click", startNextRoundRemoveWinners);

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(handleResize, 100);
  });

  // Init
  initLeaderboardPool();
  HorseRenderer.syncViewport(canvas, ctx, hudTopEl);
  if (typeof HorseRenderer.onAtlasReady === "function") {
    HorseRenderer.onAtlasReady(() => {
      if (state.phase === "idle" || state.phase === "paused" || state.phase === "finished") {
        renderStaticFrame();
      }
    });
  }
  syncExcludeUI(true);
  updatePrefixPreview();
  prepareRace();
})();
