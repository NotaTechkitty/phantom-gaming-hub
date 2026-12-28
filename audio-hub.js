(function () {
  const TRACKS = {
    "neon-pulse": {
      label: "Neon Pulse",
      bpm: 118,
      bassWave: "sawtooth",
      leadWave: "triangle",
      bass: [110, 0, 110, 0, 130.81, 0, 146.83, 0, 98, 0, 98, 0, 130.81, 0, 123.47, 0],
      lead: [440, 523.25, 659.25, 523.25, 440, 523.25, 587.33, 0, 392, 493.88, 587.33, 493.88, 523.25, 587.33, 659.25, 0],
    },
    "cyber-chill": {
      label: "Cyber Chill",
      bpm: 92,
      bassWave: "sine",
      leadWave: "sine",
      bass: [130.81, 0, 0, 0, 164.81, 0, 0, 0, 146.83, 0, 0, 0, 123.47, 0, 0, 0],
      lead: [523.25, 0, 659.25, 0, 783.99, 0, 659.25, 0, 587.33, 0, 698.46, 0, 587.33, 0, 493.88, 0],
    },
    "retro-arcade": {
      label: "Retro Arcade",
      bpm: 132,
      bassWave: "square",
      leadWave: "square",
      bass: [146.83, 146.83, 0, 146.83, 174.61, 174.61, 0, 196, 130.81, 130.81, 0, 130.81, 196, 0, 164.81, 0],
      lead: [587.33, 0, 698.46, 880, 783.99, 0, 698.46, 587.33, 523.25, 0, 659.25, 783.99, 698.46, 659.25, 587.33, 0],
    },
    "midnight-drive": {
      label: "Midnight Drive",
      bpm: 106,
      bassWave: "sawtooth",
      leadWave: "sine",
      bass: [98, 98, 116.54, 98, 130.81, 130.81, 146.83, 130.81, 87.31, 87.31, 98, 87.31, 116.54, 116.54, 130.81, 0],
      lead: [392, 0, 587.33, 0, 466.16, 0, 587.33, 0, 349.23, 0, 523.25, 0, 466.16, 440, 392, 0],
    },
  };

  const K_TRACK = "hub_bgm_track_v1";
  const K_VOL = "hub_bgm_vol_v1";
  const K_MUTED = "hub_bgm_muted_v1";

  let trackId = localStorage.getItem(K_TRACK) || "neon-pulse";
  if (!TRACKS[trackId]) trackId = "neon-pulse";
  let volume = Number(localStorage.getItem(K_VOL));
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) volume = 0.45;
  let muted = localStorage.getItem(K_MUTED) === "1";

  let ctx = null;
  let master = null;
  let timer = null;
  let step = 0;
  let nextTime = 0;

  const triggerBtn = document.getElementById("hub-audio-trigger");
  const triggerIcon = document.getElementById("hub-audio-trigger-icon");
  const dialogEl = document.getElementById("hub-audio-dialog");
  const closeBtn = document.getElementById("hub-audio-close");
  const selectEl = document.getElementById("hub-bgm-select");
  const volEl = document.getElementById("hub-bgm-vol");
  const volPctEl = document.getElementById("hub-bgm-vol-pct");
  const toggleBtn = document.getElementById("hub-bgm-toggle");

  function syncUi() {
    const pct = Math.round(volume * 100);
    const off = muted || volume === 0;
    if (selectEl) selectEl.value = trackId;
    if (volEl) volEl.value = String(pct);
    if (volPctEl) volPctEl.textContent = `${pct}%`;
    if (triggerIcon) triggerIcon.textContent = off ? "🔇" : "🔊";
    if (triggerBtn) triggerBtn.classList.toggle("is-muted", off);
    if (toggleBtn) {
      toggleBtn.textContent = off ? "MUTED" : "ON";
      toggleBtn.setAttribute("aria-label", off ? "Unmute BGM" : "Mute BGM");
      toggleBtn.classList.toggle("is-muted", off);
    }
  }

  function setDialogOpen(open) {
    if (!dialogEl || !triggerBtn) return;
    dialogEl.classList.toggle("hidden", !open);
    triggerBtn.setAttribute("aria-expanded", String(open));
  }

  if (triggerBtn && dialogEl) {
    triggerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setDialogOpen(dialogEl.classList.contains("hidden"));
    });
    if (closeBtn) {
      closeBtn.addEventListener("click", () => setDialogOpen(false));
    }
    document.addEventListener("click", (e) => {
      if (!dialogEl.classList.contains("hidden") && !dialogEl.contains(e.target) && !triggerBtn.contains(e.target)) {
        setDialogOpen(false);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !dialogEl.classList.contains("hidden")) {
        setDialogOpen(false);
      }
    });
  }

  function ensureCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume * 0.25;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function updateGain() {
    if (!master || !ctx) return;
    master.gain.setTargetAtTime(muted ? 0 : volume * 0.25, ctx.currentTime, 0.02);
  }

  function playNote(freq, start, dur, wave, gainAmt) {
    if (!ctx || !master || freq <= 0) return;
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, start);
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(wave === "sawtooth" ? 1300 : 2200, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gainAmt, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(flt);
    flt.connect(g);
    g.connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
    osc.onended = () => {
      osc.disconnect();
      flt.disconnect();
      g.disconnect();
    };
  }

  function tick() {
    if (muted || volume === 0 || document.hidden || !ctx || ctx.state !== "running") return;
    const tr = TRACKS[trackId] || TRACKS["neon-pulse"];
    const stepSec = 60 / tr.bpm / 2;
    while (nextTime < ctx.currentTime + 0.18) {
      const i = step % 16;
      playNote(tr.bass[i], nextTime, stepSec * 0.9, tr.bassWave, 0.24);
      playNote(tr.lead[i], nextTime, stepSec * 0.72, tr.leadWave, 0.14);
      nextTime += stepSec;
      step++;
    }
  }

  function startLoop() {
    if (muted || volume === 0 || document.hidden) return;
    const c = ensureCtx();
    if (!c) return;
    if (!timer) {
      nextTime = c.currentTime + 0.05;
      timer = setInterval(tick, 95);
    }
  }

  function stopLoop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  if (selectEl) {
    selectEl.innerHTML = Object.entries(TRACKS)
      .map(([id, t]) => `<option value="${id}">${t.label}</option>`)
      .join("");
    selectEl.addEventListener("change", () => {
      trackId = selectEl.value;
      step = 0;
      localStorage.setItem(K_TRACK, trackId);
      if (!muted && volume > 0) startLoop();
    });
  }

  if (volEl) {
    volEl.addEventListener("input", () => {
      volume = Math.max(0, Math.min(1, Number(volEl.value) / 100));
      if (volume > 0 && muted) {
        muted = false;
        localStorage.setItem(K_MUTED, "0");
      }
      localStorage.setItem(K_VOL, String(volume));
      ensureCtx();
      updateGain();
      if (!muted && volume > 0) startLoop();
      else stopLoop();
      syncUi();
    });
  }

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      muted = !muted;
      localStorage.setItem(K_MUTED, muted ? "1" : "0");
      ensureCtx();
      updateGain();
      if (muted || volume === 0) stopLoop();
      else startLoop();
      syncUi();
    });
  }

  const unlock = () => {
    if (!muted && volume > 0 && !timer) startLoop();
  };
  document.addEventListener("pointerdown", unlock, { passive: true, once: true });
  document.addEventListener("keydown", unlock, { passive: true, once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else if (!muted && volume > 0 && ctx) startLoop();
  });

  syncUi();
})();
