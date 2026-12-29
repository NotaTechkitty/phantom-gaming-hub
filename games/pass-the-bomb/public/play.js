(function () {
  const urlParams = new URLSearchParams(window.location.search);
  const initialRoom = (urlParams.get("room") || "").trim().toUpperCase();
  const devSeat = (urlParams.get("devSeat") || "").trim();

  const SPRITE_COLS = 5;
  const SPRITE_TILE = 220;
  const CANVAS_CSS_SIZE = 240;
  const BOMB_STAGES = {
    calm: { className: "stage-calm", frames: [0, 1, 2, 1, 3, 4, 3, 1], fps: 4.5 },
    nervous: { className: "stage-nervous", frames: [5, 6, 7, 6], fps: 6.5 },
    panic: { className: "stage-panic", frames: [7, 8, 9, 10, 9, 8], fps: 9 },
    critical: { className: "stage-critical", frames: [10, 11, 12, 13, 12, 13], fps: 12.5 },
    exploding: { className: "stage-exploding", frames: [14, 15, 16, 17, 18, 19], fps: 9 },
  };

  // DOM refs
  const topRoomIdPillEl = document.getElementById("topRoomIdPill");
  const playerSoundBtn = document.getElementById("playerSoundBtn");
  const helperBtn = document.getElementById("helperBtn");
  const helperModal = document.getElementById("helperModal");
  const closeHelperBtn = document.getElementById("closeHelperBtn");
  const okHelperBtn = document.getElementById("okHelperBtn");
  const quitMenuBtn = document.getElementById("quitMenuBtn");
  const quitModal = document.getElementById("quitModal");
  const cancelQuitBtn = document.getElementById("cancelQuitBtn");
  const confirmQuitBtn = document.getElementById("confirmQuitBtn");

  const joinScreenEl = document.getElementById("joinScreen");
  const joinFormEl = document.getElementById("joinForm");
  const joinRoomInputEl = document.getElementById("joinRoomInput");
  const joinNameInputEl = document.getElementById("joinNameInput");
  const joinPasswordFieldEl = document.getElementById("joinPasswordField");
  const joinPasswordInputEl = document.getElementById("joinPasswordInput");
  const joinErrorEl = document.getElementById("joinError");

  const lobbyScreenEl = document.getElementById("lobbyScreen");
  const lobbyAvatarEl = document.getElementById("lobbyAvatar");
  const lobbyPlayerLabelEl = document.getElementById("lobbyPlayerLabel");

  const playScreenEl = document.getElementById("playScreen");
  const playPlayerNameEl = document.getElementById("playPlayerName");
  const playScoreChipEl = document.getElementById("playScoreChip");
  const mobileBombStageEl = document.getElementById("mobileBombStage");
  const mobileBombCanvas = document.getElementById("mobileBombCanvas");
  const mobileBombCtx = mobileBombCanvas.getContext("2d");
  const riskWarningPopupEl = document.getElementById("riskWarningPopup");
  const mobileTimerChipEl = document.getElementById("mobileTimerChip");
  const holdTimeGroupEl = document.getElementById("holdTimeGroup");
  const mobileHoldTimeEl = document.getElementById("mobileHoldTime");
  const holdRateLineEl = document.getElementById("holdRateLine");
  const nextTargetBoxEl = document.getElementById("nextTargetBox");
  const nextTargetNameEl = document.getElementById("nextTargetName");
  const mobileEffectsListEl = document.getElementById("mobileEffectsList");
  const holdToPassBtn = document.getElementById("holdToPassBtn");
  const holdFillBarEl = document.getElementById("holdFillBar");
  const holdBtnTitleEl = document.getElementById("holdBtnTitle");
  const holdBtnSubEl = document.getElementById("holdBtnSub");
  const holdFeedbackEl = document.getElementById("holdFeedback");

  const formulaCardEl = document.getElementById("formulaCard");
  const currentRateBoxEl = document.getElementById("currentRateBox");
  const currentRateTextEl = document.getElementById("currentRateText");
  const scoreCalcLogEl = document.getElementById("scoreCalcLog");

  const gameOverScreenEl = document.getElementById("gameOverScreen");
  const gameOverPlayerNameEl = document.getElementById("gameOverPlayerName");

  const endgameScreenEl = document.getElementById("endgameScreen");
  const endWinnerNameEl = document.getElementById("endWinnerName");
  const endMyStatsEl = document.getElementById("endMyStats");
  const endRankingListEl = document.getElementById("endRankingList");

  const mobileConnBannerEl = document.getElementById("mobileConnBanner");

  function syncPlayerSoundBtn() {
    if (!window.BombAudio || !playerSoundBtn) return;
    const p = window.BombAudio.getPrefs();
    playerSoundBtn.textContent = p.muted ? "🔇" : "🔊";
    playerSoundBtn.classList.toggle("is-muted", p.muted);
  }
  syncPlayerSoundBtn();
  if (playerSoundBtn) {
    playerSoundBtn.addEventListener("click", () => {
      if (!window.BombAudio) return;
      const p = window.BombAudio.getPrefs();
      window.BombAudio.setMuted(!p.muted);
      syncPlayerSoundBtn();
    });
  }

  // Helper / Rulebook Modal
  helperBtn.addEventListener("click", () => helperModal.classList.remove("hidden"));
  closeHelperBtn.addEventListener("click", () => helperModal.classList.add("hidden"));
  okHelperBtn.addEventListener("click", () => helperModal.classList.add("hidden"));
  helperModal.addEventListener("click", (e) => {
    if (e.target === helperModal) helperModal.classList.add("hidden");
  });

  // Quit Confirmation Modal
  quitMenuBtn.addEventListener("click", () => quitModal.classList.remove("hidden"));
  cancelQuitBtn.addEventListener("click", () => quitModal.classList.add("hidden"));
  confirmQuitBtn.addEventListener("click", () => {
    intentionallyClosed = true;
    clearSession(roomCode);
    if (window.FreezeFX) window.FreezeFX.unfreeze(200);
    if (ws) ws.close();
    window.location.href = "/";
  });
  quitModal.addEventListener("click", (e) => {
    if (e.target === quitModal) quitModal.classList.add("hidden");
  });

  // Responsive How to score (open >= 900px, collapsed < 900px)
  let wasDesktop = window.innerWidth >= 900;
  function syncFormulaResponsive(force) {
    const isDesktop = window.innerWidth >= 900;
    if (isDesktop) {
      formulaCardEl.open = true;
    } else if (force || wasDesktop) {
      formulaCardEl.open = false;
    }
    wasDesktop = isDesktop;
  }
  syncFormulaResponsive(true);
  window.addEventListener("resize", () => syncFormulaResponsive(false));

  // Canvas DPR setup
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  mobileBombCanvas.width = CANVAS_CSS_SIZE * dpr;
  mobileBombCanvas.height = CANVAS_CSS_SIZE * dpr;
  mobileBombCtx.scale(dpr, dpr);

  const spriteImg = new Image();
  spriteImg.decoding = "async";
  let spriteReady = false;
  let activeStageKey = "calm";
  let stageFrameCursor = 0;
  let currentSpriteFrame = 0;
  let lastAnimTime = performance.now();
  let animAccumMs = 0;

  spriteImg.onload = () => {
    spriteReady = true;
    drawBombFrame(currentSpriteFrame);
  };
  spriteImg.src = "assets/bomb-sprites.webp";

  function drawBombFrame(frameIdx) {
    if (!spriteReady) return;
    const col = frameIdx % SPRITE_COLS;
    const row = Math.floor(frameIdx / SPRITE_COLS);
    mobileBombCtx.clearRect(0, 0, CANVAS_CSS_SIZE, CANVAS_CSS_SIZE);
    mobileBombCtx.drawImage(
      spriteImg,
      col * SPRITE_TILE,
      row * SPRITE_TILE,
      SPRITE_TILE,
      SPRITE_TILE,
      0,
      0,
      CANVAS_CSS_SIZE,
      CANVAS_CSS_SIZE
    );
  }

  // State
  let roomCode = initialRoom;
  let playerName = "";
  let roomPassword = "";
  let sessionToken = "";
  let roomRequiresPassword = false;
  let ws = null;
  let playerState = null;
  let serverTimeOffset = 0;
  let lastSnapshotServerNow = 0;
  let reconnectTimer = null;
  let intentionallyClosed = false;
  let wasFrozen = false;
  let lastPlayerAlive = true;
  let gameOverDelayTimer = null;
  let delayedFinishDone = false;
  let lastTickSoundAt = 0;
  let prevPlayPhase = "";
  let prevWarnBeep = false;
  let prevWasHolding = false;
  let victoryCelebrated = false;

  // Hold to Pass local state
  let isHoldingBtn = false;
  let localHoldStartMs = 0;
  let localRequiredHoldMs = 1400;
  let commitSentForThisHold = false;
  let activePointerId = null;
  let wakeLock = null;

  function storageKey(code) {
    return devSeat ? `ptb_session_${code}_seat_${devSeat}` : `ptb_session_${code}`;
  }

  function loadSession(code) {
    const key = storageKey(code);
    try {
      const fromSession = JSON.parse(sessionStorage.getItem(key) || "null");
      if (fromSession && fromSession.sessionToken) return fromSession;
    } catch {
      // ignore
    }
    return null;
  }

  function saveSession(code, data) {
    const key = storageKey(code);
    try {
      sessionStorage.setItem(key, JSON.stringify(data));
    } catch {
      // ignore
    }
  }

  function clearSession(code) {
    if (!code) return;
    const key = storageKey(code);
    try {
      sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  function serverNowEstimate() {
    return Date.now() + serverTimeOffset;
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {
      // ignore
    }
  }

  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator && document.visibilityState === "visible") {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => {
          wakeLock = null;
        });
      }
    } catch {
      // ignore
    }
  }

  function sendWs(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function showOnly(targetEl) {
    for (const el of [joinScreenEl, lobbyScreenEl, playScreenEl, gameOverScreenEl, endgameScreenEl]) {
      el.classList.toggle("hidden", el !== targetEl);
    }
  }

  function showFeedback(text) {
    if (!text) {
      holdFeedbackEl.textContent = "";
      holdFeedbackEl.classList.add("hidden");
      return;
    }
    holdFeedbackEl.textContent = text;
    holdFeedbackEl.classList.remove("hidden");
  }

  function cancelLocalHold(sendToServer) {
    if (!isHoldingBtn && !sendToServer) return;
    const wasHolding = isHoldingBtn;
    isHoldingBtn = false;
    activePointerId = null;
    commitSentForThisHold = false;
    holdToPassBtn.classList.remove("is-holding");
    holdFillBarEl.style.width = "0%";
    if (wasHolding && sendToServer) {
      sendWs({ type: "PASS_HOLD_CANCEL" });
    }
  }

  function syncFreezeOverlay(shouldFreeze) {
    if (!window.FreezeFX) return;
    if (shouldFreeze && !wasFrozen) {
      window.FreezeFX.freeze(800);
      if (window.BombAudio) window.BombAudio.playFreeze();
    } else if (!shouldFreeze && wasFrozen) {
      window.FreezeFX.unfreeze(600);
    }
    wasFrozen = shouldFreeze;
  }

  function renderEffectsChips(container, bomb, isHoldingMe, phase) {
    const chips = [];
    const nowEst = serverNowEstimate();

    if (phase === "paused") {
      chips.push({ cls: "effect-paused", text: "⏸ PAUSED" });
    }
    if (bomb) {
      if (bomb.timerHidden) {
        chips.push({ cls: "effect-hidden", text: "❓ HIDDEN TIMER" });
      }
      if (bomb.isSpeedUp && bomb.speedUpUntil) {
        const left = Math.max(0, Math.ceil((bomb.speedUpUntil - nowEst) / 1000));
        chips.push({ cls: "effect-speed", text: `⚡ SPEED 1.5× (${left}s)` });
      }
      if (bomb.isUnstable) {
        chips.push({ cls: "effect-unstable", text: "⚠️ UNSTABLE" });
      }
      if (isHoldingMe && bomb.isFrozen && bomb.freezeUntil) {
        const left = Math.max(0, Math.ceil((bomb.freezeUntil - nowEst) / 1000));
        chips.push({ cls: "effect-freeze", text: `❄️ FROZEN (${left}s)` });
      }
      if (isHoldingMe && bomb.unstableScoreLocked) {
        chips.push({ cls: "effect-unstable", text: "🔒 0 PTS" });
      }
    }

    if (chips.length === 0) {
      container.innerHTML = "";
      container.classList.add("is-empty");
      container.classList.remove("hidden");
      return;
    }

    container.classList.remove("hidden", "is-empty");
    container.innerHTML = chips
      .map((c) => `<span class="effect-chip ${c.cls}">${c.text}</span>`)
      .join("");
  }

  function renderRateAndLogs(bomb, scoreLogs) {
    const mult = typeof bomb.currentMultiplier === "number" ? bomb.currentMultiplier : 5;
    const isZero = mult === 0;
    const rateLabel = `1s = ${Number.isInteger(mult) ? mult : mult.toFixed(1)} pts`;

    currentRateBoxEl.classList.toggle("is-zero", isZero);
    currentRateTextEl.textContent = rateLabel;
    holdRateLineEl.classList.toggle("is-zero", isZero);
    holdRateLineEl.textContent = rateLabel;

    if (!scoreLogs || scoreLogs.length === 0) {
      scoreCalcLogEl.innerHTML = `<li class="empty-log">No passes scored yet</li>`;
    } else {
      scoreCalcLogEl.innerHTML = [...scoreLogs]
        .reverse()
        .map((entry) => `<li>${entry.text}</li>`)
        .join("");
    }
  }

  function connect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    intentionallyClosed = false;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams({
      role: "player",
      name: playerName,
      sessionToken: sessionToken || "",
    });
    if (roomPassword) {
      params.set("password", roomPassword);
    }
    const wsUrl = `${proto}//${window.location.host}/ws/room/${roomCode}?${params.toString()}`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      mobileConnBannerEl.classList.add("hidden");
      joinErrorEl.classList.add("hidden");
      requestWakeLock();
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (typeof msg.serverNow === "number") {
        serverTimeOffset = msg.serverNow - Date.now();
        lastSnapshotServerNow = msg.serverNow;
      }

      if (msg.type === "FULL_STATE" && msg.role === "player") {
        playerState = msg.state;
        if (msg.sessionToken) {
          sessionToken = msg.sessionToken;
          saveSession(roomCode, {
            sessionToken,
            playerName,
            playerId: msg.state?.me?.id ?? null,
            roomCode,
          });
        }
        if (msg.receivedBomb) {
          vibrate([70, 40, 70]);
          showFeedback("");
          if (window.BombAudio) window.BombAudio.playReceiveBomb();
        }
        renderPlayerState();
      } else if (msg.type === "DELTA" && msg.playerState) {
        playerState = msg.playerState;
        if (msg.receivedBomb) {
          vibrate([70, 40, 70]);
          showFeedback("");
          if (window.BombAudio) window.BombAudio.playReceiveBomb();
        }
        if (msg.delta?.holdInterrupted && isHoldingBtn) {
          const info = msg.delta.holdInterrupted;
          localRequiredHoldMs = info.requiredHoldMs;
          const resetProgressMs = Math.round(localRequiredHoldMs * info.resetPct);
          localHoldStartMs = performance.now() - resetProgressMs;
          commitSentForThisHold = false;
          vibrate([50, 30, 90]);
          showFeedback("Hold bar slipped to 50% (score locked while recharging).");
          if (window.BombAudio) window.BombAudio.playUnstableSlip();
        }
        renderPlayerState();
      } else if (msg.type === "PASS_REJECTED") {
        showFeedback(msg.reason);
        cancelLocalHold(false);
      } else if (msg.type === "KICKED") {
        intentionallyClosed = true;
        clearSession(roomCode);
        syncFreezeOverlay(false);
        joinErrorEl.textContent = msg.reason;
        joinErrorEl.classList.remove("hidden");
        showOnly(joinScreenEl);
      } else if (msg.type === "ROOM_CLOSED") {
        intentionallyClosed = true;
        cancelLocalHold(false);
        syncFreezeOverlay(false);
        clearSession(roomCode);
        window.location.href = "/?closed=1";
        return;
      } else if (msg.type === "ERROR") {
        if (msg.code === "PASSWORD_REQUIRED" || msg.code === "WRONG_PASSWORD") {
          intentionallyClosed = true;
          roomRequiresPassword = true;
          joinPasswordFieldEl.classList.remove("hidden");
          joinPasswordInputEl.required = true;
          joinPasswordInputEl.focus();
          showOnly(joinScreenEl);
        }
        joinErrorEl.textContent = msg.message;
        joinErrorEl.classList.remove("hidden");
      }
    };

    ws.onclose = (event) => {
      cancelLocalHold(false);
      if (event && event.code === 4005) {
        intentionallyClosed = true;
        syncFreezeOverlay(false);
        clearSession(roomCode);
        window.location.href = "/?closed=1";
        return;
      }
      if (intentionallyClosed) return;
      mobileConnBannerEl.classList.remove("hidden");
      reconnectTimer = setTimeout(connect, 1500);
    };
  }

  function renderPlayerState() {
    if (!playerState) return;
    const me = playerState.me;

    if (me) {
      topRoomIdPillEl.textContent = `ROOM: ${playerState.roomCode} · ID: #${me.id}`;
      topRoomIdPillEl.classList.remove("hidden");
    }

    // Show non-blocking banner if Host disconnected and is in 60s reconnect grace period
    if (playerState.hostDisconnected && ws && ws.readyState === WebSocket.OPEN) {
      const deadline = playerState.hostReconnectDeadlineAt || 0;
      const secsLeft = Math.max(0, Math.ceil((deadline - serverNowEstimate()) / 1000));
      mobileConnBannerEl.textContent = secsLeft > 0
        ? `Waiting for Host to reconnect... (${secsLeft}s)`
        : "Waiting for Host to reconnect...";
      mobileConnBannerEl.classList.remove("hidden");
    } else if (ws && ws.readyState === WebSocket.OPEN) {
      mobileConnBannerEl.classList.add("hidden");
    }

    if (playerState.phase === "lobby") {
      if (window.BombAudio) window.BombAudio.stopBgm();
      prevPlayPhase = "lobby";
      prevWasHolding = false;
      prevWarnBeep = false;
      if (gameOverDelayTimer) {
        clearTimeout(gameOverDelayTimer);
        gameOverDelayTimer = null;
      }
      lastPlayerAlive = true;
      delayedFinishDone = false;
      victoryCelebrated = false;
      syncFreezeOverlay(false);
      showOnly(lobbyScreenEl);
      if (me) {
        lobbyAvatarEl.textContent = me.name.slice(0, 1);
        lobbyAvatarEl.style.background = me.avatarBg;
        lobbyPlayerLabelEl.textContent = `#${me.id} ${me.name}`;
      }
      cancelLocalHold(false);
      return;
    }

    if (playerState.phase === "finished" && playerState.endgameSummary) {
      const sum = playerState.endgameSummary;
      const expLog = Array.isArray(sum.explosionLog) ? sum.explosionLog : [];
      const lastExp = expLog.length > 0 ? expLog[expLog.length - 1] : null;
      const wasLastExploded = Boolean(
        me && !me.alive && (lastPlayerAlive || (lastExp && lastExp.playerId === me.id))
      );

      // Show the Game Over artwork for 2s before revealing final ranking to the last exploded player
      if (wasLastExploded && !delayedFinishDone) {
        syncFreezeOverlay(false);
        showOnly(gameOverScreenEl);
        cancelLocalHold(false);
        gameOverPlayerNameEl.textContent = `#${me.id} ${me.name}`;
        if (!gameOverDelayTimer) {
          gameOverDelayTimer = setTimeout(() => {
            gameOverDelayTimer = null;
            delayedFinishDone = true;
            lastPlayerAlive = false;
            renderPlayerState();
          }, 2000);
        }
        return;
      }

      syncFreezeOverlay(false);
      showOnly(endgameScreenEl);
      cancelLocalHold(false);
      if (!victoryCelebrated) {
        victoryCelebrated = true;
        if (window.BombAudio) {
          window.BombAudio.stopBgm();
          window.BombAudio.playVictory();
          window.BombAudio.launchWinConfetti();
        }
      }
      endWinnerNameEl.textContent = sum.winner
        ? `#${sum.winner.id} ${sum.winner.name} (${sum.winner.score.toFixed(1)} pts)`
        : "Game Over";
      if (me) {
        endMyStatsEl.textContent = `You: ${me.score.toFixed(1)} pts · ${me.totalHoldSec.toFixed(1)}s · ${me.alive ? "SURVIVED" : "OUT"}`;
      }
      const combined = [...sum.survivors, ...sum.eliminated];
      endRankingListEl.innerHTML = combined
        .map(
          (p, i) => `
        <li class="score-row ${me && p.id === me.id ? "me" : ""} ${!p.alive ? "out" : ""}">
          <span>${p.alive ? `#${i + 1}` : "OUT"} #${p.id} ${p.name}</span>
          <span>${p.score.toFixed(1)} pts</span>
        </li>`
        )
        .join("");
      return;
    }

    const bomb = playerState.bombs[0];
    const showTimer = Boolean(playerState.showTimer);

    if (me && me.alive && me.role === "player") {
      lastPlayerAlive = true;
    }

    // Game Over artwork screen when eliminated or late-join
    if (!me || me.role === "spectator" || !me.alive) {
      if (me && !me.alive && lastPlayerAlive) {
        lastPlayerAlive = false;
        if (window.BombAudio) window.BombAudio.playBoom();
      }
      if (window.BombAudio) window.BombAudio.stopBgm();
      syncFreezeOverlay(false);
      showOnly(gameOverScreenEl);
      cancelLocalHold(false);
      gameOverPlayerNameEl.textContent = me ? `#${me.id} ${me.name}` : "GAME OVER";
      return;
    }

    // Active Player Screen
    showOnly(playScreenEl);
    playPlayerNameEl.textContent = `#${me.id} ${me.name}`;
    playScoreChipEl.textContent = `${me.score.toFixed(1)} pts`;

    if (!bomb) return;

    const shouldFreezeFx = Boolean(
      playerState.isHolding && bomb.isFrozen && playerState.phase === "playing"
    );
    syncFreezeOverlay(shouldFreezeFx);

    mobileTimerChipEl.classList.toggle("hidden-setting", !showTimer);
    mobileTimerChipEl.classList.toggle("timer-mystery", bomb.timerHidden);
    renderEffectsChips(mobileEffectsListEl, bomb, playerState.isHolding, playerState.phase);
    renderRateAndLogs(bomb, playerState.scoreLogs);

    if (window.BombAudio) {
      if (playerState.phase === "playing") {
        window.BombAudio.startBgm();
      } else {
        window.BombAudio.stopBgm();
      }
      if (prevWasHolding && !playerState.isHolding && playerState.phase === "playing" && me.alive) {
        window.BombAudio.playPassSuccess();
      }
      prevWasHolding = Boolean(playerState.isHolding);
      prevPlayPhase = playerState.phase;
    }

    if (playerState.isHolding) {
      mobileBombStageEl.classList.remove("is-static");
      localRequiredHoldMs = bomb.requiredHoldMs || 1400;
      holdTimeGroupEl.classList.remove("hidden");
      nextTargetBoxEl.classList.remove("hidden");
      holdToPassBtn.classList.remove("hidden");

      // Always show next player in ring list regardless of random drop effect
      if (bomb.nextTarget && !bomb.nextTarget.isRandom) {
        nextTargetNameEl.textContent = `#${bomb.nextTarget.id} ${bomb.nextTarget.name}`;
      } else {
        nextTargetNameEl.textContent = "—";
      }

      const locked = bomb.isFrozen || playerState.phase !== "playing";
      holdToPassBtn.disabled = locked;
      if (bomb.isFrozen) {
        cancelLocalHold(false);
        holdBtnTitleEl.textContent = "❄️ FROZEN";
        const left = bomb.freezeUntil
          ? Math.max(0, Math.ceil((bomb.freezeUntil - serverNowEstimate()) / 1000))
          : 0;
        holdBtnSubEl.textContent = `Locked for ${left}s`;
      } else if (playerState.phase === "paused") {
        cancelLocalHold(false);
        holdBtnTitleEl.textContent = "⏸ PAUSED";
        holdBtnSubEl.textContent = "Waiting for host";
      } else {
        holdBtnTitleEl.textContent = "HOLD TO PASS";
        holdBtnSubEl.textContent = "Hold to pass";
      }
    } else {
      cancelLocalHold(false);
      showFeedback("");
      riskWarningPopupEl.classList.add("hidden");
      mobileBombStageEl.classList.add("is-static");
      drawBombFrame(0);
      holdTimeGroupEl.classList.add("hidden");
      nextTargetBoxEl.classList.add("hidden");
      holdToPassBtn.classList.add("hidden");
    }
  }

  function tickLoop(now) {
    const dtMs = Math.min(100, now - lastAnimTime);
    lastAnimTime = now;

    if (playerState && playerState.bombs.length > 0 && playerState.phase !== "lobby") {
      const bomb = playerState.bombs[0];
      const elapsedSec =
        playerState.phase === "playing"
          ? Math.max(0, (serverNowEstimate() - lastSnapshotServerNow) / 1000)
          : 0;
      const drainRate = bomb.isSpeedUp ? 1.5 : 1.0;

      if (bomb.timerHidden) {
        mobileTimerChipEl.textContent = "??:??";
      } else if (bomb.remainingSec !== null) {
        mobileTimerChipEl.textContent = fmtMMSS(Math.max(0, bomb.remainingSec - elapsedSec * drainRate));
      }

      if (window.BombAudio) {
      if (playerState.phase === "playing") {
        window.BombAudio.startBgm();
      } else {
        window.BombAudio.stopBgm();
      }
      if (prevWasHolding && !playerState.isHolding && playerState.phase === "playing" && me.alive) {
        window.BombAudio.playPassSuccess();
      }
      prevWasHolding = Boolean(playerState.isHolding);
      prevPlayPhase = playerState.phase;
    }

    if (playerState.isHolding) {
        const estHold =
          playerState.phase === "playing" && !bomb.isFrozen && !bomb.isDisconnectGrace
            ? bomb.effectiveHoldSec + elapsedSec
            : bomb.effectiveHoldSec;
        mobileHoldTimeEl.textContent = `HOLD TIME: ${estHold.toFixed(1)}s`;
        mobileHoldTimeEl.classList.remove("hold-normal", "hold-warn", "hold-danger");
        if (estHold >= bomb.warnRedSec) {
          mobileHoldTimeEl.classList.add("hold-danger");
        } else if (estHold >= bomb.warnYellowSec) {
          mobileHoldTimeEl.classList.add("hold-warn");
        } else {
          mobileHoldTimeEl.classList.add("hold-normal");
        }

        // Non-blocking blinking warning popup when exceeding effect-roll threshold
        const showRisk =
          playerState.phase === "playing" &&
          !bomb.isFrozen &&
          (estHold >= bomb.warnYellowSec || bomb.riskZone === "unstable");
        if (showRisk) {
          riskWarningPopupEl.textContent =
            estHold >= bomb.warnRedSec || bomb.riskZone === "unstable"
              ? "🚨 HIGH RISK! PASS NOW!"
              : "⚠️ RISK ZONE! PASS NOW!";
          riskWarningPopupEl.classList.remove("hidden");
        } else {
          riskWarningPopupEl.classList.add("hidden");
        }

        let stageKey = "calm";
        if (playerState.phase === "finished" || playerState.phase === "intermission") {
          stageKey = "exploding";
        } else if (bomb.riskZone === "unstable") {
          stageKey = "critical";
        } else if (bomb.riskZone === "hidden") {
          stageKey = "panic";
        } else if (estHold >= bomb.warnYellowSec) {
          stageKey = "nervous";
        }

        if (stageKey !== activeStageKey) {
          activeStageKey = stageKey;
          stageFrameCursor = 0;
          animAccumMs = 0;
          mobileBombStageEl.classList.remove(
            "stage-calm",
            "stage-nervous",
            "stage-panic",
            "stage-critical",
            "stage-exploding"
          );
          mobileBombStageEl.classList.add(BOMB_STAGES[stageKey].className);
          if (window.BombAudio) window.BombAudio.setBgmStage(stageKey);
        }

        if (playerState.phase === "playing" && window.BombAudio) {
          const tickInterval =
            activeStageKey === "critical" ? 260 :
            activeStageKey === "panic" ? 420 :
            activeStageKey === "nervous" ? 650 : 950;
          if (now - lastTickSoundAt >= tickInterval) {
            lastTickSoundAt = now;
            window.BombAudio.playTick(activeStageKey);
          }
          const isWarnNow = estHold >= bomb.warnRedSec;
          if (isWarnNow && !prevWarnBeep) window.BombAudio.playWarnBeep();
          prevWarnBeep = isWarnNow;
        } else {
          prevWarnBeep = false;
        }
        mobileBombStageEl.classList.toggle("is-paused", playerState.phase === "paused");

        const stage = BOMB_STAGES[activeStageKey];
        const shouldAnimate = playerState.phase === "playing" || playerState.phase === "intermission";
        if (shouldAnimate && spriteReady) {
          animAccumMs += dtMs;
          const interval = 1000 / stage.fps;
          if (animAccumMs >= interval) {
            const steps = Math.floor(animAccumMs / interval);
            animAccumMs -= steps * interval;
            if (activeStageKey === "exploding") {
              stageFrameCursor = Math.min(stage.frames.length - 1, stageFrameCursor + steps);
            } else {
              stageFrameCursor = (stageFrameCursor + steps) % stage.frames.length;
            }
            currentSpriteFrame = stage.frames[stageFrameCursor];
            drawBombFrame(currentSpriteFrame);
          }
        }
      }

      if (isHoldingBtn && !holdToPassBtn.disabled) {
        const heldMs = performance.now() - localHoldStartMs;
        const pct = Math.max(0, Math.min(100, (heldMs / localRequiredHoldMs) * 100));
        holdFillBarEl.style.width = `${pct}%`;
        if (heldMs >= localRequiredHoldMs && !commitSentForThisHold) {
          commitSentForThisHold = true;
          sendWs({ type: "PASS_COMMIT" });
        }
      }
    }

    requestAnimationFrame(tickLoop);
  }

  // Hold to Pass pointer events
  holdToPassBtn.addEventListener("pointerdown", (e) => {
    if (holdToPassBtn.disabled || !playerState?.isHolding || playerState.phase !== "playing") return;
    e.preventDefault();
    activePointerId = e.pointerId;
    try {
      holdToPassBtn.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    isHoldingBtn = true;
    commitSentForThisHold = false;
    localHoldStartMs = performance.now();
    holdToPassBtn.classList.add("is-holding");
    showFeedback("");
    if (window.BombAudio) window.BombAudio.playHoldStart();
    sendWs({ type: "PASS_HOLD_START" });
  });

  const endHoldHandler = (e) => {
    if (!isHoldingBtn) return;
    if (e.pointerId !== undefined && activePointerId !== null && e.pointerId !== activePointerId) {
      return;
    }
    if (!commitSentForThisHold) {
      if (window.BombAudio) window.BombAudio.playHoldCancel();
      cancelLocalHold(true);
    } else {
      isHoldingBtn = false;
      activePointerId = null;
      holdToPassBtn.classList.remove("is-holding");
    }
  };

  holdToPassBtn.addEventListener("pointerup", endHoldHandler);
  holdToPassBtn.addEventListener("pointercancel", () => cancelLocalHold(true));
  window.addEventListener("blur", () => cancelLocalHold(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      cancelLocalHold(true);
    } else {
      requestWakeLock();
    }
  });

  async function checkRoomPasswordRequirement(code) {
    const cleaned = (code || "").trim().toUpperCase();
    if (!cleaned) {
      roomRequiresPassword = false;
      joinPasswordFieldEl.classList.add("hidden");
      joinPasswordInputEl.required = false;
      return false;
    }
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleaned)}/info`);
      if (!res.ok) {
        roomRequiresPassword = false;
        joinPasswordFieldEl.classList.add("hidden");
        joinPasswordInputEl.required = false;
        return false;
      }
      const info = await res.json();
      roomRequiresPassword = Boolean(info.hasPassword);
      joinPasswordFieldEl.classList.toggle("hidden", !roomRequiresPassword);
      joinPasswordInputEl.required = roomRequiresPassword;
      return roomRequiresPassword;
    } catch {
      return false;
    }
  }

  if (initialRoom) {
    joinRoomInputEl.value = initialRoom;
    checkRoomPasswordRequirement(initialRoom);
  }

  joinRoomInputEl.addEventListener("change", () => {
    checkRoomPasswordRequirement(joinRoomInputEl.value);
  });

  joinFormEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rawCode = joinRoomInputEl.value.trim().toUpperCase();
    const name = joinNameInputEl.value.trim().slice(0, 16);
    if (!name) return;
    roomCode = rawCode || "ROOM01";
    playerName = name;
    joinErrorEl.classList.add("hidden");

    const needsPwd = await checkRoomPasswordRequirement(roomCode);
    roomPassword = joinPasswordInputEl.value.trim();
    if (needsPwd && !roomPassword) {
      joinErrorEl.textContent = "Please enter the room password.";
      joinErrorEl.classList.remove("hidden");
      joinPasswordInputEl.focus();
      return;
    }

    const saved = loadSession(roomCode);
    sessionToken = saved?.sessionToken || "";
    saveSession(roomCode, { sessionToken, playerName, roomCode });
    connect();
  });

  if (roomCode) {
    const saved = loadSession(roomCode);
    if (saved && saved.sessionToken && saved.playerName) {
      playerName = saved.playerName;
      sessionToken = saved.sessionToken;
      connect();
    }
  }

  requestAnimationFrame(tickLoop);
})();
