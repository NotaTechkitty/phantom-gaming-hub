// Web Audio API engine (Pop + Ambient/Cluster Bubbling + Chimes)

export function createAudioEngine(getConfig) {
  let audioCtx = null;
  let noiseBuffer = null;
  let audioUnlocked = false;
  let ambientBubbleTimer = null;

  function getNoiseBuffer(ctx) {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 0.32);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
    return buf;
  }

  function ensureAudio() {
    const cfg = getConfig();
    if (!cfg.soundOn) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        audioCtx = new AC({ latencyHint: "interactive" });
      } catch {
        audioCtx = new AC();
      }
      // Pre-warm noise buffer immediately to avoid allocation stall on first pop
      getNoiseBuffer(audioCtx);
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    audioUnlocked = true;
    return audioCtx;
  }

  function playPopSound(progress = 0, isOver = false, delaySec = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime + Math.max(0, delaySec);
    const jitter = (Math.random() - 0.5) * 45;

    // 1. Upward sine chirp
    const osc = ctx.createOscillator();
    const gOsc = ctx.createGain();
    osc.type = "sine";
    const fStart = Math.max(240, (isOver ? 290 : 380) + progress * 190 + jitter);
    const fEnd = isOver ? fStart * 2.35 : fStart * 2.95;
    const dur = isOver ? 0.095 : 0.068;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.exponentialRampToValueAtTime(fEnd, now + dur);
    gOsc.gain.setValueAtTime(0.001, now);
    gOsc.gain.linearRampToValueAtTime(isOver ? 0.17 : 0.13, now + 0.006);
    gOsc.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.014);
    osc.connect(gOsc);
    gOsc.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.025);

    // 2. Bandpass / Lowpass white noise burst
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = isOver ? "lowpass" : "bandpass";
    filter.frequency.setValueAtTime(isOver ? 1650 : 2100 + Math.random() * 900, now);
    if (isOver) {
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.16);
    } else {
      filter.Q.setValueAtTime(2.3, now);
    }
    const gNoise = ctx.createGain();
    const nDur = isOver ? 0.16 : 0.042;
    gNoise.gain.setValueAtTime(isOver ? 0.18 : 0.11, now);
    gNoise.gain.exponentialRampToValueAtTime(0.001, now + nDur);
    noise.connect(filter);
    filter.connect(gNoise);
    gNoise.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + nDur + 0.015);

    // 3. Droplet plink
    if (!isOver && Math.random() < 0.36) {
      const drop = ctx.createOscillator();
      const gDrop = ctx.createGain();
      const t0 = now + 0.036 + Math.random() * 0.03;
      const df = 920 + Math.random() * 520;
      drop.type = "sine";
      drop.frequency.setValueAtTime(df, t0);
      drop.frequency.exponentialRampToValueAtTime(df * 1.45, t0 + 0.045);
      gDrop.gain.setValueAtTime(0.001, t0);
      gDrop.gain.linearRampToValueAtTime(0.045, t0 + 0.005);
      gDrop.gain.exponentialRampToValueAtTime(0.001, t0 + 0.055);
      drop.connect(gDrop);
      gDrop.connect(ctx.destination);
      drop.start(t0);
      drop.stop(t0 + 0.065);
    }
  }

  function playBubbleBloop({ pitchShift = 1, volume = 0.09, delay = 0, duration = 0.075 } = {}) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startFreq = (210 + Math.random() * 140) * pitchShift;
    const endFreq = startFreq * (2.25 + Math.random() * 0.65);

    osc.type = "sine";
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);

    gain.gain.setValueAtTime(0.0008, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + Math.min(0.014, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration + 0.015);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.025);
  }

  function playBubblingCluster(count = 5, baseVolume = 0.07, spreadMs = 280) {
    const cfg = getConfig();
    if (!cfg.soundOn) return;
    ensureAudio();
    for (let i = 0; i < count; i++) {
      const t = (i / Math.max(1, count)) * (spreadMs / 1000) + Math.random() * 0.04;
      const pitchShift = 0.88 + (i / Math.max(1, count)) * 0.6 + (Math.random() - 0.5) * 0.14;
      const vol = baseVolume * (0.7 + Math.random() * 0.5);
      playBubbleBloop({
        pitchShift,
        volume: vol,
        delay: t,
        duration: 0.055 + Math.random() * 0.045,
      });
    }
  }

  function stopAmbientBubbling() {
    if (ambientBubbleTimer) {
      clearTimeout(ambientBubbleTimer);
      ambientBubbleTimer = null;
    }
  }

  function scheduleAmbientBubbling() {
    stopAmbientBubbling();
    const delayMs = 2800 + Math.random() * 3400;
    ambientBubbleTimer = setTimeout(() => {
      const cfg = getConfig();
      if (
        audioUnlocked &&
        cfg.soundOn &&
        cfg.ambientBubble &&
        !document.hidden &&
        !cfg.isAnimating
      ) {
        const count = Math.random() < 0.35 ? 2 : 1;
        playBubblingCluster(count, 0.036, 160);
      }
      scheduleAmbientBubbling();
    }, delayMs);
  }

  function playChime(notes = [523.25, 659.25, 783.99]) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.001, now + i * 0.09);
      gain.gain.linearRampToValueAtTime(0.11, now + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.5);
    });
  }

  function playTwistAlert() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.32);
    gain.gain.setValueAtTime(0.17, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);

    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.28);
    filter.Q.setValueAtTime(1.1, now);
    const gN = ctx.createGain();
    gN.gain.setValueAtTime(0.12, now);
    gN.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
    noise.connect(filter);
    filter.connect(gN);
    gN.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.3);

    playBubblingCluster(5, 0.065, 280);
  }

  function playVictoryFanfare() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Triumphant brass fanfare motif: C5 -> E5 -> G5 -> C6 (with warm chord)
    const notes = [
      { freq: 523.25, t: 0.0, dur: 0.14, vol: 0.12 },
      { freq: 659.25, t: 0.14, dur: 0.14, vol: 0.13 },
      { freq: 783.99, t: 0.28, dur: 0.14, vol: 0.14 },
      { freq: 1046.5, t: 0.44, dur: 0.85, vol: 0.16 },
    ];

    const playBrassNote = (freq, startOffset, dur, vol) => {
      const t0 = now + startOffset;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(1.8, t0);
      filter.frequency.setValueAtTime(850, t0);
      filter.frequency.exponentialRampToValueAtTime(2800, t0 + 0.05);
      filter.frequency.exponentialRampToValueAtTime(1600, t0 + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.025);
      g.gain.setValueAtTime(vol * 0.88, t0 + dur * 0.65);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur + 0.08);

      filter.connect(g);
      g.connect(ctx.destination);

      [-4, 4].forEach((detune) => {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, t0);
        osc.detune.setValueAtTime(detune, t0);
        osc.connect(filter);
        osc.start(t0);
        osc.stop(t0 + dur + 0.1);
      });
    };

    notes.forEach((n) => playBrassNote(n.freq, n.t, n.dur, n.vol));
    // Supporting harmony on final sustained note
    playBrassNote(523.25, 0.44, 0.8, 0.07);
    playBrassNote(659.25, 0.44, 0.8, 0.07);
    playBrassNote(783.99, 0.44, 0.8, 0.07);
  }

  function playApplause(durationSec = 4.2) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const buf = getNoiseBuffer(ctx);
    const totalClaps = 72;

    for (let i = 0; i < totalClaps; i++) {
      const progress = i / totalClaps;
      const t0 = now + 0.08 + progress * (durationSec - 0.25) + (Math.random() - 0.5) * 0.04;
      const envFade = progress < 0.2 ? 0.6 + progress * 2 : Math.max(0.15, 1 - (progress - 0.2) * 1.05);

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1150 + Math.random() * 1250, t0);
      filter.Q.setValueAtTime(1.1 + Math.random() * 0.9, t0);

      const g = ctx.createGain();
      const peak = (0.065 + Math.random() * 0.055) * envFade;
      g.gain.setValueAtTime(0.0008, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.055 + Math.random() * 0.045);

      src.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + 0.12);
    }
  }

  return {
    ensureAudio,
    getNoiseBuffer,
    playPopSound,
    playBubbleBloop,
    playBubblingCluster,
    scheduleAmbientBubbling,
    stopAmbientBubbling,
    playChime,
    playTwistAlert,
    playVictoryFanfare,
    playApplause,
  };
}
