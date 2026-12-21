(() => {
  'use strict';

  const LOGICAL_W = 1280;
  const LOGICAL_H = 720;

  // Exact logical coordinates preserved from phantom_slot_machine.html
  const REELS_BOX = Object.freeze({ x: 356, y: 248, w: 568, h: 256 });
  const SETTINGS_BOX = Object.freeze({ x: 530, y: 548, w: 220, h: 58 });
  const LEVER_BOX = Object.freeze({ x: 940, y: 185, w: 325, h: 360 });
  // Centered inside top marquee circle (cx=640, cy=143, r=52) with breathing margin, no border clip
  const MARQUEE_LOGO_BOX = Object.freeze({ x: 593, y: 96, w: 94, h: 94 });

  // Pre-build reusable static Path2D geometry once (zero per-resize allocations)
  function createCabinetPaths() {
    const body = new Path2D();
    body.moveTo(318, 56);
    body.lineTo(962, 56);
    body.lineTo(954, 228);
    body.lineTo(954, 520);
    body.lineTo(1008, 634);
    body.lineTo(1008, 704);
    body.lineTo(272, 704);
    body.lineTo(272, 634);
    body.lineTo(326, 520);
    body.lineTo(326, 228);
    body.closePath();

    const topLip = new Path2D();
    topLip.roundRect(322, 56, 636, 14, [6, 6, 0, 0]);

    const sideRails = [-1, 1].map((dir) => {
      const x = (v) => 640 + dir * v;
      const rail = new Path2D();
      rail.moveTo(x(316), 44);
      rail.quadraticCurveTo(x(344), 44, x(344), 66);
      rail.lineTo(x(334), 226);
      rail.lineTo(x(334), 516);
      rail.lineTo(x(386), 630);
      rail.lineTo(x(386), 704);
      rail.lineTo(x(356), 704);
      rail.lineTo(x(356), 638);
      rail.lineTo(x(310), 524);
      rail.lineTo(x(310), 226);
      rail.lineTo(x(316), 64);
      rail.closePath();

      const highlight = new Path2D();
      highlight.moveTo(x(327), 56);
      highlight.lineTo(x(321), 226);
      highlight.lineTo(x(321), 518);
      highlight.lineTo(x(371), 634);
      highlight.lineTo(x(371), 696);

      return { dir, rail, highlight };
    });

    const marqueePanel = new Path2D();
    marqueePanel.roundRect(348, 76, 584, 134, 16);

    const marqueeCircuits = [-1, 1].map((dir) => {
      const x = (v) => 640 + dir * v;

      const magentaPath = new Path2D();
      magentaPath.moveTo(x(166), 98);
      magentaPath.lineTo(x(266), 98);
      magentaPath.lineTo(x(272), 104);
      magentaPath.lineTo(x(272), 182);
      magentaPath.lineTo(x(266), 188);
      magentaPath.lineTo(x(166), 188);

      const cyanPath = new Path2D();
      cyanPath.moveTo(x(122), 84);
      cyanPath.lineTo(x(146), 124);
      cyanPath.lineTo(x(218), 124);
      cyanPath.quadraticCurveTo(x(232), 124, x(232), 143);
      cyanPath.quadraticCurveTo(x(232), 162, x(218), 162);
      cyanPath.lineTo(x(146), 162);
      cyanPath.lineTo(x(122), 202);

      return { magentaPath, cyanPath };
    });

    const marqueeCircle = new Path2D();
    marqueeCircle.arc(640, 143, 52, 0, Math.PI * 2);

    const reelsBezel = new Path2D();
    reelsBezel.roundRect(REELS_BOX.x - 10, REELS_BOX.y - 10, REELS_BOX.w + 20, REELS_BOX.h + 20, 22);

    const deck = new Path2D();
    deck.moveTo(334, 536);
    deck.lineTo(946, 536);
    deck.lineTo(988, 634);
    deck.lineTo(292, 634);
    deck.closePath();

    const deckTrim = new Path2D();
    deckTrim.moveTo(346, 546);
    deckTrim.lineTo(934, 546);
    deckTrim.lineTo(968, 622);
    deckTrim.lineTo(312, 622);
    deckTrim.closePath();

    const ledL = new Path2D();
    ledL.roundRect(358, 558, 34, 11, 5);

    const btnBase = new Path2D();
    btnBase.roundRect(442, 586, 40, 24, 6);

    const btnCap = new Path2D();
    btnCap.roundRect(447, 582, 30, 17, 4);

    const dashR = new Path2D();
    dashR.roundRect(884, 558, 34, 11, 5);

    const baseStrip = new Path2D();
    baseStrip.rect(288, 634, 704, 10);

    const pocketOuter = new Path2D();
    pocketOuter.roundRect(758, 624, 128, 64, 10);

    const pocketInner = new Path2D();
    pocketInner.roundRect(772, 636, 100, 38, 6);

    const coinSlot = new Path2D();
    coinSlot.roundRect(904, 658, 52, 12, 4);

    const leverHub = new Path2D();
    leverHub.roundRect(32, 236 - 38, 34, 76, [2, 18, 18, 2]);

    const leverSlot = new Path2D();
    leverSlot.roundRect(42, 236 - 24, 14, 48, 7);

    return {
      body,
      topLip,
      sideRails,
      marqueePanel,
      marqueeCircuits,
      marqueeCircle,
      reelsBezel,
      deck,
      deckTrim,
      ledL,
      btnBase,
      btnCap,
      dashR,
      baseStrip,
      pocketOuter,
      pocketInner,
      coinSlot,
      leverHub,
      leverSlot
    };
  }

  class SlotCanvasRenderer {
    constructor({ stageEl, bgCanvas, leverCanvas, onLayoutChange, isSpinning }) {
      this.stageEl = stageEl;
      this.bgCanvas = bgCanvas;
      this.bgCtx = bgCanvas.getContext('2d', { alpha: false });
      this.leverCanvas = leverCanvas;
      this.leverCtx = leverCanvas.getContext('2d');
      this.onLayoutChange = onLayoutChange;
      this.getIsSpinning = isSpinning;

      this.paths = createCabinetPaths();
      this.layout = { scale: 1, ox: 0, oy: 0, dpr: 1 };
      this.lastStageKey = '';

      // Offscreen caches for static cabinet & static lever overlays
      this.cabinetCache = document.createElement('canvas');
      this.cabinetCacheCtx = this.cabinetCache.getContext('2d');
      this.cabinetCacheScaleKey = '';

      this.leverBackCache = document.createElement('canvas');
      this.leverBackCtx = this.leverBackCache.getContext('2d');
      this.leverFrontCache = document.createElement('canvas');
      this.leverFrontCtx = this.leverFrontCache.getContext('2d');
      this.leverCacheKey = '';

      this.leverHovered = false;
      this.leverProgress = 0;
      this.leverAnimId = null;
    }

    getLayout() {
      return this.layout;
    }

    setLeverHovered(val) {
      const next = Boolean(val);
      if (this.leverHovered === next) return;
      this.leverHovered = next;
      if (!this.leverAnimId) this.renderLeverFrame();
    }

    // Layer 1: Static Offscreen-Cached 2D Canvas (painted only on init & actual size change)
    renderStaticScene(force = false) {
      const vw = Math.max(1, this.stageEl.clientWidth || window.innerWidth);
      const vh = Math.max(1, this.stageEl.clientHeight || window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const stageKey = `${vw}x${vh}x${dpr}`;
      if (!force && this.lastStageKey === stageKey) return;
      this.lastStageKey = stageKey;

      // On narrow portrait viewports, frame tightly around the cabinet + lever (x: 242..1252, center ~746)
      const isPortraitMobile = vw <= 640 && vh > vw;
      const scale = isPortraitMobile
        ? Math.min(vw / 1010, Math.max(200, vh - 64) / LOGICAL_H)
        : Math.min(vw / LOGICAL_W, vh / LOGICAL_H);
      const ox = isPortraitMobile
        ? vw / 2 - 746 * scale
        : (vw - LOGICAL_W * scale) / 2;
      const oy = isPortraitMobile
        ? Math.max(4, (vh - 54 - LOGICAL_H * scale) / 2)
        : (vh - LOGICAL_H * scale) / 2;
      this.layout = { scale, ox, oy, dpr };

      const ctx = this.bgCtx;
      this.bgCanvas.width = Math.round(vw * dpr);
      this.bgCanvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Dark Navy Background
      ctx.fillStyle = '#070b16';
      ctx.fillRect(0, 0, vw, vh);

      // Ambient Cyan (Left) & Magenta/Purple (Right) Glows
      const leftGlowX = ox + 300 * scale;
      const rightGlowX = ox + 980 * scale;
      const glowY = oy + 360 * scale;
      const glowR = 460 * scale;

      const gL = ctx.createRadialGradient(leftGlowX, glowY, 0, leftGlowX, glowY, glowR);
      gL.addColorStop(0, 'rgba(0, 229, 255, 0.24)');
      gL.addColorStop(0.55, 'rgba(0, 229, 255, 0.07)');
      gL.addColorStop(1, 'rgba(7, 11, 22, 0)');
      ctx.fillStyle = gL;
      ctx.fillRect(0, 0, vw, vh);

      const gR = ctx.createRadialGradient(rightGlowX, glowY, 0, rightGlowX, glowY, glowR);
      gR.addColorStop(0, 'rgba(184, 41, 255, 0.26)');
      gR.addColorStop(0.55, 'rgba(184, 41, 255, 0.08)');
      gR.addColorStop(1, 'rgba(7, 11, 22, 0)');
      ctx.fillStyle = gR;
      ctx.fillRect(0, 0, vw, vh);

      // Subtle Cyber Grid
      const gridStep = Math.max(28, Math.round(52 * scale));
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(100, 160, 220, 0.08)';
      const gridPath = new Path2D();
      for (let x = (vw % gridStep) / 2; x < vw; x += gridStep) {
        gridPath.moveTo(x, 0);
        gridPath.lineTo(x, vh);
      }
      for (let y = (vh % gridStep) / 2; y < vh; y += gridStep) {
        gridPath.moveTo(0, y);
        gridPath.lineTo(vw, y);
      }
      ctx.stroke(gridPath);

      // Composite Offscreen-Cached Cabinet
      this._ensureCabinetCache(scale, dpr);
      ctx.drawImage(
        this.cabinetCache,
        Math.round(ox),
        Math.round(oy),
        Math.round(LOGICAL_W * scale),
        Math.round(LOGICAL_H * scale)
      );

      if (this.onLayoutChange) {
        this.onLayoutChange(this.layout);
      }
      this.renderLeverFrame();
    }

    _ensureCabinetCache(scale, dpr) {
      const targetW = Math.max(1, Math.round(LOGICAL_W * scale * dpr));
      const targetH = Math.max(1, Math.round(LOGICAL_H * scale * dpr));
      const key = `${targetW}x${targetH}`;
      if (this.cabinetCacheScaleKey === key) return;
      this.cabinetCacheScaleKey = key;

      this.cabinetCache.width = targetW;
      this.cabinetCache.height = targetH;

      const ctx = this.cabinetCacheCtx;
      ctx.setTransform(targetW / LOGICAL_W, 0, 0, targetH / LOGICAL_H, 0, 0);
      ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

      this._drawCabinetChassis(ctx);
      this._drawTopMarquee(ctx);
      this._drawReelsBezel(ctx);
      this._drawConsoleDeck(ctx);
      this._drawBottomBase(ctx);
    }

    _drawCabinetChassis(ctx) {
      const p = this.paths;

      const bodyGrad = ctx.createLinearGradient(640, 56, 640, 704);
      bodyGrad.addColorStop(0, '#273854');
      bodyGrad.addColorStop(0.22, '#18243a');
      bodyGrad.addColorStop(0.65, '#121b2e');
      bodyGrad.addColorStop(1, '#0b111f');
      ctx.fillStyle = bodyGrad;
      ctx.fill(p.body);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#070b14';
      ctx.stroke(p.body);

      const lipGrad = ctx.createLinearGradient(322, 56, 322, 70);
      lipGrad.addColorStop(0, '#8ba3bf');
      lipGrad.addColorStop(0.5, '#3b4e6b');
      lipGrad.addColorStop(1, '#162033');
      ctx.fillStyle = lipGrad;
      ctx.fill(p.topLip);

      for (const { dir, rail, highlight } of p.sideRails) {
        const x = (v) => 640 + dir * v;
        const rGrad = ctx.createLinearGradient(x(386), 0, x(310), 0);
        rGrad.addColorStop(0, '#243248');
        rGrad.addColorStop(0.32, '#c8d8ea');
        rGrad.addColorStop(0.58, '#637a96');
        rGrad.addColorStop(1, '#0d1524');
        ctx.fillStyle = rGrad;
        ctx.fill(rail);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#090e1a';
        ctx.stroke(rail);

        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(226, 240, 255, 0.52)';
        ctx.stroke(highlight);
      }
    }

    _drawTopMarquee(ctx) {
      const p = this.paths;

      ctx.fillStyle = '#0b1222';
      ctx.fill(p.marqueePanel);

      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(62, 245, 255, 0.22)';
      ctx.stroke(p.marqueePanel);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3ef5ff';
      ctx.stroke(p.marqueePanel);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const { magentaPath, cyanPath } of p.marqueeCircuits) {
        ctx.lineWidth = 8;
        ctx.strokeStyle = 'rgba(240, 76, 255, 0.26)';
        ctx.stroke(magentaPath);
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#f04cff';
        ctx.stroke(magentaPath);

        ctx.lineWidth = 8;
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.24)';
        ctx.stroke(cyanPath);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#00f0ff';
        ctx.stroke(cyanPath);
      }

      const cx = 640;
      const cy = 143;
      const r = 52;

      const bgGrad = ctx.createRadialGradient(cx, cy, 6, cx, cy, r);
      bgGrad.addColorStop(0, '#1e2749');
      bgGrad.addColorStop(1, '#0b1020');
      ctx.fillStyle = bgGrad;
      ctx.fill(p.marqueeCircle);

      const ringGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      ringGrad.addColorStop(0, '#00f0ff');
      ringGrad.addColorStop(0.5, '#b036ff');
      ringGrad.addColorStop(1, '#f04cff');

      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(176, 54, 255, 0.25)';
      ctx.stroke(p.marqueeCircle);
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = ringGrad;
      ctx.stroke(p.marqueeCircle);
      // Note: Hand-drawn pixel ghost replaced by ./logo.webp overlay centered in MARQUEE_LOGO_BOX
    }

    _drawReelsBezel(ctx) {
      const p = this.paths;
      ctx.fillStyle = '#090f1d';
      ctx.fill(p.reelsBezel);

      const grad = ctx.createLinearGradient(
        REELS_BOX.x - 10,
        REELS_BOX.y - 10,
        REELS_BOX.x + REELS_BOX.w + 10,
        REELS_BOX.y + REELS_BOX.h + 10
      );
      grad.addColorStop(0, '#00f0ff');
      grad.addColorStop(0.5, '#5b5eff');
      grad.addColorStop(1, '#b036ff');

      ctx.lineWidth = 9;
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
      ctx.stroke(p.reelsBezel);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = grad;
      ctx.stroke(p.reelsBezel);
    }

    _drawConsoleDeck(ctx) {
      const p = this.paths;

      const deckGrad = ctx.createLinearGradient(640, 536, 640, 634);
      deckGrad.addColorStop(0, '#18243b');
      deckGrad.addColorStop(1, '#0e1628');
      ctx.fillStyle = deckGrad;
      ctx.fill(p.deck);

      const trimGrad = ctx.createLinearGradient(312, 584, 968, 584);
      trimGrad.addColorStop(0, '#00f0ff');
      trimGrad.addColorStop(0.5, '#6855ff');
      trimGrad.addColorStop(1, '#c036ff');

      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.15)';
      ctx.stroke(p.deckTrim);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = trimGrad;
      ctx.stroke(p.deckTrim);

      // Left: Amber-Orange LED Pill
      ctx.fillStyle = '#ff6b2b';
      ctx.fill(p.ledL);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 107, 43, 0.35)';
      ctx.stroke(p.ledL);

      // Left: Raised 3D Metallic Square Button
      ctx.fillStyle = '#1e293b';
      ctx.fill(p.btnBase);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#64748b';
      ctx.stroke(p.btnBase);

      const capGrad = ctx.createLinearGradient(447, 582, 447, 599);
      capGrad.addColorStop(0, '#cbd5e1');
      capGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = capGrad;
      ctx.fill(p.btnCap);

      // Right: Cyan LED Pill
      ctx.fillStyle = '#00f0ff';
      ctx.fill(p.dashR);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
      ctx.stroke(p.dashR);
    }

    _drawBottomBase(ctx) {
      const p = this.paths;

      const sGrad = ctx.createLinearGradient(288, 634, 288, 644);
      sGrad.addColorStop(0, '#94a3b8');
      sGrad.addColorStop(0.5, '#475569');
      sGrad.addColorStop(1, '#1e293b');
      ctx.fillStyle = sGrad;
      ctx.fill(p.baseStrip);

      const pGrad = ctx.createLinearGradient(758, 624, 758, 688);
      pGrad.addColorStop(0, '#94a3b8');
      pGrad.addColorStop(0.4, '#475569');
      pGrad.addColorStop(1, '#1e293b');
      ctx.fillStyle = pGrad;
      ctx.fill(p.pocketOuter);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#090e1a';
      ctx.stroke(p.pocketOuter);

      ctx.fillStyle = '#0a0f1d';
      ctx.fill(p.pocketInner);

      ctx.fillStyle = '#0a0f1d';
      ctx.fill(p.coinSlot);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#475569';
      ctx.stroke(p.coinSlot);
    }

    // Pre-cache static lever elements (hub/slot behind shaft; dashed arrow & text in front)
    _ensureLeverStaticCaches(bw, bh, scale, dpr) {
      const key = `${bw}x${bh}`;
      if (this.leverCacheKey === key) return;
      this.leverCacheKey = key;

      const mountX = 32;
      const pivotY = 236;

      // Back static layer: metallic pivot hub & vertical slot
      this.leverBackCache.width = bw;
      this.leverBackCache.height = bh;
      const bCtx = this.leverBackCtx;
      bCtx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      bCtx.clearRect(0, 0, LEVER_BOX.w, LEVER_BOX.h);

      const hubGrad = bCtx.createLinearGradient(mountX, pivotY - 38, mountX, pivotY + 38);
      hubGrad.addColorStop(0, '#94a3b8');
      hubGrad.addColorStop(0.5, '#475569');
      hubGrad.addColorStop(1, '#1e293b');
      bCtx.fillStyle = hubGrad;
      bCtx.fill(this.paths.leverHub);
      bCtx.lineWidth = 2;
      bCtx.strokeStyle = '#0a0f1d';
      bCtx.stroke(this.paths.leverHub);

      bCtx.fillStyle = '#090e1a';
      bCtx.fill(this.paths.leverSlot);

      // Front static layer: curved dashed cyan arrow & arcade hint text
      this.leverFrontCache.width = bw;
      this.leverFrontCache.height = bh;
      const fCtx = this.leverFrontCtx;
      fCtx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      fCtx.clearRect(0, 0, LEVER_BOX.w, LEVER_BOX.h);

      fCtx.strokeStyle = '#67f3ff';
      fCtx.lineWidth = 2.4;
      fCtx.setLineDash([6, 5]);
      fCtx.beginPath();
      fCtx.moveTo(192, 162);
      fCtx.quadraticCurveTo(186, 118, 130, 102);
      fCtx.stroke();
      fCtx.setLineDash([]);
      fCtx.beginPath();
      fCtx.moveTo(130, 102);
      fCtx.lineTo(143, 98);
      fCtx.moveTo(130, 102);
      fCtx.lineTo(138, 113);
      fCtx.stroke();

      fCtx.font = '800 18px Inter, system-ui, sans-serif';
      fCtx.textAlign = 'center';
      fCtx.textBaseline = 'middle';

      const textX = 218;
      const g1 = fCtx.createLinearGradient(textX - 80, 0, textX + 80, 0);
      g1.addColorStop(0, '#f04cff');
      g1.addColorStop(0.5, '#3ef5ff');
      g1.addColorStop(1, '#f04cff');
      fCtx.fillStyle = g1;
      fCtx.fillText('CLICK OR PRESS', textX, 188);

      const g2 = fCtx.createLinearGradient(textX - 80, 0, textX + 80, 0);
      g2.addColorStop(0, '#f04cff');
      g2.addColorStop(0.55, '#3ef5ff');
      g2.addColorStop(1, '#00f0ff');
      fCtx.fillStyle = g2;
      fCtx.fillText('SPACE TO SPIN', textX, 214);
    }

    // Layer 2: Dynamic Lever Canvas (on-demand rAF only during pull, idle ~0% CPU/GPU)
    renderLeverFrame() {
      const { scale, dpr } = this.layout;
      const cw = Math.max(1, Math.round(LEVER_BOX.w * scale));
      const ch = Math.max(1, Math.round(LEVER_BOX.h * scale));
      const bw = Math.max(1, Math.round(cw * dpr));
      const bh = Math.max(1, Math.round(ch * dpr));

      if (this.leverCanvas.width !== bw || this.leverCanvas.height !== bh) {
        this.leverCanvas.width = bw;
        this.leverCanvas.height = bh;
      }

      this._ensureLeverStaticCaches(bw, bh, scale, dpr);

      const ctx = this.leverCtx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, bw, bh);
      // 1. Static Metallic Pivot Hub & Vertical Slot
      ctx.drawImage(this.leverBackCache, 0, 0);

      // 2. Outward-Tilted Lever Shaft (~14.5°) + Glowing Sphere Knob
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

      const pivotX = 46;
      const pivotY = 236;
      const restAngle = 0.255;
      const angle = restAngle + this.leverProgress * 1.62;
      const shaftLen = 148 * (1 - Math.sin(this.leverProgress * Math.PI) * 0.22);

      const kx = pivotX + Math.sin(angle) * shaftLen;
      const ky = pivotY - Math.cos(angle) * shaftLen;

      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY);
      ctx.lineTo(kx, ky);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#0b1120';
      ctx.stroke();

      const shaftGrad = ctx.createLinearGradient(pivotX - 6, pivotY, kx + 6, ky);
      shaftGrad.addColorStop(0, '#64748b');
      shaftGrad.addColorStop(0.45, '#f1f5f9');
      shaftGrad.addColorStop(1, '#94a3b8');
      ctx.lineWidth = 9;
      ctx.strokeStyle = shaftGrad;
      ctx.stroke();

      // 3. Glossy Glowing Magenta-Purple 3D Sphere Knob
      const kr = 31;
      const isSpinning = this.getIsSpinning ? this.getIsSpinning() : false;
      const haloAlpha = this.leverHovered && !isSpinning ? 0.68 : 0.48;
      const halo = ctx.createRadialGradient(kx, ky, kr * 0.5, kx, ky, kr * 1.8);
      halo.addColorStop(0, `rgba(217, 46, 255, ${haloAlpha})`);
      halo.addColorStop(1, 'rgba(217, 46, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(kx, ky, kr * 1.8, 0, Math.PI * 2);
      ctx.fill();

      const sphereGrad = ctx.createRadialGradient(kx - 10, ky - 11, 3, kx, ky, kr);
      sphereGrad.addColorStop(0, '#ffc2ff');
      sphereGrad.addColorStop(0.25, '#ff66ff');
      sphereGrad.addColorStop(0.6, '#c826ff');
      sphereGrad.addColorStop(1, '#580c94');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(kx, ky, kr, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3b0764';
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.ellipse(kx - 10, ky - 11, 8, 5, -0.5, 0, Math.PI * 2);
      ctx.fill();

      // 4 & 5. Static Dashed Cyan Arrow + Arcade Hint Text
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.leverFrontCache, 0, 0);
    }

    // Slow, weighty mechanical pull (~950ms total: 420ms pull, 80ms hold, 450ms spring return)
    animateLeverPull() {
      if (this.leverAnimId) cancelAnimationFrame(this.leverAnimId);
      const start = performance.now();
      const pullMs = 420;
      const holdMs = 80;
      const returnMs = 450;
      const totalMs = pullMs + holdMs + returnMs;

      const step = (now) => {
        const elapsed = Math.min(totalMs, now - start);

        if (elapsed < pullMs) {
          const p = elapsed / pullMs;
          this.leverProgress = p < 0.5
            ? 4 * p * p * p
            : 1 - Math.pow(-2 * p + 2, 3) / 2;
        } else if (elapsed < pullMs + holdMs) {
          this.leverProgress = 1;
        } else {
          const p = (elapsed - pullMs - holdMs) / returnMs;
          this.leverProgress = Math.max(0, Math.exp(-4.6 * p) * Math.cos(p * Math.PI * 1.8));
        }

        this.renderLeverFrame();
        if (elapsed < totalMs) {
          this.leverAnimId = requestAnimationFrame(step);
        } else {
          this.leverProgress = 0;
          this.renderLeverFrame();
          this.leverAnimId = null;
        }
      };

      this.leverAnimId = requestAnimationFrame(step);
    }
  }

  window.PhantomSlot = window.PhantomSlot || {};
  window.PhantomSlot.LOGICAL_W = LOGICAL_W;
  window.PhantomSlot.LOGICAL_H = LOGICAL_H;
  window.PhantomSlot.REELS_BOX = REELS_BOX;
  window.PhantomSlot.SETTINGS_BOX = SETTINGS_BOX;
  window.PhantomSlot.LEVER_BOX = LEVER_BOX;
  window.PhantomSlot.MARQUEE_LOGO_BOX = MARQUEE_LOGO_BOX;
  window.PhantomSlot.SlotCanvasRenderer = SlotCanvasRenderer;
})();
