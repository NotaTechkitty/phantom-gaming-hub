(() => {
  'use strict';

  const {
    SoundEngine,
    SlotCanvasRenderer,
    REELS_BOX,
    SETTINGS_BOX,
    LEVER_BOX,
    MARQUEE_LOGO_BOX
  } = window.PhantomSlot;

  const STORAGE_KEY = 'phantom_slot_state_v3';
  const DEFAULT_FILE_STATUS = 'No file loaded (.csv/.txt read directly, .xlsx loads SheetJS)';

  // 3-Phase rAF Reel Physics Constants
  const V_MAX = 24;        // Uniform max spin speed (digits/sec) across all reels
  const ACCEL_DUR = 0.35;  // Shared ease-in acceleration duration (sec)
  const MAX_OVERSHOOT_PX = 4;
  // Short fixed strip: 1 head pad ('9') + digits 0..9 + 2 tail pads ('0','1') = 13 nodes
  const STRIP_DIGITS = Object.freeze([9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);

  const defaultState = {
    digits: 4,
    duration: 8,
    poolMode: 'auto',
    rangeFrom: 0,
    rangeTo: 9999,
    manualText: '',
    fileNumbers: [],
    fileName: '',
    autoExclude: true,
    excludedText: '',
    history: [],
    currentValue: '0428'
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultState };
      const parsed = JSON.parse(raw);
      return { ...defaultState, ...parsed };
    } catch {
      return { ...defaultState };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  // Cryptographically fair unbiased integer in [0, maxExclusive)
  const cryptoBuf = new Uint32Array(1);
  function cryptoRandomInt(maxExclusive) {
    if (maxExclusive <= 1) return 0;
    const maxUint32 = 0x100000000;
    const limit = maxUint32 - (maxUint32 % maxExclusive);
    let val = 0;
    do {
      window.crypto.getRandomValues(cryptoBuf);
      val = cryptoBuf[0];
    } while (val >= limit);
    return val % maxExclusive;
  }

  const state = loadState();
  const sound = new SoundEngine();

  let isSpinning = false;
  let spinRafId = null;
  let cellHeight = 96;
  let centerOffset = 0;
  let reelEls = [];
  let stripEls = [];

  /* =========================================================================
     DOM REFERENCES
     ========================================================================= */
  const gameStage = document.getElementById('gameStage');
  const bgCanvas = document.getElementById('bgCanvas');
  const leverCanvas = document.getElementById('leverCanvas');
  const marqueeLogoWrap = document.getElementById('marqueeLogoWrap');
  const marqueeLogo = document.getElementById('marqueeLogo');

  const reelsWindow = document.getElementById('reelsWindow');
  const paylineFrame = document.getElementById('paylineFrame');
  const settingsBtn = document.getElementById('settingsBtn');
  const soundToggleBtn = document.getElementById('soundToggleBtn');
  const soundIconOn = document.getElementById('soundIconOn');
  const soundIconOff = document.getElementById('soundIconOff');
  const historyList = document.getElementById('historyList');
  const toastStack = document.getElementById('toastStack');

  const settingsModal = document.getElementById('settingsModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const doneBtn = document.getElementById('doneBtn');
  const digitsInput = document.getElementById('digitsInput');
  const digitsMinus = document.getElementById('digitsMinus');
  const digitsPlus = document.getElementById('digitsPlus');
  const durationInput = document.getElementById('durationInput');
  const intervalHint = document.getElementById('intervalHint');
  const rangeFrom = document.getElementById('rangeFrom');
  const rangeTo = document.getElementById('rangeTo');
  const manualPoolInput = document.getElementById('manualPoolInput');
  const filePoolInput = document.getElementById('filePoolInput');
  const filePoolStatus = document.getElementById('filePoolStatus');
  const autoExcludeToggle = document.getElementById('autoExcludeToggle');
  const soundModalToggle = document.getElementById('soundModalToggle');
  const excludedInput = document.getElementById('excludedInput');
  const statTotal = document.getElementById('statTotal');
  const statWon = document.getElementById('statWon');
  const statExcluded = document.getElementById('statExcluded');
  const statRemaining = document.getElementById('statRemaining');
  const exportCsvBtn = document.getElementById('exportCsvBtn');
  const resetHistoryBtn = document.getElementById('resetHistoryBtn');
  const resetConfirmBox = document.getElementById('resetConfirmBox');
  const confirmResetYes = document.getElementById('confirmResetYes');
  const confirmResetNo = document.getElementById('confirmResetNo');

  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
  const tabPanes = Array.from(document.querySelectorAll('.tab-pane'));

  // Gracefully hide logo if missing/empty, show if valid
  marqueeLogo.addEventListener('error', () => {
    marqueeLogo.style.display = 'none';
  });
  marqueeLogo.addEventListener('load', () => {
    marqueeLogo.style.display = marqueeLogo.naturalWidth > 0 ? 'block' : 'none';
  });

  /* =========================================================================
     CANVAS RENDERER & OVERLAY ALIGNMENT
     ========================================================================= */
  const renderer = new SlotCanvasRenderer({
    stageEl: gameStage,
    bgCanvas,
    leverCanvas,
    onLayoutChange: syncOverlayPositions,
    isSpinning: () => isSpinning
  });

  function syncOverlayPositions(layout) {
    const { scale, ox, oy } = layout;

    marqueeLogoWrap.style.left = `${ox + MARQUEE_LOGO_BOX.x * scale}px`;
    marqueeLogoWrap.style.top = `${oy + MARQUEE_LOGO_BOX.y * scale}px`;
    marqueeLogoWrap.style.width = `${MARQUEE_LOGO_BOX.w * scale}px`;
    marqueeLogoWrap.style.height = `${MARQUEE_LOGO_BOX.h * scale}px`;

    reelsWindow.style.left = `${ox + REELS_BOX.x * scale}px`;
    reelsWindow.style.top = `${oy + REELS_BOX.y * scale}px`;
    reelsWindow.style.width = `${REELS_BOX.w * scale}px`;
    reelsWindow.style.height = `${REELS_BOX.h * scale}px`;

    const rawBtnW = SETTINGS_BOX.w * scale;
    const rawBtnH = SETTINGS_BOX.h * scale;
    const btnW = Math.max(114, rawBtnW);
    const btnH = Math.max(36, rawBtnH);
    const btnCx = ox + (SETTINGS_BOX.x + SETTINGS_BOX.w * 0.5) * scale;
    const btnCy = oy + (SETTINGS_BOX.y + SETTINGS_BOX.h * 0.5) * scale;
    settingsBtn.style.left = `${btnCx - btnW * 0.5}px`;
    settingsBtn.style.top = `${btnCy - btnH * 0.5}px`;
    settingsBtn.style.width = `${btnW}px`;
    settingsBtn.style.height = `${btnH}px`;
    settingsBtn.style.fontSize = `${Math.max(11, Math.round(16 * scale))}px`;

    leverCanvas.style.left = `${ox + LEVER_BOX.x * scale}px`;
    leverCanvas.style.top = `${oy + LEVER_BOX.y * scale}px`;
    leverCanvas.style.width = `${LEVER_BOX.w * scale}px`;
    leverCanvas.style.height = `${LEVER_BOX.h * scale}px`;

    updateReelMetrics();
  }

  /* =========================================================================
     GPU-ONLY FLEXBOX REELS (1-10 DIGITS, 13-NODE MODULO LOOP, ZERO THRASHING)
     ========================================================================= */
  function applyStripTransform(strip, posDigits, overshootPx = 0) {
    const cycleHeight = 10 * cellHeight;
    if (cycleHeight <= 0) return;
    const rawPx = posDigits * cellHeight;
    const wrappedPx = ((rawPx % cycleHeight) + cycleHeight) % cycleHeight;
    // Index 0 is head pad '9', index 1..10 are digits 0..9, index 11..12 are tail pads '0','1'
    const y = cellHeight + wrappedPx - centerOffset + overshootPx;
    strip.style.transform = `translate3d(0, ${-y}px, 0)`;
  }

  function buildReels() {
    if (spinRafId !== null) {
      cancelAnimationFrame(spinRafId);
      spinRafId = null;
      isSpinning = false;
      leverCanvas.classList.remove('disabled');
    }

    const N = state.digits;
    document.documentElement.style.setProperty('--digits', N);

    for (let i = 0; i < reelEls.length; i++) {
      reelEls[i].remove();
    }
    reelEls = [];
    stripEls = [];

    const initStr = String(state.currentValue || '0428').padStart(N, '0').slice(-N);
    const frag = document.createDocumentFragment();

    for (let i = 0; i < N; i++) {
      const reel = document.createElement('div');
      reel.className = 'reel';

      const strip = document.createElement('div');
      strip.className = 'reel-strip';
      strip.dataset.currentDigit = initStr[i];

      for (let idx = 0; idx < STRIP_DIGITS.length; idx++) {
        const cell = document.createElement('div');
        cell.className = 'reel-digit';
        cell.textContent = String(STRIP_DIGITS[idx]);
        strip.appendChild(cell);
      }

      reel.appendChild(strip);
      frag.appendChild(reel);
      reelEls.push(reel);
      stripEls.push(strip);
    }

    reelsWindow.appendChild(frag);
    updateReelMetrics();
  }

  function updateReelMetrics() {
    const { scale } = renderer.getLayout();
    const boxW = REELS_BOX.w * scale;
    const boxH = REELS_BOX.h * scale;
    if (!boxH) return;

    const padY = parseFloat(getComputedStyle(reelsWindow).paddingTop) || 8;
    const innerH = Math.max(80, boxH - padY * 2);
    cellHeight = Math.round(innerH * 0.44);
    centerOffset = (innerH - cellHeight) / 2;

    const reelW = (boxW - padY * 2) / state.digits;
    const fontSize = Math.max(16, Math.min(reelW * 0.72, cellHeight * 0.76));

    // O(1) CSS custom property update for all digit cells
    reelsWindow.style.setProperty('--cell-height', `${cellHeight}px`);
    document.documentElement.style.setProperty('--reel-font', `${Math.round(fontSize)}px`);

    if (isSpinning) return;

    for (let i = 0; i < stripEls.length; i++) {
      const strip = stripEls[i];
      const cur = parseInt(strip.dataset.currentDigit, 10) || 0;
      applyStripTransform(strip, cur, 0);
    }
  }

  /* =========================================================================
     PARTICIPANTS POOL, EXCLUSIONS & CRYPTO-FAIR SPIN LOGIC
     ========================================================================= */
  function normalizeNumber(raw) {
    const digitsOnly = String(raw).trim().replace(/\D/g, '');
    if (!digitsOnly) return null;
    return digitsOnly.padStart(state.digits, '0').slice(-state.digits);
  }

  function parseList(text) {
    const out = new Set();
    const tokens = String(text || '').split(/[\n,;]+/);
    for (let i = 0; i < tokens.length; i++) {
      const norm = normalizeNumber(tokens[i]);
      if (norm !== null) out.add(norm);
    }
    return Array.from(out);
  }

  function computePoolStats() {
    const excludedSet = new Set(parseList(state.excludedText));
    const wonSet = new Set();
    for (let i = 0; i < state.history.length; i++) {
      const norm = normalizeNumber(state.history[i]);
      if (norm !== null) wonSet.add(norm);
    }

    const activeExclusions = new Set(excludedSet);
    if (state.autoExclude) {
      wonSet.forEach((w) => activeExclusions.add(w));
    }

    let total = 0;
    let remainingList = null;
    let remainingCount = 0;
    let min = 0;
    let max = 0;

    if (state.poolMode === 'auto') {
      min = Math.max(0, parseInt(state.rangeFrom, 10) || 0);
      max = Math.max(min, parseInt(state.rangeTo, 10) || min);
      total = max - min + 1;

      // O(|activeExclusions|) count — avoids allocating 50,000+ strings on every keystroke
      let excludedInRange = 0;
      activeExclusions.forEach((s) => {
        const val = parseInt(s, 10);
        if (val >= min && val <= max) excludedInRange++;
      });
      remainingCount = Math.max(0, total - excludedInRange);
    } else {
      const source = state.poolMode === 'manual'
        ? parseList(state.manualText)
        : Array.from(new Set((state.fileNumbers || []).map(normalizeNumber).filter(Boolean)));
      total = source.length;
      remainingList = source.filter((s) => !activeExclusions.has(s));
      remainingCount = remainingList.length;
    }

    return {
      total,
      won: wonSet.size,
      excluded: excludedSet.size,
      remaining: remainingCount,
      remainingList,
      activeExclusions,
      min,
      max
    };
  }

  function pickSecureWinner(stats) {
    if (stats.remaining <= 0) return null;

    if (stats.remainingList) {
      return stats.remainingList[cryptoRandomInt(stats.remainingList.length)];
    }

    const { min, max, activeExclusions } = stats;
    const span = max - min + 1;

    // Fast O(1) rejection sampling
    for (let attempt = 0; attempt < 128; attempt++) {
      const candidate = String(min + cryptoRandomInt(span)).padStart(state.digits, '0').slice(-state.digits);
      if (!activeExclusions.has(candidate)) return candidate;
    }

    // Deterministic fallback when >98% of range is excluded
    if (span <= 200000) {
      const remaining = [];
      for (let n = min; n <= max; n++) {
        const s = String(n).padStart(state.digits, '0').slice(-state.digits);
        if (!activeExclusions.has(s)) remaining.push(s);
      }
      if (remaining.length > 0) {
        return remaining[cryptoRandomInt(remaining.length)];
      }
    }
    return null;
  }

  function triggerSpin() {
    if (isSpinning || settingsModal.classList.contains('open')) return;

    const stats = computePoolStats();
    const winnerStr = pickSecureWinner(stats);
    if (!winnerStr) {
      showToast('No valid numbers remaining to spin!', true);
      return;
    }

    if (spinRafId !== null) {
      cancelAnimationFrame(spinRafId);
      spinRafId = null;
    }

    isSpinning = true;
    leverCanvas.classList.add('disabled');
    paylineFrame.classList.remove('win-pulse');

    renderer.animateLeverPull();
    sound.playLeverPull();

    state.currentValue = winnerStr;
    const targetDigits = winnerStr.split('').map(Number);
    const totalSec = Math.max(1, Math.min(30, parseFloat(state.duration) || 8));
    const N = state.digits;

    // Sequential stop schedule (left-to-right) with uniform cruise velocity V_MAX
    const step = totalSec / N;
    const baseBrakeDur = Math.min(1.4, Math.max(0.5, step * 0.75));
    const accelDist = 0.5 * V_MAX * ACCEL_DUR;
    const idealDist = (V_MAX * baseBrakeDur) / 3;
    const minStagger = Math.min(step, 0.12);

    const reels = new Array(N);
    let prevBrakeStart = -Infinity;

    for (let i = 0; i < N; i++) {
      const strip = stripEls[i];
      const curDigit = parseInt(strip.dataset.currentDigit, 10) || 0;
      const stopTime = step * (i + 1);
      const rawBrakeStart = Math.max(ACCEL_DUR, stopTime - baseBrakeDur);
      const brakeStart = i === 0
        ? rawBrakeStart
        : Math.max(rawBrakeStart, prevBrakeStart + minStagger);
      prevBrakeStart = brakeStart;

      reels[i] = {
        strip,
        reelEl: reelEls[i],
        initialPos: curDigit,
        pos: curDigit,
        targetDigit: targetDigits[i],
        brakeStart,
        braking: false,
        startPos: 0,
        actualDist: 0,
        actualBrakeDur: baseBrakeDur,
        locked: false
      };
    }

    sound.startSpinTicks((totalSec + 2) * 1000);

    const startTime = performance.now();
    let lockedCount = 0;

    const tick = (now) => {
      const t = Math.max(0, (now - startTime) * 0.001);

      for (let i = 0; i < N; i++) {
        const r = reels[i];
        if (r.locked) continue;

        if (t < ACCEL_DUR) {
          // Phase 1: Shared quadratic ease-in from 0 to V_MAX
          const p = t / ACCEL_DUR;
          r.pos = r.initialPos + accelDist * p * p;
          applyStripTransform(r.strip, r.pos, 0);
        } else if (t < r.brakeStart) {
          // Phase 2: Uniform constant cruise at exact V_MAX across all active reels
          r.pos = r.initialPos + accelDist + V_MAX * (t - ACCEL_DUR);
          applyStripTransform(r.strip, r.pos, 0);
        } else {
          // Phase 3: C1-continuous cubic ease-out braking from V_MAX to 0 + subtle <=4px overshoot
          if (!r.braking) {
            r.braking = true;
            const exactStartPos = r.initialPos + accelDist + V_MAX * (r.brakeStart - ACCEL_DUR);
            r.startPos = exactStartPos;
            r.pos = exactStartPos;

            const minPos = exactStartPos + Math.max(3, idealDist * 0.6);
            const idealPos = exactStartPos + idealDist;
            const minK = Math.ceil((minPos - r.targetDigit) / 10);
            const nearestK = Math.round((idealPos - r.targetDigit) / 10);
            const targetPos = Math.max(minK, nearestK) * 10 + r.targetDigit;

            r.actualDist = targetPos - exactStartPos;
            r.actualBrakeDur = (3 * r.actualDist) / V_MAX;
          }

          const rawU = (t - r.brakeStart) / r.actualBrakeDur;
          const u = rawU >= 1 ? 1 : (rawU <= 0 ? 0 : rawU);

          if (u >= 1) {
            r.locked = true;
            r.pos = r.targetDigit;
            r.strip.dataset.currentDigit = String(r.targetDigit);
            applyStripTransform(r.strip, r.targetDigit, 0);

            r.reelEl.classList.add('locked-flash');
            setTimeout(() => r.reelEl.classList.remove('locked-flash'), 220);
            sound.playReelLock(i, N);

            lockedCount++;
          } else {
            const inv = 1 - u;
            r.pos = r.startPos + r.actualDist * (1 - inv * inv * inv);

            // Subtle physical overshoot (max 4px) near end of brake, settling to 0 at u = 1
            let overshootPx = 0;
            if (u > 0.78) {
              const tail = (u - 0.78) / 0.22;
              const s = Math.sin(tail * Math.PI);
              overshootPx = s * s * Math.min(MAX_OVERSHOOT_PX, cellHeight * 0.05);
            }
            applyStripTransform(r.strip, r.pos, overshootPx);
          }
        }
      }

      if (lockedCount < N) {
        spinRafId = requestAnimationFrame(tick);
      } else {
        if (spinRafId !== null) {
          cancelAnimationFrame(spinRafId);
          spinRafId = null;
        }
        sound.stopSpinTicks();
        sound.playWin();
        isSpinning = false;
        leverCanvas.classList.remove('disabled');
        paylineFrame.classList.add('win-pulse');

        state.history.unshift(winnerStr);
        saveState();
        renderHistoryBar();
        updateStatsUI();
      }
    };

    spinRafId = requestAnimationFrame(tick);
  }

  /* =========================================================================
     UI HELPERS, FILE IMPORT (CSV + LAZY SHEETJS), & SETTINGS EVENTS
     ========================================================================= */
  function showToast(msg, isError = false) {
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    toastStack.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function renderHistoryBar() {
    const frag = document.createDocumentFragment();
    if (!state.history.length) {
      const empty = document.createElement('span');
      empty.className = 'history-empty';
      empty.textContent = 'No spins yet';
      frag.appendChild(empty);
    } else {
      const limit = Math.min(state.history.length, 12);
      for (let i = 0; i < limit; i++) {
        const badge = document.createElement('span');
        badge.className = 'history-badge';
        badge.textContent = state.history[i];
        frag.appendChild(badge);
      }
    }
    historyList.textContent = '';
    historyList.appendChild(frag);
  }

  function updateSoundUI() {
    const muted = sound.isMuted();
    soundToggleBtn.classList.toggle('muted', muted);
    soundIconOn.style.display = muted ? 'none' : 'block';
    soundIconOff.style.display = muted ? 'block' : 'none';
    soundModalToggle.checked = !muted;
  }

  function updateIntervalHint() {
    const t = Math.max(1, Math.min(30, parseFloat(state.duration) || 8));
    intervalHint.textContent = `Reel stop interval: ${(t / state.digits).toFixed(2)}s`;
  }

  function updateStatsUI() {
    const stats = computePoolStats();
    statTotal.textContent = stats.total.toLocaleString();
    statWon.textContent = stats.won.toLocaleString();
    statExcluded.textContent = stats.excluded.toLocaleString();
    statRemaining.textContent = stats.remaining.toLocaleString();
  }

  function setDigits(val) {
    state.digits = Math.max(1, Math.min(10, parseInt(val, 10) || 4));
    digitsInput.value = state.digits;
    updateIntervalHint();
    buildReels();
    updateStatsUI();
    saveState();
  }

  function setPoolTab(mode) {
    state.poolMode = mode;
    for (let i = 0; i < tabBtns.length; i++) {
      tabBtns[i].classList.toggle('active', tabBtns[i].dataset.tab === mode);
    }
    for (let i = 0; i < tabPanes.length; i++) {
      tabPanes[i].classList.toggle('active', tabPanes[i].id === `tab-${mode}`);
    }
    updateStatsUI();
    saveState();
  }

  function loadSheetJS() {
    return new Promise((resolve, reject) => {
      if (window.XLSX) return resolve(window.XLSX);
      const script = document.createElement('script');
      script.src = 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js';
      script.onload = () => resolve(window.XLSX);
      script.onerror = () => reject(new Error('Failed to load SheetJS'));
      document.head.appendChild(script);
    });
  }

  filePoolInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();

    try {
      let extracted = [];
      if (ext === 'csv' || ext === 'txt') {
        const text = await file.text();
        extracted = parseList(text);
      } else if (ext === 'xlsx' || ext === 'xls') {
        filePoolStatus.textContent = 'Loading Excel parser...';
        const XLSX = await loadSheetJS();
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
        const rawTokens = rows.flat().filter((v) => v !== null && v !== undefined);
        extracted = parseList(rawTokens.join('\n'));
      } else {
        showToast('Unsupported file format', true);
        return;
      }

      state.fileNumbers = extracted;
      state.fileName = file.name;
      filePoolStatus.textContent = `Loaded ${extracted.length.toLocaleString()} numbers from ${file.name}`;
      updateStatsUI();
      saveState();
      showToast(`Imported ${extracted.length.toLocaleString()} numbers`);
    } catch {
      filePoolStatus.textContent = 'Failed to read file';
      showToast('Unable to read data from file', true);
    }
  });

  // Lever Hover, Click & Keyboard triggers
  leverCanvas.addEventListener('mouseenter', () => renderer.setLeverHovered(true));
  leverCanvas.addEventListener('mouseleave', () => renderer.setLeverHovered(false));
  leverCanvas.addEventListener('click', triggerSpin);
  leverCanvas.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerSpin();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      const tag = document.activeElement?.tagName;
      if (settingsModal.classList.contains('open') || tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      triggerSpin();
    } else if (e.code === 'Escape' && settingsModal.classList.contains('open')) {
      settingsModal.classList.remove('open');
    }
  });

  // Sound Toggle (persisted via SoundEngine localStorage)
  soundToggleBtn.addEventListener('click', () => {
    const muted = sound.toggleMuted();
    updateSoundUI();
    if (!muted) sound.playUiClick();
  });

  soundModalToggle.addEventListener('change', (e) => {
    sound.setMuted(!e.target.checked);
    updateSoundUI();
    if (!sound.isMuted()) sound.playUiClick();
  });

  // Settings Modal Open/Close
  function openSettingsModal(playClick = true) {
    if (isSpinning) return;
    if (playClick) sound.playUiClick();
    digitsInput.value = state.digits;
    durationInput.value = state.duration;
    rangeFrom.value = state.rangeFrom;
    rangeTo.value = state.rangeTo;
    manualPoolInput.value = state.manualText;
    excludedInput.value = state.excludedText;
    autoExcludeToggle.checked = state.autoExclude;
    filePoolStatus.textContent = state.fileName
      ? `Loaded ${state.fileNumbers.length.toLocaleString()} numbers from ${state.fileName}`
      : DEFAULT_FILE_STATUS;
    setPoolTab(state.poolMode);
    updateIntervalHint();
    updateStatsUI();
    resetConfirmBox.classList.remove('show');
    settingsModal.classList.add('open');
  }

  settingsBtn.addEventListener('click', () => openSettingsModal(true));

  function closeModal() {
    sound.playUiClick();
    settingsModal.classList.remove('open');
  }

  closeModalBtn.addEventListener('click', closeModal);
  doneBtn.addEventListener('click', closeModal);
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) closeModal();
  });

  for (let i = 0; i < tabBtns.length; i++) {
    const btn = tabBtns[i];
    btn.addEventListener('click', () => {
      sound.playUiClick();
      setPoolTab(btn.dataset.tab);
    });
  }

  digitsMinus.addEventListener('click', () => {
    sound.playUiClick();
    setDigits(state.digits - 1);
  });
  digitsPlus.addEventListener('click', () => {
    sound.playUiClick();
    setDigits(state.digits + 1);
  });
  digitsInput.addEventListener('change', (e) => setDigits(e.target.value));

  durationInput.addEventListener('input', (e) => {
    state.duration = Math.max(1, Math.min(30, parseFloat(e.target.value) || 8));
    updateIntervalHint();
    saveState();
  });

  let inputDebounceTimer = null;
  const scheduleStatsAndSave = () => {
    clearTimeout(inputDebounceTimer);
    inputDebounceTimer = setTimeout(() => {
      updateStatsUI();
      saveState();
    }, 100);
  };

  rangeFrom.addEventListener('input', (e) => {
    state.rangeFrom = parseInt(e.target.value, 10) || 0;
    scheduleStatsAndSave();
  });
  rangeTo.addEventListener('input', (e) => {
    state.rangeTo = parseInt(e.target.value, 10) || 0;
    scheduleStatsAndSave();
  });
  manualPoolInput.addEventListener('input', (e) => {
    state.manualText = e.target.value;
    scheduleStatsAndSave();
  });
  excludedInput.addEventListener('input', (e) => {
    state.excludedText = e.target.value;
    scheduleStatsAndSave();
  });
  autoExcludeToggle.addEventListener('change', (e) => {
    state.autoExclude = e.target.checked;
    updateStatsUI();
    saveState();
  });

  // Export History CSV
  exportCsvBtn.addEventListener('click', () => {
    sound.playUiClick();
    if (!state.history.length) {
      showToast('No winning history to export yet', true);
      return;
    }
    const csv = 'Order,WinningNumber\n' + state.history.map((n, i) => `${i + 1},"${n}"`).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'phantom_slot_history.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported history CSV file');
  });

  // Reset History (Inline Confirm)
  resetHistoryBtn.addEventListener('click', () => {
    sound.playUiClick();
    resetConfirmBox.classList.add('show');
  });

  confirmResetNo.addEventListener('click', () => {
    sound.playUiClick();
    resetConfirmBox.classList.remove('show');
  });

  confirmResetYes.addEventListener('click', () => {
    sound.playUiClick();
    state.history = [];
    state.currentValue = '0428'.padStart(state.digits, '0').slice(-state.digits);
    saveState();
    renderHistoryBar();
    buildReels();
    updateStatsUI();
    resetConfirmBox.classList.remove('show');
    showToast('Winning history has been reset');
  });

  // Debounced Resize Handling
  let resizeTimer = null;
  const scheduleRender = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderer.renderStaticScene(), 60);
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleRender);
    ro.observe(gameStage);
  } else {
    window.addEventListener('resize', scheduleRender);
  }

  /* =========================================================================
     INITIALIZATION
     ========================================================================= */
  updateSoundUI();
  renderHistoryBar();
  buildReels();
  renderer.renderStaticScene();
  openSettingsModal(false);
})();
