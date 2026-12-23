import { BRIGHT_PALETTES } from "./config.js";

// Canvas 2D Soap & Splash + Hybrid Sprite Sheet Player

export function createSplashFxEngine({ canvasEl, stageWrapEl, gridEl, spriteProcessor, getSettings }) {
  const fxCtx = canvasEl.getContext("2d");
  const MAX_PARTICLES = 320;
  let stageW = 0;
  let stageH = 0;
  let fxParticles = [];
  let fxRings = [];
  let fxSprites = [];
  let fxLabels = [];
  let fxRafId = null;

  function resizeFxCanvas() {
    const rect = stageWrapEl.getBoundingClientRect();
    stageW = rect.width;
    stageH = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasEl.width = Math.max(1, Math.floor(stageW * dpr));
    canvasEl.height = Math.max(1, Math.floor(stageH * dpr));
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getBubbleCenterRelative(code) {
    const node = gridEl.querySelector(`[data-code="${code}"]`);
    if (!node) return null;
    const wrapRect = stageWrapEl.getBoundingClientRect();
    const r = node.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return {
      x: r.left - wrapRect.left + r.width / 2,
      y: r.top - wrapRect.top + r.height / 2,
      r: r.width / 2,
    };
  }

  // Purely visual nearest-neighbor wave ordering (never modifies RNG deck)
  function orderCodesBySplashWave(codes) {
    if (codes.length <= 2) return [...codes];
    const coords = codes.map((code) => ({ code, pos: getBubbleCenterRelative(code) }));
    const valid = coords.filter((c) => c.pos !== null);
    if (valid.length <= 2) return [...codes];
    const missing = coords.filter((c) => c.pos === null).map((c) => c.code);

    const cx = valid.reduce((s, c) => s + c.pos.x, 0) / valid.length;
    const cy = valid.reduce((s, c) => s + c.pos.y, 0) / valid.length;
    let curIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < valid.length; i++) {
      const d = (valid[i].pos.x - cx) ** 2 + (valid[i].pos.y - cy) ** 2;
      if (d < bestDist) {
        bestDist = d;
        curIdx = i;
      }
    }

    const ordered = [];
    const remaining = [...valid];
    let current = remaining.splice(curIdx, 1)[0];
    ordered.push(current.code);
    while (remaining.length > 0) {
      let nextIdx = 0;
      let minD = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const dx = remaining[i].pos.x - current.pos.x;
        const dy = remaining[i].pos.y - current.pos.y;
        const d = dx * dx + dy * dy;
        if (d < minD) {
          minD = d;
          nextIdx = i;
        }
      }
      current = remaining.splice(nextIdx, 1)[0];
      ordered.push(current.code);
    }
    return ordered.concat(missing);
  }

  function pushParticle(p) {
    if (fxParticles.length >= MAX_PARTICLES) fxParticles.shift();
    fxParticles.push(p);
  }

  function triggerStageWave(isOver = false) {
    if (getSettings().lowFx) return;
    const cls = isOver ? "wave-shake-over" : "wave-shake-soft";
    stageWrapEl.classList.remove("wave-shake-soft", "wave-shake-over", "splash-flash");
    void stageWrapEl.offsetWidth;
    stageWrapEl.classList.add(cls);
    if (isOver) stageWrapEl.classList.add("splash-flash");
    setTimeout(() => {
      stageWrapEl.classList.remove("wave-shake-soft", "wave-shake-over", "splash-flash");
    }, isOver ? 380 : 180);
  }

  function bounceNeighbors(originPos, poppedSet) {
    if (!originPos || getSettings().lowFx) return;
    const radius = originPos.r * 3.1;
    const aliveNodes = gridEl.querySelectorAll(".bubble.alive");
    const wrapRect = stageWrapEl.getBoundingClientRect();
    let pushed = 0;
    for (const node of aliveNodes) {
      if (pushed >= 8) break;
      const code = Number(node.dataset.code);
      if (poppedSet.has(code)) continue;
      const r = node.getBoundingClientRect();
      const cx = r.left - wrapRect.left + r.width / 2;
      const cy = r.top - wrapRect.top + r.height / 2;
      const dx = cx - originPos.x;
      const dy = cy - originPos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 4 && dist <= radius) {
        const strength = (1 - dist / radius) * 5.2;
        const ox = (dx / dist) * strength;
        const oy = (dy / dist) * strength;
        if (typeof node.animate === "function") {
          node.animate(
            [
              { transform: "translate3d(0,0,0) scale(1)" },
              { transform: `translate3d(${ox.toFixed(1)}px, ${oy.toFixed(1)}px, 0) scale(0.94)`, offset: 0.32 },
              { transform: `translate3d(${(-ox * 0.25).toFixed(1)}px, ${(-oy * 0.25).toFixed(1)}px, 0) scale(1.03)`, offset: 0.72 },
              { transform: "translate3d(0,0,0) scale(1)" },
            ],
            { duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        }
        pushed++;
      }
    }
  }

  function spawnMiniBubblesAt(pos, palette, count = 3) {
    if (!pos) return;
    for (let i = 0; i < count; i++) {
      pushParticle({
        kind: "bubble",
        x: pos.x + (Math.random() - 0.5) * pos.r * 0.9,
        y: pos.y + (Math.random() - 0.5) * pos.r * 0.5,
        vx: (Math.random() - 0.5) * 0.8,
        vy: -1.1 - Math.random() * 1.4,
        size: 3.5 + Math.random() * 5,
        phase: Math.random() * Math.PI * 2,
        freq: 0.08 + Math.random() * 0.06,
        color: palette ? palette.deep : "#0ea5e9",
        life: 1.05 + Math.random() * 0.35,
        decay: 0.018 + Math.random() * 0.01,
      });
    }
    startFxLoop();
  }

  function spawnSplashAt(pos, palette, { isOver = false, waveSize = 1, showLabel = true } = {}) {
    if (!pos) return;
    const settings = getSettings();
    const low = settings.lowFx;
    const dense = waveSize > 20;
    const medium = waveSize > 5 && waveSize <= 20;
    const spriteStatus = spriteProcessor.getStatus();
    const useHybrid = settings.fxMode === "hybrid" && spriteStatus.ready && !low;

    // 0. Hybrid 6-frame sprite sheet burst
    if (useHybrid) {
      fxSprites.push({
        x: pos.x,
        y: pos.y,
        baseSize: pos.r * (isOver ? 3.8 : 3.4),
        frameIdx: 0,
        accumMs: 0,
        frameDurMs: isOver ? 110 : dense ? 85 : 100,
        tintKey: palette.name || "Sky",
        tintHex: isOver ? "#f97316" : palette.deep,
        isOver,
        rot: (Math.random() - 0.5) * 0.55,
      });
    }

    // 1. Double iridescent ripple rings
    fxRings.push({
      x: pos.x,
      y: pos.y,
      radius: pos.r * 0.58,
      maxRadius: pos.r * (isOver ? 2.65 : 2.15),
      life: 1,
      maxLife: 1,
      decay: isOver ? 0.024 : 0.028,
      width: isOver ? 4.2 : 3.2,
      color: isOver ? "#f97316" : palette.deep,
      rainbow: false,
    });
    if (!low && !dense) {
      fxRings.push({
        x: pos.x,
        y: pos.y,
        radius: pos.r * 0.4,
        maxRadius: pos.r * (isOver ? 3.2 : 2.55),
        life: 1.08,
        maxLife: 1.08,
        decay: 0.022,
        width: 2.2,
        color: isOver ? "#facc15" : palette.mid,
        rainbow: true,
      });
    }

    // 2. Curved shell film arcs
    const arcCount = useHybrid ? (dense ? 0 : 1) : (low ? 2 : dense ? 2 : medium ? 3 : 4);
    for (let i = 0; i < arcCount; i++) {
      const ang = (Math.PI * 2 * i) / arcCount + (Math.random() - 0.5) * 0.45;
      const spd = 1.4 + Math.random() * (isOver ? 2.2 : 1.6);
      pushParticle({
        kind: "arc",
        x: pos.x + Math.cos(ang) * pos.r * 0.45,
        y: pos.y + Math.sin(ang) * pos.r * 0.45,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: pos.r * (0.45 + Math.random() * 0.2),
        angle: ang,
        span: 0.42 + Math.random() * 0.34,
        spin: (Math.random() - 0.5) * 0.14,
        color: isOver ? (i % 2 === 0 ? "#fb923c" : "#fb7185") : palette.deep,
        life: 1,
        decay: 0.028 + Math.random() * 0.014,
      });
    }

    // 3. Velocity-elongated teardrop water drops
    const dropCount = useHybrid ? (dense ? 1 : 3) : (low ? 2 : dense ? 2 : medium ? 4 : 6);
    for (let i = 0; i < dropCount; i++) {
      const ang = (Math.PI * 2 * i) / dropCount + (Math.random() - 0.5) * 0.5;
      const spd = 2.0 + Math.random() * (isOver ? 3.8 : 2.9);
      pushParticle({
        kind: "drop",
        x: pos.x + Math.cos(ang) * pos.r * 0.25,
        y: pos.y + Math.sin(ang) * pos.r * 0.25,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 1.1,
        size: 2.8 + Math.random() * 2.8,
        color: i % 3 === 0 ? (isOver ? "#fef08a" : "#ffffff") : (isOver ? "#fb923c" : palette.deep),
        rim: isOver ? "#ea580c" : palette.rim,
        life: 1,
        decay: 0.022 + Math.random() * 0.01,
      });
    }

    // 4. Rising soap mist puffs
    const mistCount = low ? 1 : dense ? 1 : medium ? 2 : 3;
    for (let i = 0; i < mistCount; i++) {
      pushParticle({
        kind: "mist",
        x: pos.x + (Math.random() - 0.5) * pos.r * 0.9,
        y: pos.y + (Math.random() - 0.5) * pos.r * 0.7,
        vx: (Math.random() - 0.5) * 0.6,
        vy: -0.6 - Math.random() * 0.85,
        size: pos.r * (0.36 + Math.random() * 0.24),
        color: isOver ? "#ffedd5" : "#ffffff",
        life: 0.95,
        decay: 0.026 + Math.random() * 0.012,
      });
    }

    // 5. Rising mini hollow soap bubbles
    const miniCount = low ? 0 : dense ? 1 : medium ? 2 : 3;
    for (let i = 0; i < miniCount; i++) {
      pushParticle({
        kind: "bubble",
        x: pos.x + (Math.random() - 0.5) * pos.r,
        y: pos.y + (Math.random() - 0.5) * pos.r * 0.6,
        vx: (Math.random() - 0.5) * 0.7,
        vy: -1.0 - Math.random() * 1.4,
        size: 3.2 + Math.random() * 4.5,
        phase: Math.random() * Math.PI * 2,
        freq: 0.09 + Math.random() * 0.05,
        color: isOver ? "#f97316" : palette.deep,
        life: 1.05 + Math.random() * 0.25,
        decay: 0.022 + Math.random() * 0.01,
      });
    }

    // 6. 4-point sparkles
    if (!low && !dense) {
      const sparkCount = isOver ? 3 : 2;
      for (let i = 0; i < sparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.2 + Math.random() * 2.0;
        pushParticle({
          kind: "spark",
          x: pos.x,
          y: pos.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.5,
          size: 4 + Math.random() * 4,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.14,
          color: isOver ? "#f59e0b" : (i === 0 ? "#0ea5e9" : "#f472b6"),
          life: 1,
          decay: 0.042,
        });
      }
    }

    if (!low && showLabel && fxLabels.length < 6) {
      const words = isOver ? ["SPLASH!", "FOAM!"] : ["POP!", "BLOOP!", "PLOP!"];
      fxLabels.push({
        x: pos.x,
        y: pos.y - pos.r * 0.55,
        text: words[Math.floor(Math.random() * words.length)],
        color: isOver ? "#ea580c" : "#0284c7",
        size: 13,
        big: false,
        life: 1,
        decay: 0.032,
      });
    }
    startFxLoop();
  }

  function spawnComboBadge(cx, cy, text, isOver = false) {
    if (getSettings().lowFx) return;
    fxLabels.push({
      x: cx,
      y: cy,
      text,
      color: isOver ? "#ea580c" : "#0284c7",
      size: 22,
      big: true,
      life: 1.35,
      decay: 0.018,
    });
    startFxLoop();
  }

  function spawnTidalRing(cx, cy, maxR, isOver = false) {
    fxRings.push({
      x: cx,
      y: cy,
      radius: 18,
      maxRadius: maxR,
      life: 1.15,
      maxLife: 1.15,
      decay: 0.025,
      width: isOver ? 7 : 5,
      color: isOver ? "#fb923c" : "#38bdf8",
      rainbow: true,
    });
    startFxLoop();
  }

  function drawFourPointStar(ctx, x, y, r, rot, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 === 0 ? r : r * 0.3;
      const a = (Math.PI * i) / 4;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function stopFxLoop() {
    if (fxRafId !== null) {
      cancelAnimationFrame(fxRafId);
      fxRafId = null;
    }
    fxParticles = [];
    fxRings = [];
    fxSprites = [];
    fxLabels = [];
    if (stageW > 0 && stageH > 0) {
      fxCtx.clearRect(0, 0, stageW, stageH);
    }
  }

  function startFxLoop() {
    if (fxRafId !== null) return;
    resizeFxCanvas();
    let lastTickTime = performance.now();
    const tick = (nowTime) => {
      const dtMs = Math.min(50, Math.max(0, (nowTime ?? performance.now()) - lastTickTime));
      lastTickTime = nowTime ?? performance.now();
      const step = dtMs / 16.667;
      fxCtx.clearRect(0, 0, stageW, stageH);

      // 1. Soap ripple rings
      for (let i = fxRings.length - 1; i >= 0; i--) {
        const r = fxRings[i];
        const t = Math.min(1, 1 - r.life / (r.maxLife || 1));
        const eased = 1 - Math.pow(1 - Math.max(0, t), 2.4);
        const curR = r.radius + (r.maxRadius - r.radius) * eased;
        const alpha = Math.max(0, Math.min(1, r.life));
        fxCtx.save();
        fxCtx.globalAlpha = alpha * 0.85;
        if (r.rainbow) {
          const g = fxCtx.createLinearGradient(r.x - curR, r.y - curR, r.x + curR, r.y + curR);
          g.addColorStop(0, "#38bdf8");
          g.addColorStop(0.35, "#f472b6");
          g.addColorStop(0.68, "#facc15");
          g.addColorStop(1, "#34d399");
          fxCtx.strokeStyle = g;
        } else {
          fxCtx.strokeStyle = r.color;
        }
        fxCtx.lineWidth = Math.max(0.8, r.width * alpha);
        fxCtx.beginPath();
        fxCtx.arc(r.x, r.y, curR, 0, Math.PI * 2);
        fxCtx.stroke();
        fxCtx.restore();
        r.life -= r.decay * step;
        if (r.life <= 0) fxRings.splice(i, 1);
      }

      // 1b. Hybrid Sprite Sheet frames
      const spriteStatus = spriteProcessor.getStatus();
      const shouldTint = Boolean(getSettings().tintSprite);
      for (let i = fxSprites.length - 1; i >= 0; i--) {
        const sp = fxSprites[i];
        sp.accumMs += dtMs;
        while (sp.accumMs >= sp.frameDurMs) {
          sp.accumMs -= sp.frameDurMs;
          sp.frameIdx++;
        }
        if (sp.frameIdx >= spriteStatus.frames.length) {
          fxSprites.splice(i, 1);
          continue;
        }
        const frameCanvas = spriteProcessor.getTintedSpriteFrame(
          sp.frameIdx,
          sp.tintKey,
          sp.tintHex,
          sp.isOver,
          shouldTint
        );
        if (frameCanvas) {
          const progress = sp.frameIdx / Math.max(1, spriteStatus.frames.length - 1);
          const drawSize = sp.baseSize * (0.94 + progress * 0.24);
          const alpha = sp.frameIdx === spriteStatus.frames.length - 1 ? 0.72 : 1;
          fxCtx.save();
          fxCtx.globalAlpha = alpha;
          fxCtx.translate(sp.x, sp.y);
          fxCtx.rotate(sp.rot);
          fxCtx.drawImage(frameCanvas, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          fxCtx.restore();
        }
      }

      // 2. Particles
      for (let i = fxParticles.length - 1; i >= 0; i--) {
        const p = fxParticles[i];
        const alpha = Math.max(0, Math.min(1, p.life));

        if (p.kind === "mist") {
          p.x += p.vx * step;
          p.y += p.vy * step;
          p.size += 0.25 * step;
          fxCtx.save();
          fxCtx.globalAlpha = alpha * 0.55;
          fxCtx.fillStyle = p.color;
          fxCtx.beginPath();
          fxCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          fxCtx.fill();
          fxCtx.restore();
        } else if (p.kind === "arc") {
          p.x += p.vx * step;
          p.y += p.vy * step;
          const damp = Math.pow(0.94, step);
          p.vx *= damp;
          p.vy *= damp;
          p.radius += 0.7 * step;
          p.angle += p.spin * step;
          fxCtx.save();
          fxCtx.globalAlpha = alpha * 0.92;
          fxCtx.strokeStyle = p.color;
          fxCtx.lineWidth = Math.max(1, 3.2 * alpha);
          fxCtx.lineCap = "round";
          fxCtx.beginPath();
          fxCtx.arc(p.x, p.y, p.radius, p.angle - p.span, p.angle + p.span);
          fxCtx.stroke();
          fxCtx.restore();
        } else if (p.kind === "drop") {
          p.x += p.vx * step;
          p.y += p.vy * step;
          p.vy += 0.16 * step;
          const damp = Math.pow(0.97, step);
          p.vx *= damp;
          const spd = Math.hypot(p.vx, p.vy);
          const ang = Math.atan2(p.vy, p.vx);
          const len = p.size * (1.2 + Math.min(1.6, spd * 0.26));
          const w = Math.max(1.2, p.size * 0.62 * alpha);
          fxCtx.save();
          fxCtx.translate(p.x, p.y);
          fxCtx.rotate(ang);
          fxCtx.globalAlpha = alpha;
          fxCtx.fillStyle = p.color;
          fxCtx.beginPath();
          fxCtx.moveTo(len * 0.6, 0);
          fxCtx.quadraticCurveTo(0, w, -len * 0.85, 0);
          fxCtx.quadraticCurveTo(0, -w, len * 0.6, 0);
          fxCtx.closePath();
          fxCtx.fill();
          if (p.color === "#ffffff") {
            fxCtx.strokeStyle = p.rim;
            fxCtx.lineWidth = 0.9;
            fxCtx.stroke();
          }
          fxCtx.restore();
        } else if (p.kind === "bubble") {
          p.phase += p.freq * step;
          p.x += (p.vx + Math.sin(p.phase) * 0.45) * step;
          p.y += p.vy * step;
          p.vy *= Math.pow(0.992, step);
          const r = p.size * (0.7 + 0.3 * alpha);
          fxCtx.save();
          fxCtx.globalAlpha = alpha * 0.9;
          fxCtx.fillStyle = "rgba(255, 255, 255, 0.35)";
          fxCtx.beginPath();
          fxCtx.arc(p.x, p.y, r, 0, Math.PI * 2);
          fxCtx.fill();
          fxCtx.strokeStyle = p.color;
          fxCtx.lineWidth = 1.4;
          fxCtx.stroke();
          fxCtx.strokeStyle = "#ffffff";
          fxCtx.lineWidth = 1.1;
          fxCtx.beginPath();
          fxCtx.arc(p.x, p.y, r * 0.68, -Math.PI * 0.85, -Math.PI * 0.4);
          fxCtx.stroke();
          fxCtx.restore();
        } else if (p.kind === "spark") {
          p.x += p.vx * step;
          p.y += p.vy * step;
          const damp = Math.pow(0.94, step);
          p.vx *= damp;
          p.vy *= damp;
          p.rot += p.spin * step;
          fxCtx.save();
          fxCtx.globalAlpha = alpha;
          drawFourPointStar(fxCtx, p.x, p.y, p.size * alpha, p.rot, p.color);
          fxCtx.restore();
        }

        p.life -= (p.decay || 0.04) * step;
        if (p.life <= 0) fxParticles.splice(i, 1);
      }

      // 3. Labels & Combo Badges
      for (let i = fxLabels.length - 1; i >= 0; i--) {
        const lb = fxLabels[i];
        lb.y -= (lb.big ? 0.55 : 0.9) * step;
        const alpha = Math.max(0, Math.min(1, lb.life));
        fxCtx.save();
        fxCtx.globalAlpha = alpha;
        if (lb.big) {
          const scale = lb.life > 1.15 ? 1 + (1.35 - lb.life) * 1.1 : 1;
          fxCtx.translate(lb.x, lb.y);
          fxCtx.scale(scale, scale);
          fxCtx.font = `700 ${lb.size}px Fredoka, Nunito, sans-serif`;
          fxCtx.textAlign = "center";
          fxCtx.textBaseline = "middle";
          fxCtx.lineJoin = "round";
          fxCtx.lineWidth = 7;
          fxCtx.strokeStyle = "rgba(15, 23, 42, 0.22)";
          fxCtx.strokeText(lb.text, 0, 3);
          fxCtx.strokeStyle = "#ffffff";
          fxCtx.strokeText(lb.text, 0, 0);
          fxCtx.fillStyle = lb.color;
          fxCtx.fillText(lb.text, 0, 0);
        } else {
          fxCtx.font = `700 ${lb.size}px Fredoka, Nunito, sans-serif`;
          fxCtx.textAlign = "center";
          fxCtx.lineJoin = "round";
          fxCtx.lineWidth = 4;
          fxCtx.strokeStyle = "#ffffff";
          fxCtx.strokeText(lb.text, lb.x, lb.y);
          fxCtx.fillStyle = lb.color;
          fxCtx.fillText(lb.text, lb.x, lb.y);
        }
        fxCtx.restore();
        lb.life -= (lb.decay || 0.032) * step;
        if (lb.life <= 0) fxLabels.splice(i, 1);
      }

      if (fxRings.length || fxSprites.length || fxParticles.length || fxLabels.length) {
        fxRafId = requestAnimationFrame(tick);
      } else {
        fxCtx.clearRect(0, 0, stageW, stageH);
        fxRafId = null;
      }
    };
    fxRafId = requestAnimationFrame(tick);
  }

  function fireConfettiBurst() {
    if (getSettings().lowFx) return;
    const rect = stageWrapEl.getBoundingClientRect();
    spawnTidalRing(rect.width * 0.5, rect.height * 0.45, Math.min(rect.width, rect.height) * 0.55, false);
    for (let i = 0; i < 24; i++) {
      const pal = BRIGHT_PALETTES[i % BRIGHT_PALETTES.length];
      pushParticle({
        kind: "bubble",
        x: rect.width * (0.1 + Math.random() * 0.8),
        y: rect.height * (0.5 + Math.random() * 0.35),
        vx: (Math.random() - 0.5) * 2.2,
        vy: -1.8 - Math.random() * 2.4,
        size: 5 + Math.random() * 7,
        phase: Math.random() * Math.PI * 2,
        freq: 0.08 + Math.random() * 0.05,
        color: pal.deep,
        life: 1.55 + Math.random() * 0.45,
        decay: 0.015,
      });
    }
    for (let i = 0; i < 18; i++) {
      const pal = BRIGHT_PALETTES[(i + 3) % BRIGHT_PALETTES.length];
      pushParticle({
        kind: "spark",
        x: rect.width * (0.15 + Math.random() * 0.7),
        y: rect.height * (0.2 + Math.random() * 0.4),
        vx: (Math.random() - 0.5) * 4,
        vy: -2 - Math.random() * 3,
        size: 6 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.14,
        color: pal.deep,
        life: 1.2 + Math.random() * 0.4,
        decay: 0.022,
      });
    }
    startFxLoop();
  }

  return {
    resizeFxCanvas,
    getBubbleCenterRelative,
    orderCodesBySplashWave,
    triggerStageWave,
    bounceNeighbors,
    spawnMiniBubblesAt,
    spawnSplashAt,
    spawnComboBadge,
    spawnTidalRing,
    startFxLoop,
    stopFxLoop,
    fireConfettiBurst,
  };
}
