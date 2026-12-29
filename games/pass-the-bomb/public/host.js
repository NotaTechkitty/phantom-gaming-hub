(function () {
  const HOST_SESSION_KEY = "ptb_host_session_v2";
  const SPRITE_COLS = 5;
  const SPRITE_TILE = 220;
  const CANVAS_CSS_SIZE = 320;

  const BOMB_STAGES = {
    calm: { className: "stage-calm", frames: [0, 1, 2, 1, 3, 4, 3, 1], fps: 4.5 },
    nervous: { className: "stage-nervous", frames: [5, 6, 7, 6], fps: 6.5 },
    panic: { className: "stage-panic", frames: [7, 8, 9, 10, 9, 8], fps: 9 },
    critical: { className: "stage-critical", frames: [10, 11, 12, 13, 12, 13], fps: 12.5 },
    exploding: { className: "stage-exploding", frames: [14, 15, 16, 17, 18, 19], fps: 9 },
  };

  // DOM refs
  const roomCodeEl = document.getElementById("roomCode");
  const aliveStatsEl = document.getElementById("aliveStats");
  const roundLabelEl = document.getElementById("roundLabel");
  const joinUrlTextEl = document.getElementById("joinUrlText");
  const qrCopyBtn = document.getElementById("qrCopyBtn");

  const pauseResumeBtn = document.getElementById("pauseResumeBtn");
  const finishMatchBtn = document.getElementById("finishMatchBtn");
  const hostMenuBtn = document.getElementById("hostMenuBtn");
  const hostMenuPanel = document.getElementById("hostMenuPanel");
  const closeHostMenuBtn = document.getElementById("closeHostMenuBtn");
  const menuShowTimerCheckbox = document.getElementById("menuShowTimerCheckbox");
  const menuBgmCheckbox = document.getElementById("menuBgmCheckbox");
  const hostVolumeRange = document.getElementById("hostVolumeRange");
  const hostSoundBtn = document.getElementById("hostSoundBtn");
  const menuBackLobbyBtn = document.getElementById("menuBackLobbyBtn");

  const startMatchBtn = document.getElementById("startMatchBtn");
  const lobbySettingsBtn = document.getElementById("lobbySettingsBtn");
  const closeLobbyCardBtn = document.getElementById("closeLobbyCardBtn");
  const copyJoinBtn = document.getElementById("copyJoinBtn");
  const hostQuitBtn = document.getElementById("hostQuitBtn");

  const hostQuitModal = document.getElementById("hostQuitModal");
  const cancelHostQuitBtn = document.getElementById("cancelHostQuitBtn");
  const confirmHostQuitBtn = document.getElementById("confirmHostQuitBtn");

  const qrZoomModal = document.getElementById("qrZoomModal");
  const qrZoomRoomCodeEl = document.getElementById("qrZoomRoomCode");
  const qrZoomSvgEl = document.getElementById("qrZoomSvg");
  const qrZoomMetaEl = document.getElementById("qrZoomMeta");
  const closeQrZoomBtn = document.getElementById("closeQrZoomBtn");

  const playersListCountEl = document.getElementById("playersListCount");
  const playersLayerEl = document.getElementById("playersLayer");
  const effectsListEl = document.getElementById("effectsList");
  const logListEl = document.getElementById("logList");

  const lobbyCardEl = document.getElementById("lobbyCard");
  const lobbySecurityBadgeEl = document.getElementById("lobbySecurityBadge");
  const lobbyMaxPlayersLabelEl = document.getElementById("lobbyMaxPlayersLabel");
  const lobbyStatusHintEl = document.getElementById("lobbyStatusHint");
  const cfgRoundsEl = document.getElementById("cfgRounds");
  const cfgIntermissionEl = document.getElementById("cfgIntermission");
  const cfgMinPlayersEl = document.getElementById("cfgMinPlayers");
  const cfgRoundSecOverrideEl = document.getElementById("cfgRoundSecOverride");
  const cfgShowTimerEl = document.getElementById("cfgShowTimer");

  const centerPlayWrapEl = document.getElementById("centerPlayWrap");
  const centerHolderAvatarEl = document.getElementById("centerHolderAvatar");
  const centerHolderNameEl = document.getElementById("centerHolderName");
  const centerHolderTimeEl = document.getElementById("centerHolderTime");
  const centerNextPillEl = document.getElementById("centerNextPill");
  const centerNextNameEl = document.getElementById("centerNextName");
  const centerSkeletonEl = document.getElementById("centerSkeleton");
  const bombCanvas = document.getElementById("bombCanvas");
  const bombCtx = bombCanvas.getContext("2d");
  const bombTimerWrapEl = document.getElementById("bombTimerWrap");
  const explosionTimerEl = document.getElementById("explosionTimer");
  const centerPhaseBannerEl = document.getElementById("centerPhaseBanner");

  const connToastEl = document.getElementById("connToast");
  const resultModalEl = document.getElementById("resultModal");
  const closeResultBtn = document.getElementById("closeResultBtn");
  const dismissResultBtn = document.getElementById("dismissResultBtn");
  const newMatchBtn = document.getElementById("newMatchBtn");
  const winnerLabelEl = document.getElementById("winnerLabel");
  const winnerNameEl = document.getElementById("winnerName");
  const winnerMetaEl = document.getElementById("winnerMeta");
  const avgGroupHoldValEl = document.getElementById("avgGroupHoldVal");
  const roundsPlayedValEl = document.getElementById("roundsPlayedVal");
  const resultRankingListEl = document.getElementById("resultRankingList");
  const eliminatedWrapEl = document.getElementById("eliminatedWrap");
  const eliminatedListEl = document.getElementById("eliminatedList");
  const explosionLogListEl = document.getElementById("explosionLogList");

  // State
  let roomCode = "";
  let hostToken = "";
  let ws = null;
  let serverTimeOffset = 0;
  let lastSnapshotServerNow = 0;
  let hostState = null;
  let reconnectTimer = null;
  let hostClosingRoom = false;
  let lobbySetupOverlayOpen = false;
  let bannerText = "";
  let bannerUntil = 0;
  let modalDismissedForFinished = false;

  // Sprite Canvas setup
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  bombCanvas.width = CANVAS_CSS_SIZE * dpr;
  bombCanvas.height = CANVAS_CSS_SIZE * dpr;
  bombCtx.scale(dpr, dpr);

  const spriteImg = new Image();
  spriteImg.decoding = "async";
  let spriteReady = false;
  spriteImg.onload = () => {
    spriteReady = true;
    drawBombFrame(currentSpriteFrame);
  };
  spriteImg.src = "assets/bomb-sprites.webp";

  let activeStageKey = "calm";
  let stageFrameCursor = 0;
  let currentSpriteFrame = 0;
  let lastAnimTime = performance.now();
  let animAccumMs = 0;
  let lastTickSoundAt = 0;
  let prevHostPhase = "";
  let prevHolderId = null;
  let prevFrozen = false;
  let prevSpeedUp = false;
  let confettiPlayedForMatch = false;

  function serverNowEstimate() {
    return Date.now() + serverTimeOffset;
  }

  function joinUrl() {
    return `${window.location.origin}/play?room=${roomCode}`;
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function drawBombFrame(frameIdx) {
    if (!spriteReady) return;
    const col = frameIdx % SPRITE_COLS;
    const row = Math.floor(frameIdx / SPRITE_COLS);
    bombCtx.clearRect(0, 0, CANVAS_CSS_SIZE, CANVAS_CSS_SIZE);
    bombCtx.drawImage(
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

  function sendWs(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function clearHostSession() {
    try {
      localStorage.removeItem(HOST_SESSION_KEY);
    } catch {
      // ignore
    }
  }

  async function ensureRoomSession() {
    const urlParams = new URLSearchParams(window.location.search);
    const urlRoom = (urlParams.get("room") || "").trim().toUpperCase();
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem(HOST_SESSION_KEY) || "null");
    } catch {
      stored = null;
    }

    if (urlRoom) {
      if (stored && stored.roomCode === urlRoom && stored.hostToken) {
        roomCode = stored.roomCode;
        hostToken = stored.hostToken;
        return true;
      }
      // URL specifies a room without a matching local hostToken -> do not hijack/recreate
      clearHostSession();
      window.location.href = "/?closed=1";
      return false;
    }

    if (stored && stored.roomCode && stored.hostToken) {
      const check = await fetch(`/api/rooms/${encodeURIComponent(stored.roomCode)}/info`).catch(() => null);
      if (check && check.ok) {
        roomCode = stored.roomCode;
        hostToken = stored.hostToken;
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("room", roomCode);
        window.history.replaceState({}, "", nextUrl.toString());
        return true;
      }
      clearHostSession();
    }

    const res = await fetch("/api/rooms", { method: "POST" });
    const data = await res.json();
    roomCode = data.roomCode;
    hostToken = data.hostToken;
    try {
      localStorage.setItem(HOST_SESSION_KEY, JSON.stringify({ roomCode, hostToken }));
    } catch {
      // ignore
    }
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("room", roomCode);
    window.history.replaceState({}, "", nextUrl.toString());
    return true;
  }

  function updateQrDisplay() {
    const url = joinUrl();
    roomCodeEl.textContent = roomCode;
    joinUrlTextEl.textContent = `Scan to Join • ${window.location.host}/play?room=${roomCode}`;
    if (typeof window.renderQrSvg === "function") {
      qrCopyBtn.innerHTML = window.renderQrSvg(url);
    }
  }

  function connectWebSocket() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws/room/${roomCode}?role=host&hostToken=${encodeURIComponent(hostToken)}`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      connToastEl.classList.add("hidden");
      if (roomCode && hostToken) {
        sendWs({ type: "HOST_RECONNECT", roomCode, hostToken });
      }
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

      if (msg.type === "FULL_STATE" && msg.role === "host") {
        hostState = msg.state;
        if (hostState.phase !== "finished") {
          modalDismissedForFinished = false;
        }
        renderHostState();
      } else if (msg.type === "DELTA" && msg.hostState) {
        hostState = msg.hostState;
        if (msg.delta?.eventBanner) {
          bannerText = msg.delta.eventBanner;
          bannerUntil = Date.now() + 2600;
        }
        renderHostState();
      } else if (msg.type === "ROOM_CLOSED") {
        hostClosingRoom = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        clearHostSession();
        window.location.href = "/?closed=1";
        return;
      } else if (msg.type === "ERROR") {
        if (msg.code === "INVALID_HOST_TOKEN") {
          hostClosingRoom = true;
          if (reconnectTimer) clearTimeout(reconnectTimer);
          clearHostSession();
          window.location.href = "/";
          return;
        }
        bannerText = msg.message;
        bannerUntil = Date.now() + 3000;
        renderBanner();
      }
    };

    ws.onclose = (event) => {
      if (hostClosingRoom || event.code === 4005) return;
      connToastEl.classList.remove("hidden");
      reconnectTimer = setTimeout(connectWebSocket, 1500);
    };
  }

  function renderBanner() {
    if (!hostState) return;
    if (hostState.phase === "paused") {
      centerPhaseBannerEl.textContent = "⏸️ GAME PAUSED — Click Resume to continue";
      centerPhaseBannerEl.classList.remove("hidden");
      return;
    }
    if (hostState.phase === "intermission" && hostState.roundStartAt) {
      const left = Math.max(0, Math.ceil((hostState.roundStartAt - serverNowEstimate()) / 1000));
      centerPhaseBannerEl.textContent = `⏳ Next round (${hostState.currentRound}/${hostState.totalRounds}) in ${left}s...`;
      centerPhaseBannerEl.classList.remove("hidden");
      return;
    }
    if (bannerText && Date.now() < bannerUntil) {
      centerPhaseBannerEl.textContent = bannerText;
      centerPhaseBannerEl.classList.remove("hidden");
      return;
    }
    centerPhaseBannerEl.classList.add("hidden");
  }

  function renderHostState() {
    if (!hostState) return;
    const isLobby = hostState.phase === "lobby";
    const isFinished = hostState.phase === "finished";
    const isPaused = hostState.phase === "paused";
    const inMatch = !isLobby;

    aliveStatsEl.textContent = `${hostState.aliveCount} / ${hostState.totalPlayers}`;
    playersListCountEl.textContent = `${hostState.aliveCount} / ${hostState.totalPlayers}`;
    roundLabelEl.textContent = isLobby
      ? "LOBBY"
      : isFinished
      ? "FINISHED"
      : `ROUND ${hostState.currentRound} / ${hostState.totalRounds}`;

    // Controls visibility: Lobby Setup button is always present (disabled while open in Lobby; read-only overlay during match)
    startMatchBtn.hidden = !isLobby;
    lobbySettingsBtn.hidden = false;
    copyJoinBtn.hidden = !isLobby;
    pauseResumeBtn.hidden = !inMatch || isFinished;
    finishMatchBtn.hidden = !inMatch || isFinished;
    hostMenuBtn.hidden = !inMatch;

    if (isLobby) {
      lobbySetupOverlayOpen = false;
      hostMenuPanel.classList.add("hidden");
      hostMenuBtn.setAttribute("aria-expanded", "false");
    }

    const connectedActive = hostState.players.filter((p) => p.role === "player" && p.connected).length;
    // Host can start game even without reaching recommended minPlayers (requires >= 1 connected player)
    startMatchBtn.disabled = connectedActive < 1;
    pauseResumeBtn.textContent = isPaused ? "▶ Resume" : "⏸ Pause";
    pauseResumeBtn.classList.toggle("primary", true);

    // Sync unified Lobby Setup config fields
    const cfg = hostState.configSummary;
    if (document.activeElement !== cfgRoundsEl) cfgRoundsEl.value = cfg.rounds;
    if (document.activeElement !== cfgIntermissionEl) cfgIntermissionEl.value = cfg.intermissionSec;
    if (document.activeElement !== cfgMinPlayersEl) cfgMinPlayersEl.value = cfg.minPlayers;
    if (document.activeElement !== cfgRoundSecOverrideEl) {
      cfgRoundSecOverrideEl.value = cfg.roundSecOverride ?? "";
    }
    cfgShowTimerEl.checked = cfg.showTimer;
    if (lobbySecurityBadgeEl) {
      lobbySecurityBadgeEl.textContent = hostState.hasPassword ? "🔒 Password Protected" : "🔓 Open Room";
    }
    if (lobbyMaxPlayersLabelEl) {
      lobbyMaxPlayersLabelEl.textContent = cfg.maxPlayers;
    }

    // Lock config fields during active match (editable only in lobby or after finish/reset)
    const inputsLocked = !isLobby && !isFinished;
    for (const el of [cfgRoundsEl, cfgIntermissionEl, cfgMinPlayersEl, cfgRoundSecOverrideEl, cfgShowTimerEl]) {
      el.disabled = inputsLocked;
    }

    if (isLobby) {
      lobbyStatusHintEl.textContent =
        connectedActive >= cfg.minPlayers
          ? `✅ ${connectedActive} / ${cfg.maxPlayers} players ready. Click Start Match!`
          : connectedActive >= 1
          ? `⚡ ${connectedActive} / ${cfg.maxPlayers} connected (recommended min ${cfg.minPlayers} — you can Start Match anytime!).`
          : `Waiting for at least 1 player to join (0 / ${cfg.maxPlayers})...`;
    } else if (inputsLocked) {
      lobbyStatusHintEl.textContent = "🔒 Locked during active match. Finish the game to edit.";
    } else {
      lobbyStatusHintEl.textContent = "Match finished. Return to Lobby to edit and start a new match.";
    }
    menuShowTimerCheckbox.checked = hostState.showTimer;

    const showLobbyCard = isLobby || lobbySetupOverlayOpen;
    lobbyCardEl.classList.toggle("hidden", !showLobbyCard);
    lobbyCardEl.classList.toggle("is-readonly-overlay", !isLobby && lobbySetupOverlayOpen);
    closeLobbyCardBtn.classList.toggle("hidden", isLobby);
    // Lock Lobby Setup button while Lobby Setup is already shown in Lobby
    lobbySettingsBtn.disabled = isLobby && showLobbyCard;
    centerPlayWrapEl.classList.toggle("hidden", isLobby);

    // Left Players List (NO NEXT tags on Host!)
    playersLayerEl.innerHTML = "";
    for (const p of hostState.players) {
      const li = document.createElement("li");
      li.className =
        "player-row" +
        (p.isHolding ? " holding" : "") +
        (!p.alive && p.role === "player" ? " out" : "") +
        (!p.connected ? " offline" : "");

      let statusHtml = "";
      if (!p.connected) {
        statusHtml = `<span class="player-status offline-tag">OFF</span>`;
      } else if (p.role === "spectator") {
        statusHtml = `<span class="player-status spectator">${p.holdCount > 0 ? "OUT" : "SPEC"}</span>`;
      } else if (p.alive) {
        statusHtml = `<span class="player-status alive">${p.isHolding ? "💣 ALIVE" : "ALIVE"}</span>`;
      } else {
        statusHtml = `<span class="player-status out">OUT</span>`;
      }

      const kickHtml =
        !isFinished
          ? `<button type="button" class="kick-btn" data-kick-id="${p.id}" data-kick-name="${p.name}" title="Kick player to free seat">Kick</button>`
          : "";

      li.innerHTML = `
        <div class="player-row-left">
          <span class="player-row-avatar" style="background:${p.avatarBg}">${p.name.slice(0, 1)}</span>
          <div class="player-name-col">
            <div class="player-name-line">
              <span class="player-row-id">#${p.id}</span>
              <span class="player-row-name">${p.name}</span>
            </div>
            <span class="player-score-sub">${p.score.toFixed(2)} pts · ${p.totalHoldSec.toFixed(1)}s</span>
          </div>
        </div>
        <div class="player-row-right">
          ${statusHtml}
          ${kickHtml}
        </div>
      `;
      playersLayerEl.appendChild(li);
    }

    for (const btn of playersLayerEl.querySelectorAll(".kick-btn")) {
      btn.addEventListener("click", () => {
        const pid = Number(btn.getAttribute("data-kick-id"));
        const pname = btn.getAttribute("data-kick-name") || `#${pid}`;
        if (!window.confirm(`Kick #${pid} ${pname} and free their seat?`)) return;
        sendWs({ type: "HOST_KICK_PLAYER", playerId: pid });
      });
    }

    // Center Holder & Next Receiver
    const bomb = hostState.bombs[0];
    if (bomb) {
      centerHolderAvatarEl.textContent = (bomb.holderName || "?").slice(0, 1);
      centerHolderAvatarEl.style.background = bomb.holderAvatarBg;
      centerHolderNameEl.textContent = `#${bomb.holderId} ${bomb.holderName}`;
      bombTimerWrapEl.classList.toggle("hidden-setting", !hostState.showTimer);
      bombTimerWrapEl.classList.toggle("timer-mystery", bomb.timerHidden);
      if (bomb.nextTarget) {
        centerNextNameEl.textContent = `#${bomb.nextTarget.id} ${bomb.nextTarget.name}`;
        centerNextPillEl.classList.remove("hidden");
      } else {
        centerNextPillEl.classList.add("hidden");
      }
    } else {
      centerNextPillEl.classList.add("hidden");
    }

    // Audio cues & BGM state transitions
    if (window.BombAudio) {
      if (hostState.phase === "playing") {
        window.BombAudio.startBgm();
        if (bomb) {
          if (prevHolderId !== null && prevHolderId !== bomb.holderId && prevHostPhase === "playing") {
            window.BombAudio.playPassSuccess();
          }
          if (!prevFrozen && bomb.isFrozen) window.BombAudio.playFreeze();
          if (!prevSpeedUp && bomb.isSpeedUp) window.BombAudio.playSpeedUp();
          prevHolderId = bomb.holderId;
          prevFrozen = Boolean(bomb.isFrozen);
          prevSpeedUp = Boolean(bomb.isSpeedUp);
        }
      } else {
        window.BombAudio.stopBgm();
        if ((hostState.phase === "intermission" || hostState.phase === "finished") && prevHostPhase === "playing") {
          window.BombAudio.playBoom();
        }
        if (hostState.phase === "finished" && prevHostPhase !== "finished") {
          setTimeout(() => window.BombAudio && window.BombAudio.playVictory(), 550);
        }
        if (hostState.phase === "lobby") {
          prevHolderId = null;
          prevFrozen = false;
          prevSpeedUp = false;
        }
      }
      prevHostPhase = hostState.phase;
    }

    // Active Effects Panel
    const effects = [];
    const nowEst = serverNowEstimate();
    if (bomb) {
      if (bomb.timerHidden) {
        effects.push({
          cls: "effect-hidden",
          icon: "❓",
          title: "HIDDEN TIMER",
          desc: "Below 60% time — ?? : ??",
        });
      }
      if (bomb.isSpeedUp && bomb.speedUpUntil) {
        const left = Math.max(0, Math.ceil((bomb.speedUpUntil - nowEst) / 1000));
        effects.push({
          cls: "effect-speed",
          icon: "⚡",
          title: "BOMB SPEED UP!",
          desc: `1.5× drain — ${left}s left`,
        });
      }
      if (bomb.isFrozen && bomb.freezeUntil) {
        const left = Math.max(0, Math.ceil((bomb.freezeUntil - nowEst) / 1000));
        effects.push({
          cls: "effect-freeze",
          icon: "❄️",
          title: "HOLDER FREEZE",
          desc: `Locked & ×0 score — ${left}s left`,
        });
      }
      if (bomb.isUnstable) {
        effects.push({
          cls: "effect-unstable",
          icon: "⚠️",
          title: "UNSTABLE (< 20%)",
          desc: "Longer hold & bar interrupt chance",
        });
      }
      if (bomb.isDisconnectGrace && bomb.disconnectGraceAt) {
        const left = Math.max(0, Math.ceil((bomb.disconnectGraceAt - nowEst) / 1000));
        effects.push({
          cls: "effect-grace",
          icon: "📡",
          title: "DISCONNECT GRACE",
          desc: `Auto-pass in ${left}s`,
        });
      }
    }

    effectsListEl.innerHTML =
      effects.length === 0
        ? `<div class="effect-empty">No active global effects</div>`
        : effects
            .map(
              (ef) => `
          <div class="effect-item ${ef.cls}">
            <div class="effect-icon">${ef.icon}</div>
            <div>
              <div class="effect-title">${ef.title}</div>
              <div class="effect-desc">${ef.desc}</div>
            </div>
          </div>`
            )
            .join("");

    // Live Game Log
    logListEl.innerHTML = "";
    for (const entry of hostState.logs) {
      const li = document.createElement("li");
      li.textContent = entry.text;
      logListEl.appendChild(li);
    }

    renderBanner();

    if (isFinished && hostState.endgameSummary && !modalDismissedForFinished) {
      renderEndgameModal(hostState.endgameSummary);
      resultModalEl.classList.remove("hidden");
      if (!confettiPlayedForMatch) {
        confettiPlayedForMatch = true;
        if (window.BombAudio) window.BombAudio.launchWinConfetti();
      }
    } else if (!isFinished) {
      confettiPlayedForMatch = false;
      resultModalEl.classList.add("hidden");
    }
  }

  function renderEndgameModal(summary) {
    if (summary.winner) {
      winnerLabelEl.textContent = summary.endedEarly ? "👑 LAST SURVIVOR" : "👑 CHAMPION";
      winnerNameEl.textContent = `#${summary.winner.id} ${summary.winner.name}`;
      winnerMetaEl.textContent = `Score: ${summary.winner.score.toFixed(2)} pts · Hold: ${summary.winner.totalHoldSec.toFixed(1)}s · Turns: ${summary.winner.holdCount}`;
    } else {
      winnerLabelEl.textContent = "🏁 MATCH FINISHED";
      winnerNameEl.textContent = "No Survivors";
      winnerMetaEl.textContent = "";
    }

    avgGroupHoldValEl.textContent = `${summary.avgGroupHoldSec.toFixed(1)}s`;
    roundsPlayedValEl.textContent = `${summary.totalRoundsPlayed}`;

    resultRankingListEl.innerHTML = summary.survivors
      .map(
        (p) => `
      <li class="result-ranking-item ${p.rank === 1 ? "top-1" : ""}">
        <div class="result-ranking-left">
          <span class="result-rank-num">#${p.rank}</span>
          <span>#${p.id} ${p.name}</span>
        </div>
        <div class="result-ranking-right">
          <span class="result-stat-meta">${p.totalHoldSec.toFixed(1)}s · ${p.holdCount}x · G:${p.graceUsedCount}</span>
          <span class="result-score-val">${p.score.toFixed(2)} pts</span>
        </div>
      </li>`
      )
      .join("");

    eliminatedWrapEl.classList.toggle("hidden", summary.eliminated.length === 0);
    eliminatedListEl.innerHTML = summary.eliminated
      .map(
        (p) => `
      <li class="result-ranking-item">
        <div class="result-ranking-left">
          <span class="player-status out">OUT</span>
          <span>#${p.id} ${p.name}</span>
        </div>
        <div class="result-ranking-right">
          <span class="result-stat-meta">${p.totalHoldSec.toFixed(1)}s · ${p.holdCount}x</span>
          <span class="result-score-val">${p.score.toFixed(2)} pts</span>
        </div>
      </li>`
      )
      .join("");

    explosionLogListEl.innerHTML =
      summary.explosionLog.length === 0
        ? `<li>No explosions recorded.</li>`
        : summary.explosionLog
            .map(
              (e) =>
                `<li>R${e.round}${e.subPhase > 0 ? `.${e.subPhase}` : ""} · #${e.playerId} ${e.playerName} (${e.reason === "overhold" ? "Overhold Boom" : "Timer 00:00"})</li>`
            )
            .join("");
  }

  // Smooth rAF loop for bomb sprite animation + clock/hold interpolation
  function tickFrame(now) {
    const dtMs = Math.min(100, now - lastAnimTime);
    lastAnimTime = now;

    if (hostState && hostState.bombs.length > 0 && hostState.phase !== "lobby") {
      const bomb = hostState.bombs[0];
      const elapsedSec =
        hostState.phase === "playing"
          ? Math.max(0, (serverNowEstimate() - lastSnapshotServerNow) / 1000)
          : 0;
      const drainRate = bomb.isSpeedUp ? 1.5 : 1.0;

      // Update HOLD TIME: X.Xs (NO / 8.0s!) with threshold colors
      const estHoldSec =
        hostState.phase === "playing" && !bomb.isFrozen && !bomb.isDisconnectGrace
          ? bomb.effectiveHoldSec + elapsedSec
          : bomb.effectiveHoldSec;
      centerHolderTimeEl.textContent = `HOLD TIME: ${estHoldSec.toFixed(1)}s`;
      centerHolderTimeEl.classList.remove("hold-normal", "hold-warn", "hold-danger");
      if (estHoldSec >= bomb.warnRedSec) {
        centerHolderTimeEl.classList.add("hold-danger");
      } else if (estHoldSec >= bomb.warnYellowSec) {
        centerHolderTimeEl.classList.add("hold-warn");
      } else {
        centerHolderTimeEl.classList.add("hold-normal");
      }

      // Update Bomb Timer display (??:?? when < 60%)
      if (bomb.timerHidden) {
        explosionTimerEl.textContent = "??:??";
      } else if (bomb.remainingSec !== null) {
        const estRem = Math.max(0, bomb.remainingSec - elapsedSec * drainRate);
        explosionTimerEl.textContent = fmtMMSS(estRem);
      }

      // Bomb stage animation
      let stageKey = "calm";
      if (hostState.phase === "finished" || hostState.phase === "intermission") {
        stageKey = "exploding";
      } else if (bomb.riskZone === "unstable") {
        stageKey = "critical";
      } else if (bomb.riskZone === "hidden") {
        stageKey = "panic";
      } else if (estHoldSec >= bomb.warnYellowSec) {
        stageKey = "nervous";
      }

      if (stageKey !== activeStageKey) {
        activeStageKey = stageKey;
        stageFrameCursor = 0;
        animAccumMs = 0;
        centerSkeletonEl.classList.remove(
          "stage-calm",
          "stage-nervous",
          "stage-panic",
          "stage-critical",
          "stage-exploding"
        );
        centerSkeletonEl.classList.add(BOMB_STAGES[stageKey].className);
        if (window.BombAudio) window.BombAudio.setBgmStage(stageKey);
      }
      centerSkeletonEl.classList.toggle("is-paused", hostState.phase === "paused");

      // Bomb tick SFX synchronized with danger stage
      if (hostState.phase === "playing" && window.BombAudio) {
        const tickInterval =
          activeStageKey === "critical" ? 260 :
          activeStageKey === "panic" ? 420 :
          activeStageKey === "nervous" ? 650 : 950;
        if (now - lastTickSoundAt >= tickInterval) {
          lastTickSoundAt = now;
          window.BombAudio.playTick(activeStageKey);
        }
      }

      const stage = BOMB_STAGES[activeStageKey];
      const shouldAnimate = hostState.phase === "playing" || hostState.phase === "intermission";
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
      } else if (spriteReady && activeStageKey === "calm") {
        drawBombFrame(stage.frames[stageFrameCursor]);
      }

      renderBanner();
    }

    requestAnimationFrame(tickFrame);
  }

  // Event bindings
  function pushLobbyConfig() {
    if (!hostState || hostState.phase !== "lobby") return;
    const rawOverride = cfgRoundSecOverrideEl.value.trim();
    sendWs({
      type: "HOST_UPDATE_CONFIG",
      patch: {
        rounds: Number(cfgRoundsEl.value) || 4,
        intermissionSec: Number(cfgIntermissionEl.value) || 6,
        minPlayers: Number(cfgMinPlayersEl.value) || 3,
        roundSecOverride: rawOverride === "" ? null : Number(rawOverride),
        showTimer: cfgShowTimerEl.checked,
      },
    });
  }

  for (const el of [cfgRoundsEl, cfgIntermissionEl, cfgMinPlayersEl, cfgRoundSecOverrideEl, cfgShowTimerEl]) {
    el.addEventListener("change", pushLobbyConfig);
  }

  startMatchBtn.addEventListener("click", () => sendWs({ type: "HOST_START_MATCH" }));
  pauseResumeBtn.addEventListener("click", () => sendWs({ type: "HOST_PAUSE_TOGGLE" }));
  finishMatchBtn.addEventListener("click", () => {
    if (!window.confirm("Finish the current match and show results?")) return;
    sendWs({ type: "HOST_FINISH_MATCH" });
  });

  // Unified Lobby Setup overlay toggle (read-only during active match)
  lobbySettingsBtn.addEventListener("click", () => {
    if (!hostState || hostState.phase === "lobby") return;
    lobbySetupOverlayOpen = !lobbySetupOverlayOpen;
    renderHostState();
  });
  closeLobbyCardBtn.addEventListener("click", () => {
    lobbySetupOverlayOpen = false;
    renderHostState();
  });

  // Host Quit confirmation modal (closes entire room & kicks all players)
  hostQuitBtn.addEventListener("click", () => hostQuitModal.classList.remove("hidden"));
  cancelHostQuitBtn.addEventListener("click", () => hostQuitModal.classList.add("hidden"));
  confirmHostQuitBtn.addEventListener("click", () => {
    hostClosingRoom = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    clearHostSession();
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendWs({ type: "HOST_CLOSE_ROOM" });
      setTimeout(() => {
        try {
          ws.close(1000, "Host quit");
        } catch {
          // ignore
        }
        window.location.href = "/";
      }, 120);
    } else {
      window.location.href = "/";
    }
  });
  hostQuitModal.addEventListener("click", (e) => {
    if (e.target === hostQuitModal) hostQuitModal.classList.add("hidden");
  });

  // Enlarged QR Modal (60-70% screen)
  const openQrZoom = () => {
    const url = joinUrl();
    qrZoomRoomCodeEl.textContent = roomCode;
    if (typeof window.renderQrSvg === "function") {
      qrZoomSvgEl.innerHTML = window.renderQrSvg(url);
    }
    const lockNote = hostState && hostState.hasPassword ? " • 🔒 Password Protected" : "";
    qrZoomMetaEl.textContent = `${url}${lockNote}`;
    qrZoomModal.classList.remove("hidden");
  };
  const closeQrZoom = () => qrZoomModal.classList.add("hidden");
  closeQrZoomBtn.addEventListener("click", closeQrZoom);
  qrZoomModal.addEventListener("click", (e) => {
    if (e.target === qrZoomModal) closeQrZoom();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !qrZoomModal.classList.contains("hidden")) {
      closeQrZoom();
    }
  });

  const toggleMenu = (force) => {
    const open = typeof force === "boolean" ? force : hostMenuPanel.classList.contains("hidden");
    hostMenuPanel.classList.toggle("hidden", !open);
    hostMenuBtn.setAttribute("aria-expanded", String(open));
  };
  hostMenuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMenu();
  });
  closeHostMenuBtn.addEventListener("click", () => toggleMenu(false));
  document.addEventListener("click", (e) => {
    if (!hostMenuPanel.classList.contains("hidden") && !hostMenuPanel.contains(e.target) && e.target !== hostMenuBtn) {
      toggleMenu(false);
    }
  });
  menuShowTimerCheckbox.addEventListener("change", () => {
    sendWs({ type: "HOST_TOGGLE_TIMER", showTimer: menuShowTimerCheckbox.checked });
  });
  menuBackLobbyBtn.addEventListener("click", () => {
    toggleMenu(false);
    sendWs({ type: "HOST_RESET_LOBBY" });
  });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl());
      bannerText = `📋 Copied join URL: ${joinUrl()}`;
      bannerUntil = Date.now() + 2200;
      copyJoinBtn.textContent = "Copied!";
      setTimeout(() => (copyJoinBtn.textContent = "Copy Join Link"), 1400);
    } catch {
      prompt("Copy join URL:", joinUrl());
    }
  };
  copyJoinBtn.addEventListener("click", copyLink);
  qrCopyBtn.addEventListener("click", openQrZoom);

  closeResultBtn.addEventListener("click", () => {
    modalDismissedForFinished = true;
    resultModalEl.classList.add("hidden");
  });
  dismissResultBtn.addEventListener("click", () => {
    modalDismissedForFinished = true;
    resultModalEl.classList.add("hidden");
  });
  newMatchBtn.addEventListener("click", () => {
    modalDismissedForFinished = false;
    resultModalEl.classList.add("hidden");
    sendWs({ type: "HOST_RESET_LOBBY" });
  });

  // Sound controls sync
  function syncSoundUi() {
    if (!window.BombAudio) return;
    const p = window.BombAudio.getPrefs();
    hostSoundBtn.textContent = p.muted ? "🔇 Muted" : "🔊 Sound";
    hostSoundBtn.classList.toggle("is-muted", p.muted);
    if (menuBgmCheckbox) menuBgmCheckbox.checked = p.bgmEnabled;
    if (hostVolumeRange) hostVolumeRange.value = String(Math.round(p.volume * 100));
  }
  syncSoundUi();
  hostSoundBtn.addEventListener("click", () => {
    if (!window.BombAudio) return;
    const p = window.BombAudio.getPrefs();
    window.BombAudio.setMuted(!p.muted);
    syncSoundUi();
  });
  if (menuBgmCheckbox) {
    menuBgmCheckbox.addEventListener("change", () => {
      if (!window.BombAudio) return;
      window.BombAudio.setBgmEnabled(menuBgmCheckbox.checked);
      syncSoundUi();
    });
  }
  if (hostVolumeRange) {
    hostVolumeRange.addEventListener("input", () => {
      if (!window.BombAudio) return;
      window.BombAudio.setVolume(Number(hostVolumeRange.value) / 100);
      syncSoundUi();
    });
  }

  // Boot
  (async function init() {
    const ready = await ensureRoomSession();
    if (!ready) return;
    updateQrDisplay();
    connectWebSocket();
    requestAnimationFrame(tickFrame);
  })();
})();
