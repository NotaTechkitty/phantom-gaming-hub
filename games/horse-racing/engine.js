/**
 * 2D Horse Racing Derby — Optimized Runtime Random Engine
 * - Auto-scales track size by active horse count:
 *   + Small Track (2–30 horses): 2400–3000px, 4 lanes.
 *   + Medium Track (31–100 horses): 3400–4200px, 6 lanes.
 *   + Large Track (101–200 horses): 4600–5800px, 10 lanes.
 * - Supports Multi-Round races & optional winner/ID exclusion between rounds.
 */

(function () {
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
      bottomMarginDesktop: 48,
      bottomMarginMobile: 28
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
      bottomMarginDesktop: 32,
      bottomMarginMobile: 20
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
      bottomMarginDesktop: 16,
      bottomMarginMobile: 12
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

  const inputExcludeIds = document.getElementById("input-exclude-ids");
  const btnClearExcludes = document.getElementById("btn-clear-excludes");
  const excludeChips = document.getElementById("exclude-chips");
  const setupRoundInfo = document.getElementById("setup-round-info");
  const setupMapInfo = document.getElementById("setup-map-info");
  const setupActivePreview = document.getElementById("setup-active-preview");

  const modeTabs = document.querySelectorAll(".mode-tab");
  const modePanes = document.querySelectorAll(".mode-pane");
  const presetBtns = document.querySelectorAll(".preset-btn");

  const btnToggleSetup = document.getElementById("btn-toggle-setup");
  const btnCloseSetup = document.getElementById("btn-close-setup");
  const btnHeaderStart = document.getElementById("btn-header-start");
  const btnHeaderReset = document.getElementById("btn-header-reset");
  const btnSetupStart = document.getElementById("btn-setup-start");
  const btnSetupReset = document.getElementById("btn-setup-reset");
  const btnResultReplay = document.getElementById("btn-result-replay");
  const btnResultSetup = document.getElementById("btn-result-setup");

  const hudRound = document.getElementById("hud-round");
  const hudMapBadge = document.getElementById("hud-map-badge");
  const hudTime = document.getElementById("hud-time");
  const hudTarget = document.getElementById("hud-target");
  const hudLeaderName = document.getElementById("hud-leader-name");
  const hudLeaderPct = document.getElementById("hud-leader-pct");
  const hudProgressFill = document.getElementById("hud-progress-fill");
  const hudActive = document.getElementById("hud-active");
  const hudDnf = document.getElementById("hud-dnf");
  const lbWinRule = document.getElementById("lb-win-rule");
  const lbList = document.getElementById("lb-list");
  const eventTicker = document.getElementById("event-ticker");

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
  let tickerTimers = [];

  const state = {
    phase: "idle", // "idle" | "running" | "slowmo" | "finished"
    round: 1,
    mapProfile: MAP_TIERS.medium,
    slowmoTimer: 0,
    elapsedTime: 0,
    targetDuration: 20,
    topK: 3,
    trackLength: 3800,
    startOffsetX: 110,
    cameraX: 0,
    bots: [],
    rankedBots: [],
    finishedBots: [],
    dnfCount: 0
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

    const count = clamp(parseInt(inputBotCount.value, 10) || 80, 2, 200);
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

  function updateSetupPreview() {
    const { fullCount, activeNames, excludedCount } = getFilteredRoster();
    const activeCount = activeNames.length;
    const mapProfile = getMapProfileForCount(Math.max(2, activeCount));

    setupRoundInfo.textContent = `🏁 Round ${state.round}`;
    setupMapInfo.textContent = `🗺 ${mapProfile.label} (${mapProfile.rangeText})`;

    if (activeCount < 2) {
      setupActivePreview.textContent = `⚠️ Only ${activeCount}/${fullCount} horses left (minimum 2 required)`;
      setupActivePreview.style.color = "#E11D48";
    } else {
      setupActivePreview.textContent =
        excludedCount > 0
          ? `${activeCount}/${fullCount} horses racing (${excludedCount} excluded)`
          : `${activeCount} horses racing`;
      setupActivePreview.style.color = "";
    }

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
      const laneRatio = (laneIndices[idx] + 0.5) / total;
      const variantIndex = idx % palette.length;
      return {
        id: idx + 1,
        name,
        shortLabel: makeShortLabel(name),
        variantIndex,
        coatIndex: variantIndex % 4,
        color: palette[variantIndex],
        laneRatio,
        x: 0,
        vx: 0,
        targetSpeed: baseSpeed * randRange(0.82, 1.18),
        nextDecisionTimer: randRange(0.5, 1.2),
        boostTimer: 0,
        boostStartTime: null,
        boostMultiplier: 1,
        stunTimer: 0,
        stunStartTime: null,
        dnfStartTime: null,
        eventCooldown: randRange(1.2, 2.5),
        status: "running",
        finishTime: null,
        rank: idx + 1,
        animOffset: Math.random() * 4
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
    if (a.status === "dnf" && b.status !== "dnf") return 1;
    if (a.status !== "dnf" && b.status === "dnf") return -1;
    return b.x - a.x;
  }

  function sortRankingsInPlace() {
    state.rankedBots.sort(compareHorsesForRank);
    for (let i = 0; i < state.rankedBots.length; i++) {
      state.rankedBots[i].rank = i + 1;
    }
  }

  function pushTicker(message, type) {
    const el = document.createElement("div");
    el.className = `ticker-item type-${type}`;
    el.textContent = message;
    eventTicker.appendChild(el);

    const maxItems = window.innerWidth < 768 ? 2 : 4;
    while (eventTicker.children.length > maxItems) {
      eventTicker.removeChild(eventTicker.firstChild);
    }

    const fadeTimer = setTimeout(() => {
      if (el.parentNode) {
        el.style.opacity = "0";
        el.style.transition = "opacity 0.25s ease";
        const removeTimer = setTimeout(() => el.remove(), 250);
        tickerTimers.push(removeTimer);
      }
    }, 3400);
    tickerTimers.push(fadeTimer);
  }

  function clearTicker() {
    for (let i = 0; i < tickerTimers.length; i++) {
      clearTimeout(tickerTimers[i]);
    }
    tickerTimers = [];
    eventTicker.innerHTML = "";
  }

  function syncStartButtonState() {
    const labelEl = btnHeaderStart.querySelector(".btn-text");
    const isActive = state.phase === "running" || state.phase === "slowmo";
    if (labelEl) {
      labelEl.textContent = isActive ? "Restart" : "Start";
    }
    btnHeaderStart.setAttribute("aria-label", isActive ? "Restart race" : "Start race");
    btnHeaderStart.title = isActive ? "Restart Race" : "Start Race";
  }

  function updatePrefixPreview() {
    const count = clamp(parseInt(inputBotCount.value, 10) || 80, 2, 200);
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

  function prepareRace() {
    stopLoop();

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
    const baseSpeed = trackLength / duration;

    state.phase = "idle";
    state.mapProfile = mapProfile;
    state.slowmoTimer = 0;
    state.elapsedTime = 0;
    state.targetDuration = duration;
    state.topK = topK;
    state.trackLength = trackLength;
    state.startOffsetX = HorseRenderer.getViewWidth() < 600 ? 58 : 110;
    state.cameraX = 0;
    state.bots = createHorses(activeNames, baseSpeed);
    state.rankedBots = state.bots.slice();
    state.finishedBots = [];
    state.dnfCount = 0;

    HorseRenderer.setMapProfile(mapProfile);
    HorseRenderer.buildHorseCaches(state.bots);

    clearTicker();
    syncStartButtonState();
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

    if (window.innerWidth <= 420 || window.innerHeight <= 480) {
      hudLeaderboard.classList.add("is-collapsed");
    }

    state.phase = "running";
    syncStartButtonState();
    hudUpdateAccumulator = 0;
    pushTicker(
      `🐎 Round ${state.round} (${state.mapProfile.label}): ${state.bots.length} horses racing for Top ${state.topK}!`,
      "finish"
    );
    startLoop();
  }

  function startNextRoundFromResult() {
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
      resultNextHint.textContent = `⚠️ Only ${remaining} horses left (minimum 2 required). Uncheck some or edit IDs in Setup.`;
      resultNextHint.style.color = "#E11D48";
      btnResultReplay.textContent = "⚙ Open Setup";
    } else {
      resultNextHint.textContent = `Round ${state.round + 1}: ${remaining} horses queued • Auto ${nextMap.label} (${nextMap.rangeText})`;
      resultNextHint.style.color = "";
      btnResultReplay.textContent = `🔥 Race Round ${state.round + 1}`;
    }
  }

  function showResultModal() {
    const winners = state.finishedBots.slice(0, state.topK);
    resultBadge.textContent = `🏁 ROUND ${state.round} COMPLETE • ${state.mapProfile.label}`;
    resultTitle.textContent = `TOP ${winners.length} DERBY PODIUM`;
    resultSummary.textContent = `Starters: ${state.bots.length} horses • ${state.dnfCount} DNF • Time: ${state.elapsedTime.toFixed(2)}s`;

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
    chkExcludeWinners.checked = false;

    resultExcludePicks.innerHTML = "";
    const pickFrag = document.createDocumentFragment();
    winners.forEach((horse) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pick-chip";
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

  function stepSimulation(dt) {
    const timeScale = state.phase === "slowmo" ? 0.25 : 1;
    const simDt = dt * timeScale;
    state.elapsedTime += simDt;

    const baseSpeed = state.trackLength / state.targetDuration;
    const launchRamp = clamp(state.elapsedTime / 1.8, 0.08, 1);
    let aliveCount = state.bots.length - state.dnfCount;

    const horses = state.bots;
    for (let i = 0; i < horses.length; i++) {
      const horse = horses[i];
      if (horse.status === "dnf") continue;

      if (horse.status === "finished") {
        horse.vx = Math.max(0, horse.vx - baseSpeed * 1.4 * simDt);
        horse.x += horse.vx * simDt;
        continue;
      }

      const progress = clamp(horse.x / state.trackLength, 0, 1);

      if (horse.stunTimer > 0) {
        horse.stunTimer -= simDt;
        horse.vx = 0;
        if (horse.stunTimer < 0) horse.stunTimer = 0;
        continue;
      }

      horse.nextDecisionTimer -= simDt;
      if (horse.nextDecisionTimer <= 0) {
        horse.nextDecisionTimer = randRange(0.5, 1.2);
        horse.targetSpeed = baseSpeed * randRange(0.75, 1.25);
      }

      if (horse.boostTimer > 0) {
        horse.boostTimer -= simDt;
        if (horse.boostTimer <= 0) {
          horse.boostTimer = 0;
          horse.boostMultiplier = 1;
        }
      }

      if (horse.eventCooldown > 0) {
        horse.eventCooldown -= simDt;
      } else if (state.phase === "running" && state.elapsedTime > 1.8 && progress < 0.985) {
        const boostRate = 0.028;
        const lateFactor = progress > 0.6 ? Math.pow((progress - 0.6) / 0.4, 1.6) : 0;
        const stunRate = 0.008 + 0.03 * progress + 0.14 * lateFactor;
        const dnfRate = 0.002 + 0.012 * progress + 0.075 * lateFactor;

        const roll = Math.random();
        if (roll < boostRate * simDt) {
          horse.boostTimer = randRange(1.2, 1.5);
          horse.boostStartTime = state.elapsedTime;
          horse.boostMultiplier = randRange(1.6, 1.8);
          horse.eventCooldown = randRange(2.2, 3.6);
          if (horse.rank <= 10 || Math.random() < 0.25) {
            pushTicker(`⚡ ${horse.name} surges ahead!`, "boost");
          }
        } else if (roll < (boostRate + stunRate) * simDt) {
          horse.stunTimer = 1.0;
          horse.stunStartTime = state.elapsedTime;
          horse.vx = 0;
          horse.boostTimer = 0;
          horse.boostMultiplier = 1;
          horse.eventCooldown = randRange(2.4, 3.8);
          if (horse.rank <= 8 || Math.random() < 0.2) {
            pushTicker(`💫 ${horse.name} stumbled, slowed 1s!`, "stun");
          }
          continue;
        } else if (
          aliveCount > state.topK &&
          progress > 0.12 &&
          roll < (boostRate + stunRate + dnfRate) * simDt
        ) {
          horse.status = "dnf";
          horse.dnfStartTime = state.elapsedTime;
          horse.vx = 0;
          horse.boostTimer = 0;
          horse.stunTimer = 0;
          state.dnfCount += 1;
          aliveCount -= 1;
          if (horse.rank <= 12 || Math.random() < 0.35) {
            pushTicker(`🪨 ${horse.name} pulled up (DNF)!`, "dnf");
          }
          continue;
        }
      }

      const desiredSpeed = horse.targetSpeed * horse.boostMultiplier * launchRamp;
      const lerpRate = horse.vx < desiredSpeed ? 2.6 : 4.2;
      horse.vx += (desiredSpeed - horse.vx) * Math.min(1, lerpRate * simDt);
      horse.x += horse.vx * simDt;

      if (horse.x >= state.trackLength) {
        horse.status = "finished";
        horse.finishTime = state.elapsedTime;
        state.finishedBots.push(horse);

        if (state.finishedBots.length <= state.topK) {
          pushTicker(
            `🏁 #${state.finishedBots.length} ${horse.name} crossed the wire (${horse.finishTime.toFixed(2)}s)!`,
            "finish"
          );
        }

        if (state.finishedBots.length >= state.topK && state.phase === "running") {
          state.phase = "slowmo";
          state.slowmoTimer = 1.05;
        }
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
      state.cameraX += (targetCamX - state.cameraX) * Math.min(1, 5.5 * dt);
    }

    if (state.phase === "slowmo") {
      state.slowmoTimer -= dt;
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

    hudLeaderName.textContent = leader ? `TOP 1: ${leader.name}` : "TOP 1: —";
    hudLeaderPct.textContent = `${progressPct}%`;
    hudProgressFill.style.width = `${progressPct}%`;

    const activeCount = state.bots.length - state.dnfCount;
    hudActive.textContent = `${activeCount}/${state.bots.length}`;
    hudDnf.textContent = `🪨 ${state.dnfCount}`;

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
      else if (horse.status === "dnf") statusText = "🪨 DNF";
      else if (horse.boostTimer > 0) statusText = `⚡ ${pct}%`;
      else if (horse.stunTimer > 0) statusText = `💫 ${pct}%`;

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

    const dt = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 0.016;
    lastFrameTime = now;

    stepSimulation(dt);
    hudUpdateAccumulator += dt;
    if (hudUpdateAccumulator >= 0.09) {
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
      } catch (err) {
        importStatus.textContent = "Failed to read file! Please check the JSON/CSV format.";
        return;
      }

      parsed = parsed.slice(0, 200);
      if (parsed.length < 2) {
        importStatus.textContent = "File must contain at least 2 valid horses.";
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
        if (manual.length >= 2) {
          inputBotCount.value = String(manual.length);
        }
      } else if (idMode === "import" && importedNames.length >= 2) {
        inputBotCount.value = String(importedNames.length);
      }
      updateSetupPreview();
      if (state.phase === "idle") prepareRace();
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = parseInt(btn.dataset.k, 10);
      inputTopK.value = String(k);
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

  inputPrefix.addEventListener("input", () => {
    updatePrefixPreview();
    updateSetupPreview();
  });

  inputManualList.addEventListener("input", () => {
    const manual = parseManualNames();
    manualCountHint.textContent = `${manual.length} valid lines (auto-updates total horse count)`;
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
  btnHeaderStart.addEventListener("click", startRace);
  btnHeaderReset.addEventListener("click", () => resetRace(false));
  btnSetupReset.addEventListener("click", () => {
    idMode = "auto";
    importedNames = [];
    excludedList = [];
    state.round = 1;
    inputBotCount.value = "80";
    inputDuration.value = "20";
    inputPrefix.value = "#";
    inputTopK.value = "3";
    inputManualList.value = "";
    manualCountHint.textContent = "0 valid lines (auto-updates total horse count)";
    importStatus.textContent = "No file loaded yet (supports JSON array or CSV column).";
    modeTabs.forEach((t) => t.classList.toggle("is-active", t.dataset.mode === "auto"));
    modePanes.forEach((p) => p.classList.toggle("is-active", p.dataset.pane === "auto"));
    syncExcludeUI(true);
    updatePrefixPreview();
    prepareRace();
  });

  btnResultReplay.addEventListener("click", startNextRoundFromResult);
  btnResultSetup.addEventListener("click", () => {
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
    state.round += 1;
    resetRace(true);
  });

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(handleResize, 100);
  });

  // Init
  initLeaderboardPool();
  HorseRenderer.syncViewport(canvas, ctx, hudTopEl);
  syncExcludeUI(true);
  updatePrefixPreview();
  prepareRace();
})();
