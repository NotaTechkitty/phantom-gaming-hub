(function () {
  const PREFS_KEY = "ptb_sound_prefs_v1";
  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let sfxGain = null;
  let noiseBuf = null;

  let prefs = { muted: false, volume: 0.65, bgmEnabled: true };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (saved && typeof saved === "object") {
      prefs.muted = Boolean(saved.muted);
      if (typeof saved.volume === "number" && saved.volume >= 0 && saved.volume <= 1) {
        prefs.volume = saved.volume;
      }
      if (typeof saved.bgmEnabled === "boolean") {
        prefs.bgmEnabled = saved.bgmEnabled;
      }
    }
  } catch {
    // ignore
  }

  let bgmTimer = null;
  let bgmActive = false;
  let bgmStep = 0;
  let nextNoteTime = 0;
  let bgmStage = "calm";

  const BPM_BY_STAGE = {
    calm: 120,
    nervous: 134,
    panic: 150,
    critical: 168,
  };

  // Playful minor-pentatonic groove (frequencies in Hz)
  const BASS_SEQ = [146.83, 0, 146.83, 174.61, 196.0, 0, 220.0, 196.0, 146.83, 0, 146.83, 130.81, 174.61, 0, 196.0, 130.81];
  const LEAD_SEQ = [587.33, 0, 659.25, 0, 698.46, 587.33, 0, 523.25, 587.33, 0, 783.99, 0, 698.46, 659.25, 587.33, 0];

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      bgmGain = ctx.createGain();
      sfxGain = ctx.createGain();

      bgmGain.gain.value = 0.24;
      sfxGain.gain.value = 0.85;
      bgmGain.connect(masterGain);
      sfxGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      // Cache 1s white noise buffer once for explosion / hiss SFX
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      applyGain();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function applyGain() {
    if (!masterGain || !ctx) return;
    const target = prefs.muted ? 0 : prefs.volume;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.02);
  }

  function oscNote(freq, start, dur, type, vol, dest, slideToFreq) {
    if (!ctx || !dest || freq <= 0) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(freq, start);
    if (slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideToFreq), start + dur);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.02);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  }

  function noiseBurst(start, dur, filterType, freq, vol, dest) {
    if (!ctx || !noiseBuf || !dest) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType || "lowpass";
    flt.frequency.setValueAtTime(freq, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, vol), start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    src.start(start);
    src.stop(start + dur + 0.02);
    src.onended = () => {
      src.disconnect();
      flt.disconnect();
      g.disconnect();
    };
  }

  function scheduleBgm() {
    if (!bgmActive || !prefs.bgmEnabled || prefs.muted || document.hidden || !ctx || ctx.state !== "running") {
      return;
    }
    const bpm = BPM_BY_STAGE[bgmStage] || 120;
    const stepSec = 60 / bpm / 2; // 8th notes
    while (nextNoteTime < ctx.currentTime + 0.16) {
      const i = bgmStep % 16;
      const bass = BASS_SEQ[i];
      const lead = LEAD_SEQ[i];
      if (bass > 0) oscNote(bass, nextNoteTime, stepSec * 0.85, "triangle", 0.24, bgmGain);
      if (lead > 0) oscNote(lead, nextNoteTime, stepSec * 0.65, "sine", 0.14, bgmGain);
      if (i % 4 === 2) noiseBurst(nextNoteTime, 0.03, "highpass", 5500, 0.06, bgmGain);
      nextNoteTime += stepSec;
      bgmStep++;
    }
  }

  function startBgm() {
    bgmActive = true;
    if (!prefs.bgmEnabled || prefs.muted || document.hidden) return;
    if (!ctx) return; // Wait until first user gesture unlocks AudioContext
    if (!bgmTimer) {
      nextNoteTime = Math.max(ctx.currentTime + 0.04, nextNoteTime);
      bgmTimer = setInterval(scheduleBgm, 90);
    }
  }

  function stopBgm(keepFlag) {
    if (!keepFlag) bgmActive = false;
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  // Unlock AudioContext on first interaction
  const unlock = () => {
    const c = ensureContext();
    if (c && bgmActive && prefs.bgmEnabled && !prefs.muted && !bgmTimer) {
      nextNoteTime = c.currentTime + 0.05;
      bgmTimer = setInterval(scheduleBgm, 90);
    }
  };
  document.addEventListener("pointerdown", unlock, { passive: true });
  document.addEventListener("keydown", unlock, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopBgm(true);
    } else if (bgmActive && prefs.bgmEnabled && !prefs.muted && ctx) {
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      nextNoteTime = ctx.currentTime + 0.05;
      if (!bgmTimer) bgmTimer = setInterval(scheduleBgm, 90);
    }
  });

  window.BombAudio = {
    getPrefs() {
      return { ...prefs };
    },
    setMuted(muted) {
      prefs.muted = Boolean(muted);
      savePrefs();
      ensureContext();
      applyGain();
      if (prefs.muted) stopBgm(true);
      else if (bgmActive && prefs.bgmEnabled) startBgm();
    },
    setVolume(vol) {
      prefs.volume = Math.max(0, Math.min(1, Number(vol) || 0));
      if (prefs.volume > 0 && prefs.muted) prefs.muted = false;
      savePrefs();
      ensureContext();
      applyGain();
    },
    setBgmEnabled(enabled) {
      prefs.bgmEnabled = Boolean(enabled);
      savePrefs();
      if (!prefs.bgmEnabled) stopBgm(true);
      else if (bgmActive && !prefs.muted) {
        ensureContext();
        startBgm();
      }
    },
    setBgmStage(stage) {
      if (BPM_BY_STAGE[stage]) bgmStage = stage;
    },
    startBgm,
    stopBgm() {
      stopBgm(false);
    },
    playTick(stage) {
      if (prefs.muted || !ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      const freq = stage === "critical" ? 1180 : stage === "panic" ? 960 : stage === "nervous" ? 800 : 660;
      const vol = stage === "critical" ? 0.24 : 0.16;
      oscNote(freq, t, 0.045, "square", vol, sfxGain, freq * 0.72);
    },
    playReceiveBomb() {
      if (prefs.muted || !ensureContext()) return;
      const t = ctx.currentTime;
      oscNote(523.25, t, 0.09, "triangle", 0.30, sfxGain);
      oscNote(783.99, t + 0.08, 0.14, "triangle", 0.32, sfxGain);
    },
    playHoldStart() {
      if (prefs.muted || !ensureContext()) return;
      const t = ctx.currentTime;
      oscNote(320, t, 0.10, "sine", 0.22, sfxGain, 520);
    },
    playHoldCancel() {
      if (prefs.muted || !ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      oscNote(360, t, 0.09, "sine", 0.16, sfxGain, 200);
    },
    playPassSuccess() {
      if (prefs.muted || !ensureContext()) return;
      const t = ctx.currentTime;
      oscNote(587.33, t, 0.08, "triangle", 0.28, sfxGain);
      oscNote(880.0, t + 0.07, 0.16, "triangle", 0.30, sfxGain);
    },
    playWarnBeep() {
      if (prefs.muted || !ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      oscNote(980, t, 0.06, "sawtooth", 0.14, sfxGain);
      oscNote(980, t + 0.09, 0.06, "sawtooth", 0.14, sfxGain);
    },
    playFreeze() {
      if (prefs.muted || !ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      oscNote(1320, t, 0.14, "sine", 0.24, sfxGain, 1760);
      oscNote(1760, t + 0.08, 0.18, "sine", 0.20, sfxGain, 2093);
      noiseBurst(t, 0.22, "highpass", 4200, 0.12, sfxGain);
    },
    playSpeedUp() {
      if (prefs.muted || !ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      oscNote(420, t, 0.22, "sawtooth", 0.18, sfxGain, 1100);
    },
    playUnstableSlip() {
      if (prefs.muted || !ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      oscNote(620, t, 0.18, "sawtooth", 0.22, sfxGain, 210);
    },
    playBoom() {
      if (prefs.muted || !ensureContext()) return;
      const t = ctx.currentTime;
      oscNote(135, t, 0.55, "sine", 0.65, sfxGain, 28);
      noiseBurst(t, 0.65, "lowpass", 950, 0.55, sfxGain);
    },
    playVictory() {
      if (prefs.muted || !ensureContext()) return;
      const t = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        oscNote(f, t + idx * 0.10, idx === 3 ? 0.35 : 0.12, "triangle", 0.28, sfxGain);
      });
    },
  };
})();
