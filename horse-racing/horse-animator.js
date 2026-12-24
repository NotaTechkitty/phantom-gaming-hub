/**
 * Mecha Horse Animation State Machine
 * - Matches `assets/horse racing/mecha-horse-atlas.json` (4x4 atlas, 256x224 cells, bottom-center pivot).
 * - Smoothly transitions between:
 *   - `run` (row 0, frames [0,1,2,3], 10 fps, loop, phase-synced with `boost`)
 *   - `boost` (row 1, frames [0,1,2,3], 12 fps, loop, phase-synced with `run`)
 *   - `meteor_hit` (row 2, frames [0,1,2,3], 8 fps, one-shot -> auto-transitions to `stunned`)
 *   - `stunned` (row 3, introFrames [0,1] -> loopFrames [2,3], 6 fps)
 */

(function (global) {
  const DEFAULT_ATLAS_CONFIG = {
    atlas: "assets/horse racing/mecha-horse-atlas.webp",
    width: 1024,
    height: 896,
    cols: 4,
    rows: 4,
    cellWidth: 256,
    cellHeight: 224,
    anchor: "bottom-center",
    pivot: {
      x: 128,
      y: 216,
      u: 0.5,
      v: 216 / 224
    },
    baselineY: 216,
    states: {
      run: {
        row: 0,
        fps: 10,
        frames: [0, 1, 2, 3],
        loop: true
      },
      boost: {
        row: 1,
        fps: 12,
        frames: [0, 1, 2, 3],
        loop: true
      },
      meteor_hit: {
        row: 2,
        fps: 8,
        frames: [0, 1, 2, 3],
        loop: false,
        next: "stunned"
      },
      stunned: {
        row: 3,
        fps: 6,
        introFrames: [0, 1],
        loopFrames: [2, 3],
        loop: true
      }
    }
  };

  function isLocomotionState(name) {
    return name === "run" || name === "boost";
  }

  class MechaHorseStateMachine {
    constructor(config, initialState, phaseOffset) {
      this.config = config || DEFAULT_ATLAS_CONFIG;
      this.states = this.config.states || DEFAULT_ATLAS_CONFIG.states;
      this.cellWidth = this.config.cellWidth || 256;
      this.cellHeight = this.config.cellHeight || 224;
      this.pivot = this.config.pivot || DEFAULT_ATLAS_CONFIG.pivot;

      const startState = initialState && this.states[initialState] ? initialState : "run";
      this.state = startState;
      this.phase = "loop";
      this.stepIndex = 0;
      this.frameTimer = 0;
      this.completed = false;

      this._initStatePhase(startState);

      if (typeof phaseOffset === "number" && phaseOffset > 0 && isLocomotionState(startState)) {
        const def = this.states[startState];
        const frames = this._getActiveFrames();
        const fps = def.fps || 10;
        const pos = phaseOffset % frames.length;
        this.stepIndex = Math.floor(pos);
        this.frameTimer = (pos - this.stepIndex) / fps;
      }
    }

    _initStatePhase(stateName) {
      const def = this.states[stateName];
      if (!def) return;
      if (Array.isArray(def.introFrames) && def.introFrames.length > 0) {
        this.phase = "intro";
      } else if (def.loop === false) {
        this.phase = "oneshot";
      } else {
        this.phase = "loop";
      }
      this.completed = false;
    }

    _getActiveFrames() {
      const def = this.states[this.state];
      if (!def) return [0];
      if (this.phase === "intro" && Array.isArray(def.introFrames) && def.introFrames.length > 0) {
        return def.introFrames;
      }
      if (Array.isArray(def.loopFrames) && def.loopFrames.length > 0) {
        return def.loopFrames;
      }
      return Array.isArray(def.frames) && def.frames.length > 0 ? def.frames : [0];
    }

    setState(nextState, options) {
      if (!this.states[nextState]) return this;
      const force = Boolean(options && options.force);
      if (nextState === this.state && !force) return this;

      const prevState = this.state;
      const prevDef = this.states[prevState];
      const nextDef = this.states[nextState];

      // Preserve stride cycle phase when switching smoothly between run <-> boost
      if (!force && isLocomotionState(prevState) && isLocomotionState(nextState)) {
        const prevFrames = this._getActiveFrames();
        const prevFps = prevDef.fps || 10;
        const norm = ((this.stepIndex + this.frameTimer * prevFps) % prevFrames.length) / prevFrames.length;

        this.state = nextState;
        this._initStatePhase(nextState);

        const nextFrames = this._getActiveFrames();
        const nextFps = nextDef.fps || 12;
        const newPos = norm * nextFrames.length;
        this.stepIndex = Math.floor(newPos) % nextFrames.length;
        this.frameTimer = (newPos - Math.floor(newPos)) / nextFps;
        return this;
      }

      this.state = nextState;
      this.stepIndex = 0;
      this.frameTimer = 0;
      this._initStatePhase(nextState);
      return this;
    }

    triggerMeteorHit() {
      return this.setState("meteor_hit", { force: true });
    }

    update(dt, speedScale) {
      const safeDt = dt > 0 ? dt : 0;
      if (safeDt === 0) return this;

      const isLoco = isLocomotionState(this.state);
      const scale = isLoco
        ? (typeof speedScale === "number" ? Math.max(0, speedScale) : 1)
        : 1;
      const effectiveDt = safeDt * scale;
      if (effectiveDt <= 0) return this;

      this.frameTimer += effectiveDt;

      // Guard against huge dt spikes causing excessive iterations
      let safety = 0;
      while (safety < 32) {
        safety += 1;
        const def = this.states[this.state];
        if (!def) break;

        const fps = def.fps || 8;
        const frameDuration = 1 / fps;
        if (this.frameTimer < frameDuration) break;

        const frames = this._getActiveFrames();
        if (this.phase === "oneshot") {
          if (this.stepIndex + 1 < frames.length) {
            this.frameTimer -= frameDuration;
            this.stepIndex += 1;
          } else if (def.next && this.states[def.next]) {
            this.frameTimer -= frameDuration;
            const remainder = Math.max(0, this.frameTimer);
            this.setState(def.next, { force: true });
            this.frameTimer = remainder;
          } else {
            this.stepIndex = frames.length - 1;
            this.frameTimer = 0;
            this.completed = true;
            break;
          }
        } else if (this.phase === "intro") {
          this.frameTimer -= frameDuration;
          if (this.stepIndex + 1 < frames.length) {
            this.stepIndex += 1;
          } else {
            this.phase = "loop";
            this.stepIndex = 0;
          }
        } else {
          this.frameTimer -= frameDuration;
          this.stepIndex = (this.stepIndex + 1) % frames.length;
        }
      }

      return this;
    }

    getFrame() {
      const def = this.states[this.state] || this.states.run;
      const frames = this._getActiveFrames();
      const col = frames[Math.min(this.stepIndex, frames.length - 1)] || 0;
      const row = def.row || 0;
      return {
        state: this.state,
        phase: this.phase,
        row,
        col,
        sx: col * this.cellWidth,
        sy: row * this.cellHeight,
        sw: this.cellWidth,
        sh: this.cellHeight,
        pivotU: this.pivot.u,
        pivotV: this.pivot.v,
        completed: this.completed
      };
    }

    draw(ctx, atlasImage, x, y, drawWidth, drawHeight) {
      if (!ctx || !atlasImage) return;
      const frame = this.getFrame();
      const w = drawWidth || this.cellWidth;
      const h = drawHeight || Math.round(w * (this.cellHeight / this.cellWidth));
      const drawX = Math.round(x - w * frame.pivotU);
      const drawY = Math.round(y - h * frame.pivotV);
      ctx.drawImage(atlasImage, frame.sx, frame.sy, frame.sw, frame.sh, drawX, drawY, w, h);
    }
  }

  const MechaHorseAnimator = {
    DEFAULT_ATLAS_CONFIG,
    MechaHorseStateMachine,
    create(initialState, phaseOffset, config) {
      return new MechaHorseStateMachine(config || DEFAULT_ATLAS_CONFIG, initialState, phaseOffset);
    }
  };

  global.MechaHorseAnimator = MechaHorseAnimator;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = MechaHorseAnimator;
  }
})(typeof window !== "undefined" ? window : globalThis);
