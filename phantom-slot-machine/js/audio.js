(() => {
  'use strict';

  const MUTE_STORAGE_KEY = 'phantom_slot_muted';

  // Centralized sound asset map (replace files in ./sounds/ anytime)
  const SOUND_FILES = Object.freeze({
    click: './sounds/click.mp3',
    lever: './sounds/lever.mp3',
    tick: './sounds/tick.mp3',
    lock: './sounds/lock.mp3',
    win: './sounds/win.mp3'
  });

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = this._loadMuted();
      this.tickTimer = null;
      this.buffers = Object.create(null);
      this.preloadStarted = false;
      this._bindFirstInteraction();
    }

    _loadMuted() {
      try {
        return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
      } catch {
        return false;
      }
    }

    _saveMuted() {
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, String(this.muted));
      } catch {
        // Ignore storage errors
      }
    }

    _bindFirstInteraction() {
      const unlock = () => {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        this.preload();
      };
      window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
      window.addEventListener('keydown', unlock, { capture: true, passive: true });
    }

    _ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    init() {
      if (this.muted) return null;
      const ctx = this._ensureContext();
      if (ctx && !this.preloadStarted) {
        this.preload();
      }
      return ctx;
    }

    // Preload all SOUND_FILES into decoded AudioBuffers once on first user gesture
    preload() {
      if (this.preloadStarted) return;
      const ctx = this._ensureContext();
      if (!ctx) return;
      this.preloadStarted = true;

      const entries = Object.entries(SOUND_FILES);
      for (const [key, url] of entries) {
        this._loadBuffer(ctx, key, url);
      }
    }

    async _loadBuffer(ctx, key, url) {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          this.buffers[key] = null;
          return;
        }
        const arrayBuf = await response.arrayBuffer();
        if (!arrayBuf || arrayBuf.byteLength === 0) {
          this.buffers[key] = null;
          return;
        }
        this.buffers[key] = await ctx.decodeAudioData(arrayBuf);
      } catch {
        // Missing file, empty file, CORS on file://, or decode error -> Web Audio fallback
        this.buffers[key] = null;
      }
    }

    _playBuffer(key, volume = 1, playbackRate = 1) {
      if (this.muted) return false;
      const buffer = this.buffers[key];
      if (!buffer) return false;
      const ctx = this.init();
      if (!ctx) return false;

      try {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = buffer;
        source.playbackRate.value = playbackRate;
        gain.gain.value = volume;
        source.connect(gain).connect(ctx.destination);
        source.onended = () => {
          source.disconnect();
          gain.disconnect();
        };
        source.start(0);
        return true;
      } catch {
        return false;
      }
    }

    isMuted() {
      return this.muted;
    }

    setMuted(val) {
      this.muted = Boolean(val);
      this._saveMuted();
      if (this.muted) this.stopSpinTicks();
    }

    toggleMuted() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    // Subtle soft UI blip
    playUiClick() {
      if (this._playBuffer('click', 0.65, 1)) return;
      const ctx = this.init();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.045);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    // Heavy low-mid metallic clunk + spring release click (~500ms) synced to 950ms lever pull
    playLeverPull() {
      if (this._playBuffer('lever', 0.9, 1)) return;
      const ctx = this.init();
      if (!ctx) return;

      const now = ctx.currentTime;

      // Pull-down mechanical clunk
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(56, now + 0.32);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);

      // Crisp spring release click as lever returns up (~500ms)
      const click = ctx.createOscillator();
      const cGain = ctx.createGain();
      click.type = 'sine';
      click.frequency.setValueAtTime(1050, now + 0.5);
      click.frequency.exponentialRampToValueAtTime(380, now + 0.62);
      cGain.gain.setValueAtTime(0.08, now + 0.5);
      cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.64);
      click.connect(cGain).connect(ctx.destination);
      click.start(now + 0.5);
      click.stop(now + 0.66);
    }

    // Soft mechanical tick while reels spin
    playTick() {
      if (this._playBuffer('tick', 0.45, 0.95 + Math.random() * 0.1)) return;
      const ctx = this.init();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360 + Math.random() * 60, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.025);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    }

    startSpinTicks(durationMs) {
      this.stopSpinTicks();
      const start = performance.now();
      const scheduleNext = () => {
        const elapsed = performance.now() - start;
        if (elapsed >= durationMs - 120 || this.muted) {
          this.stopSpinTicks();
          return;
        }
        this.playTick();
        const progress = Math.min(1, elapsed / durationMs);
        const delay = 62 + progress * 115;
        this.tickTimer = setTimeout(scheduleNext, delay);
      };
      this.tickTimer = setTimeout(scheduleNext, 160);
    }

    stopSpinTicks() {
      if (this.tickTimer) {
        clearTimeout(this.tickTimer);
        this.tickTimer = null;
      }
    }

    // Rising-pitch metallic thock + neon chime as each reel locks left-to-right
    playReelLock(index, total) {
      const ratio = total > 1 ? index / (total - 1) : 0;
      const playbackRate = 1 + ratio * 0.35;
      if (this._playBuffer('lock', 0.88, playbackRate)) return;

      const ctx = this.init();
      if (!ctx) return;

      const now = ctx.currentTime;
      const baseFreq = 440 * Math.pow(2, (ratio * 7) / 12);

      const thock = ctx.createOscillator();
      const tGain = ctx.createGain();
      thock.type = 'triangle';
      thock.frequency.setValueAtTime(180, now);
      thock.frequency.exponentialRampToValueAtTime(75, now + 0.07);
      tGain.gain.setValueAtTime(0.14, now);
      tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      thock.connect(tGain).connect(ctx.destination);
      thock.start(now);
      thock.stop(now + 0.09);

      const chime = ctx.createOscillator();
      const cGain = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(baseFreq, now);
      cGain.gain.setValueAtTime(0.11, now);
      cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      chime.connect(cGain).connect(ctx.destination);
      chime.start(now);
      chime.stop(now + 0.24);
    }

    // Bright arcade victory chord when all reels finish
    playWin() {
      if (this._playBuffer('win', 0.9, 1)) return;
      const ctx = this.init();
      if (!ctx) return;

      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      for (let idx = 0; idx < notes.length; idx++) {
        const t = now + idx * 0.065;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(notes[idx], t);
        gain.gain.setValueAtTime(0.1, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.44);
      }
    }
  }

  window.PhantomSlot = window.PhantomSlot || {};
  window.PhantomSlot.SOUND_FILES = SOUND_FILES;
  window.PhantomSlot.SoundEngine = SoundEngine;
})();
