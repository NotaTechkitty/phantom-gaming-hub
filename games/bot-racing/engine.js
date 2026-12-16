/**
 * 2D Bot Racing — Optimized Runtime Random Engine
 * - On-demand 60 FPS loop: chỉ chạy requestAnimationFrame khi đang đua (0% CPU khi nghỉ).
 * - Zero-allocation ranking & tái sử dụng DOM pool cho Live Top 5.
 * - Mọi tính toán nhân deltaTime chuẩn hóa tốc độ trên màn hình 60Hz–180Hz.
 */

(function () {
  const BOT_PALETTE = [
    "#00F0FF", "#A855F7", "#F43F5E", "#FACC15", "#22C55E",
    "#38BDF8", "#FB923C", "#EC4899", "#34D399", "#818CF8",
    "#2DD4BF", "#F97316", "#E879F9", "#60A5FA", "#A3E635"
  ];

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

  const resultTitle = document.getElementById("result-title");
  const resultSummary = document.getElementById("result-summary");
  const resultList = document.getElementById("result-list");

  // Reusable Leaderboard DOM Pool (5 rows, tránh tạo/xóa DOM liên tục)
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
  let rafId = null;
  let lastFrameTime = 0;
  let hudUpdateAccumulator = 0;
  let resizeTimer = null;

  const state = {
    phase: "idle", // "idle" | "running" | "slowmo" | "finished"
    slowmoTimer: 0,
    elapsedTime: 0,
    targetDuration: 20,
    topK: 3,
    trackLength: 3800,
    startOffsetX: 110,
    cameraX: 0,
    bots: [],          // Đã xếp cố định theo laneRatio (0 sort khi render)
    rankedBots: [],    // Mảng dùng chung để sort tại chỗ (0 allocation mỗi frame)
    finishedBots: [],
    dnfCount: 0
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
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

  function buildBotNames() {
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

  function createBots(names, baseSpeed) {
    const total = names.length;
    const laneIndices = Array.from({ length: total }, (_, idx) => idx);
    for (let i = laneIndices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [laneIndices[i], laneIndices[j]] = [laneIndices[j], laneIndices[i]];
    }

    const bots = names.map((name, idx) => {
      const laneRatio = total === 1 ? 0.5 : laneIndices[idx] / (total - 1);
      return {
        id: idx + 1,
        name,
        shortLabel: makeShortLabel(name),
        color: BOT_PALETTE[idx % BOT_PALETTE.length],
        laneRatio,
        x: 0,
        vx: 0,
        targetSpeed: baseSpeed * randRange(0.82, 1.18),
        nextDecisionTimer: randRange(0.5, 1.2),
        boostTimer: 0,
        boostMultiplier: 1,
        stunTimer: 0,
        eventCooldown: randRange(1.2, 2.5),
        status: "running",
        finishTime: null,
        rank: idx + 1,
        animOffset: Math.random() * Math.PI * 2
      };
    });

    // Sắp xếp cố định 1 lần theo laneRatio để Renderer vẽ thẳng không cần sort mỗi frame
    bots.sort((a, b) => a.laneRatio - b.laneRatio);
    return bots;
  }

  function compareBotsForRank(a, b) {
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
    state.rankedBots.sort(compareBotsForRank);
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

    setTimeout(() => {
      if (el.parentNode) {
        el.style.opacity = "0";
        el.style.transition = "opacity 0.25s ease";
        setTimeout(() => el.remove(), 250);
      }
    }, 3400);
  }

  function clearTicker() {
    eventTicker.innerHTML = "";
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

  function syncTopKBounds(botCount) {
    const currentK = parseInt(inputTopK.value, 10) || 1;
    const safeK = clamp(currentK, 1, botCount);
    inputTopK.max = String(botCount);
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
    BotRenderer.renderFrame(ctx, state);
  }

  function prepareRace() {
    stopLoop();

    const names = buildBotNames();
    const count = names.length;
    inputBotCount.value = String(count);
    syncTopKBounds(count);

    const duration = Math.max(10, parseFloat(inputDuration.value) || 20);
    inputDuration.value = String(duration);

    const topK = clamp(parseInt(inputTopK.value, 10) || 3, 1, count);
    const trackLength = clamp(Math.round(3000 + duration * 45), 3200, 4400);
    const baseSpeed = trackLength / duration;

    state.phase = "idle";
    state.slowmoTimer = 0;
    state.elapsedTime = 0;
    state.targetDuration = duration;
    state.topK = topK;
    state.trackLength = trackLength;
    state.startOffsetX = BotRenderer.getViewWidth() < 600 ? 58 : 110;
    state.cameraX = 0;
    state.bots = createBots(names, baseSpeed);
    state.rankedBots = state.bots.slice();
    state.finishedBots = [];
    state.dnfCount = 0;

    // Pre-render Offscreen Canvas cache 1 lần cho toàn bộ bot
    BotRenderer.buildBotCaches(state.bots);

    clearTicker();
    hudTarget.textContent = `/ ${duration}s`;
    lbWinRule.textContent = `WIN: TOP ${topK}`;
    updateHUD();
    renderStaticFrame();
  }

  function startRace() {
    prepareRace();
    setupPanel.classList.add("is-hidden");
    resultModal.classList.add("is-hidden");

    // Tự thu gọn leaderboard trên màn hình điện thoại quá nhỏ để đường đua thoáng
    if (window.innerWidth <= 420) {
      hudLeaderboard.classList.add("is-collapsed");
    }

    state.phase = "running";
    hudUpdateAccumulator = 0;
    pushTicker(`🏁 Xuất phát! ${state.bots.length} bot tranh Top ${state.topK} (${state.targetDuration}s)`, "finish");
    startLoop();
  }

  function resetRace(openSetup) {
    resultModal.classList.add("is-hidden");
    if (openSetup) {
      setupPanel.classList.remove("is-hidden");
    }
    prepareRace();
  }

  function showResultModal() {
    const winners = state.finishedBots.slice(0, state.topK);
    resultTitle.textContent = `BẢNG VINH DANH TOP ${winners.length}`;
    resultSummary.textContent = `Tổng ${state.bots.length} bot • ${state.dnfCount} DNF • Thời gian: ${state.elapsedTime.toFixed(2)}s`;

    resultList.innerHTML = "";
    const fragment = document.createDocumentFragment();
    winners.forEach((bot, idx) => {
      const rank = idx + 1;
      const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
      const li = document.createElement("li");
      li.className = `result-row${rank === 1 ? " top-1" : ""}`;
      li.innerHTML = `
        <span class="result-rank">${medal}</span>
        <span class="result-color" style="background:${bot.color}"></span>
        <span class="result-name"></span>
        <span class="result-time">${bot.finishTime.toFixed(2)}s</span>
      `;
      li.querySelector(".result-name").textContent = bot.name;
      fragment.appendChild(li);
    });
    resultList.appendChild(fragment);

    resultModal.classList.remove("is-hidden");
  }

  function stepSimulation(dt) {
    const timeScale = state.phase === "slowmo" ? 0.25 : 1;
    const simDt = dt * timeScale;
    state.elapsedTime += simDt;

    const baseSpeed = state.trackLength / state.targetDuration;
    const launchRamp = clamp(state.elapsedTime / 1.8, 0.08, 1);
    let aliveCount = state.bots.length - state.dnfCount;

    const bots = state.bots;
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i];
      if (bot.status === "dnf") continue;

      if (bot.status === "finished") {
        bot.vx = Math.max(0, bot.vx - baseSpeed * 1.4 * simDt);
        bot.x += bot.vx * simDt;
        continue;
      }

      const progress = clamp(bot.x / state.trackLength, 0, 1);

      // 1. Stun 1.0s
      if (bot.stunTimer > 0) {
        bot.stunTimer -= simDt;
        bot.vx = 0;
        if (bot.stunTimer < 0) bot.stunTimer = 0;
        continue;
      }

      // 2. Random tốc độ mục tiêu mỗi 0.5–1.2s
      bot.nextDecisionTimer -= simDt;
      if (bot.nextDecisionTimer <= 0) {
        bot.nextDecisionTimer = randRange(0.5, 1.2);
        bot.targetSpeed = baseSpeed * randRange(0.75, 1.25);
      }

      // 3. Sự kiện ngẫu nhiên thời gian thực
      if (bot.boostTimer > 0) {
        bot.boostTimer -= simDt;
        if (bot.boostTimer <= 0) {
          bot.boostTimer = 0;
          bot.boostMultiplier = 1;
        }
      }

      if (bot.eventCooldown > 0) {
        bot.eventCooldown -= simDt;
      } else if (state.phase === "running" && state.elapsedTime > 1.8 && progress < 0.985) {
        const boostRate = 0.028;
        const lateFactor = progress > 0.6 ? Math.pow((progress - 0.6) / 0.4, 1.6) : 0;
        const stunRate = 0.008 + 0.03 * progress + 0.14 * lateFactor;
        const dnfRate = 0.002 + 0.012 * progress + 0.075 * lateFactor;

        const roll = Math.random();
        if (roll < boostRate * simDt) {
          bot.boostTimer = randRange(1.2, 1.5);
          bot.boostMultiplier = randRange(1.6, 1.8);
          bot.eventCooldown = randRange(2.2, 3.6);
          if (bot.rank <= 10 || Math.random() < 0.25) {
            pushTicker(`⚡ ${bot.name} bứt tốc thần tốc!`, "boost");
          }
        } else if (roll < (boostRate + stunRate) * simDt) {
          bot.stunTimer = 1.0;
          bot.vx = 0;
          bot.boostTimer = 0;
          bot.boostMultiplier = 1;
          bot.eventCooldown = randRange(2.4, 3.8);
          if (bot.rank <= 8 || Math.random() < 0.2) {
            pushTicker(`💫 ${bot.name} vấp ngã, choáng 1s!`, "stun");
          }
          continue;
        } else if (
          aliveCount > state.topK &&
          progress > 0.12 &&
          roll < (boostRate + stunRate + dnfRate) * simDt
        ) {
          bot.status = "dnf";
          bot.vx = 0;
          bot.boostTimer = 0;
          bot.stunTimer = 0;
          state.dnfCount += 1;
          aliveCount -= 1;
          if (bot.rank <= 12 || Math.random() < 0.35) {
            pushTicker(`🪨 ${bot.name} bị ném đá mất lượt!`, "dnf");
          }
          continue;
        }
      }

      // 4. Nội suy tốc độ mượt (lerp)
      const desiredSpeed = bot.targetSpeed * bot.boostMultiplier * launchRamp;
      const lerpRate = bot.vx < desiredSpeed ? 2.6 : 4.2;
      bot.vx += (desiredSpeed - bot.vx) * Math.min(1, lerpRate * simDt);

      // 5. Di chuyển
      bot.x += bot.vx * simDt;

      // 6. Cán đích
      if (bot.x >= state.trackLength) {
        bot.status = "finished";
        bot.finishTime = state.elapsedTime;
        state.finishedBots.push(bot);

        if (state.finishedBots.length <= state.topK) {
          pushTicker(
            `🏁 #${state.finishedBots.length} ${bot.name} cán đích (${bot.finishTime.toFixed(2)}s)!`,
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

    // Camera bám mượt theo Top 1 dùng cached viewWidth (0 layout reflow!)
    const leader = state.rankedBots[0];
    if (leader) {
      const vw = BotRenderer.getViewWidth();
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
        updateHUD();
        renderStaticFrame();
        stopLoop(); // Dừng vòng lặp 60 FPS khi đã kết thúc để tiết kiệm CPU/pin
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
      const bot = state.rankedBots[i];
      const pct = Math.min(100, Math.round((bot.x / state.trackLength) * 100));
      let statusText = `${pct}%`;
      if (bot.status === "finished") statusText = `🏁 ${bot.finishTime.toFixed(1)}s`;
      else if (bot.status === "dnf") statusText = "🪨 DNF";
      else if (bot.boostTimer > 0) statusText = `⚡ ${pct}%`;
      else if (bot.stunTimer > 0) statusText = `💫 ${pct}%`;

      row.li.classList.remove("is-hidden");
      row.dot.style.backgroundColor = bot.color;
      row.name.textContent = bot.name;
      row.status.textContent = statusText;
    }
  }

  // On-demand 60 FPS Loop (chỉ chạy khi đang đua hoặc slowmo)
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

    BotRenderer.renderFrame(ctx, state);

    if (state.phase === "running" || state.phase === "slowmo") {
      rafId = requestAnimationFrame(gameLoop);
    } else {
      rafId = null;
    }
  }

  // File Import Parser (.json & .csv)
  function handleFileImport(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "").trim();
      let parsed = [];

      try {
        if (file.name.toLowerCase().endsWith(".json")) {
          const data = JSON.parse(text);
          const arr = Array.isArray(data) ? data : Array.isArray(data.bots) ? data.bots : [];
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
          if (parsed.length > 2 && /^(id|name|bot|player|stt|ten)$/i.test(parsed[0])) {
            parsed.shift();
          }
        }
      } catch (err) {
        importStatus.textContent = "Lỗi đọc file! Vui lòng kiểm tra định dạng JSON/CSV.";
        return;
      }

      parsed = parsed.slice(0, 200);
      if (parsed.length < 2) {
        importStatus.textContent = "File cần có tối thiểu 2 bot hợp lệ.";
        return;
      }

      importedNames = parsed;
      inputBotCount.value = String(parsed.length);
      syncTopKBounds(parsed.length);
      importStatus.textContent = `Đã nạp ${parsed.length} bot từ "${file.name}".`;
      if (state.phase === "idle") prepareRace();
    };
    reader.readAsText(file, "UTF-8");
  }

  function handleResize() {
    const { dprChanged } = BotRenderer.syncViewport(canvas, ctx, hudTopEl);
    state.startOffsetX = BotRenderer.getViewWidth() < 600 ? 58 : 110;
    if (state.bots.length > 0 && (dprChanged || window.innerWidth <= 768)) {
      BotRenderer.buildBotCaches(state.bots);
    }
    renderStaticFrame();
  }

  // Event Listeners
  btnToggleLb.addEventListener("click", () => {
    hudLeaderboard.classList.toggle("is-collapsed");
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
          syncTopKBounds(manual.length);
        }
      } else if (idMode === "import" && importedNames.length >= 2) {
        inputBotCount.value = String(importedNames.length);
        syncTopKBounds(importedNames.length);
      }
      if (state.phase === "idle") prepareRace();
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = parseInt(btn.dataset.k, 10);
      inputTopK.value = String(k);
      syncTopKBounds(clamp(parseInt(inputBotCount.value, 10) || 80, 2, 200));
    });
  });

  inputTopK.addEventListener("input", () => {
    const botCount = clamp(parseInt(inputBotCount.value, 10) || 80, 2, 200);
    syncTopKBounds(botCount);
  });

  inputBotCount.addEventListener("input", () => {
    updatePrefixPreview();
    const count = clamp(parseInt(inputBotCount.value, 10) || 80, 2, 200);
    syncTopKBounds(count);
  });

  inputPrefix.addEventListener("input", updatePrefixPreview);

  inputManualList.addEventListener("input", () => {
    const manual = parseManualNames();
    manualCountHint.textContent = `${manual.length} dòng hợp lệ (tự động cập nhật tổng số bot)`;
    if (idMode === "manual" && manual.length >= 2) {
      inputBotCount.value = String(manual.length);
      syncTopKBounds(manual.length);
    }
  });

  inputFileImport.addEventListener("change", (e) => {
    handleFileImport(e.target.files[0]);
  });

  btnToggleSetup.addEventListener("click", () => {
    setupPanel.classList.toggle("is-hidden");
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
    inputBotCount.value = "80";
    inputDuration.value = "20";
    inputPrefix.value = "#";
    inputTopK.value = "3";
    inputManualList.value = "";
    manualCountHint.textContent = "0 dòng hợp lệ (tự động cập nhật tổng số bot)";
    importStatus.textContent = "Chưa nạp file nào (hỗ trợ mảng JSON hoặc cột CSV).";
    modeTabs.forEach((t) => t.classList.toggle("is-active", t.dataset.mode === "auto"));
    modePanes.forEach((p) => p.classList.toggle("is-active", p.dataset.pane === "auto"));
    updatePrefixPreview();
    syncTopKBounds(80);
    prepareRace();
  });

  btnResultReplay.addEventListener("click", startRace);
  btnResultSetup.addEventListener("click", () => resetRace(true));

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(handleResize, 100);
  });

  // Init
  initLeaderboardPool();
  BotRenderer.syncViewport(canvas, ctx, hudTopEl);
  updatePrefixPreview();
  prepareRace();
})();
