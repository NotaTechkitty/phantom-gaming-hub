/**
 * Horse Racing Derby Renderer — BIO-TURF ARENA (5-Layer Clean Sci-Fi 60 FPS Canvas)
 * - Layer 1 (Offscreen Static): Daylight sky, eco hills, 3-bay modular Sci-Fi grandstand
 *   (curved glass dome + solar panels + recessed seating deck + LED foot ribbon),
 *   Bio-Turf track (#4F9D36 / #5BB13F + cyan edge circuits + alloy rails),
 *   metallic START launch bays, hologram checkered FINISH gate, and PRESERVED milestones.
 * - Layer 2 (Dynamic Scene): Animated 270-spectator crowd with Mexican Wave & flashes,
 *   2–3 camera drones tracking Top 1–5, chasing floor chevrons, START laser barrier.
 * - Layer 3 (Ground & Warnings): Dynamic turf shadows, fading scorch marks, meteor reticles.
 * - Layer 4 (Y-Sorted Entities): 12 selective-recolor Mecha Horse atlases (WebP + fallback),
 *   vivid back/saddle badges, cyan boost jet trail, TOP 1 golden halo & #ID - LEAD/2ND..5TH tags.
 * - Layer 5 (VFX Overlay): Falling meteor fireballs, impact puffs, photo-finish scanline, confetti.
 */

const HorseRenderer = (function () {
  const TRACK_TILE_WIDTH = 512;
  const GRANDSTAND_TILE_WIDTH = 768; // 3 modular Sci-Fi bays x 256px
  const RAIL_HEIGHT = 14;
  const GRANDSTAND_PARALLAX = 0.25;

  // Fallback vector sprite metrics
  const SPRITE_FRAME_W = 96;
  const SPRITE_FRAME_H = 84;
  const HOOF_BOTTOM_V = 76 / 84;
  const BODY_ANCHOR_U = 48 / 96;

  // Normalized 4x4 Mecha Horse Atlas (256x224 source cells, cached at 128x112 2x supersampled)
  const MECHA_ATLAS_URL = "../../assets/horse%20racing/mecha-horse-atlas.webp";
  const MECHA_CELL_W = 128;
  const MECHA_CELL_H = 112;
  const MECHA_PIVOT_U = 0.5;
  const MECHA_PIVOT_V = 216 / 224;
  const MECHA_COLS = 4;
  const MECHA_ROWS = 4;

  // 12 vibrant high-contrast team colors (index 0 keeps original Cyber Cyan mecha horse)
  const JOCKEY_COLORS = [
    { name: "Cyber Cyan",     hex: "#06B6D4", text: "#FFFFFF", trim: "#E0F2FE", targetHue: null, satScale: 1.00 },
    { name: "Crimson",        hex: "#EF4444", text: "#FFFFFF", trim: "#FEF08A", targetHue: 0,    satScale: 1.08 },
    { name: "Royal Blue",     hex: "#2563EB", text: "#FFFFFF", trim: "#FFFFFF", targetHue: 222,  satScale: 1.08 },
    { name: "Tangerine",      hex: "#F97316", text: "#FFFFFF", trim: "#FFFBEB", targetHue: 26,   satScale: 1.10 },
    { name: "Plasma Violet",  hex: "#9333EA", text: "#FFFFFF", trim: "#FDE047", targetHue: 274,  satScale: 1.05 },
    { name: "Solar Gold",     hex: "#EAB308", text: "#0F172A", trim: "#1E293B", targetHue: 48,   satScale: 1.08 },
    { name: "Magenta Pink",   hex: "#EC4899", text: "#FFFFFF", trim: "#FFFFFF", targetHue: 328,  satScale: 1.06 },
    { name: "Emerald",        hex: "#10B981", text: "#FFFFFF", trim: "#FEF08A", targetHue: 152,  satScale: 1.05 },
    { name: "Electric Indigo",hex: "#4F46E5", text: "#FFFFFF", trim: "#E0E7FF", targetHue: 245,  satScale: 1.06 },
    { name: "Coral Red",      hex: "#F43F5E", text: "#FFFFFF", trim: "#FFE4E6", targetHue: 348,  satScale: 1.08 },
    { name: "Lime Spark",     hex: "#65A30D", text: "#FFFFFF", trim: "#ECFCCB", targetHue: 88,   satScale: 1.06 },
    { name: "Deep Teal",      hex: "#0D9488", text: "#FFFFFF", trim: "#CCFBF1", targetHue: 172,  satScale: 1.05 }
  ];

  // 4 fallback vector horse coats
  const HORSE_COATS = [
    { body: "#E2E8F0", shade: "#CBD5E1", mane: "#06B6D4" },
    { body: "#F8FAFC", shade: "#CBD5E1", mane: "#38BDF8" },
    { body: "#CBD5E1", shade: "#94A3B8", mane: "#0EA5E9" },
    { body: "#F1F5F9", shade: "#94A3B8", mane: "#22D3EE" }
  ];

  // Real Mecha Horse WebP Atlas state
  const SPRITE_STATE = {
    image: null,
    ready: false,
    loading: false,
    variantAtlases: [],
    onReadyCallbacks: []
  };

  // Offscreen Caches
  const horseAtlases = new Map();
  const badgeCache = new Map();
  const rankTagCache = new Map();
  const markerBadgeCache = {};
  let grandstandTileCache = null;
  let trackTileCache = null;
  let startLineCache = null;
  let finishLineCache = null;
  let milestoneLineCache = null;
  let shadowCache = null;
  let boostTrailCache = null;
  let leaderHaloCache = null;
  let dustCache = null;

  let cachedGrandstandKey = "";
  let cachedTrackKey = "";
  let cachedStartKey = "";
  let cachedFinishKey = "";
  let cachedMilestoneKey = "";
  let cachedMarkerDpr = 0;
  let cachedShadowKey = "";
  let cachedBoostKey = "";
  let cachedHaloKey = "";
  let cachedDustKey = "";
  let cachedBadgeRosterKey = "";
  let cachedRankTagDpr = 0;
  let cachedDrawSize = 62;
  let cachedDpr = 1;
  let measureCtx = null;

  let viewWidth = 800;
  let viewHeight = 450;
  let hudTopInset = 78;

  // Deterministic dynamic crowd pool (270 spectators per 768px grandstand tile: 3 bays x 3 rows x 30 cols)
  const CROWD_SHIRTS = [
    "#06B6D4", "#EF4444", "#FACC15", "#2563EB", "#EC4899",
    "#10B981", "#F97316", "#8B5CF6", "#FFFFFF", "#38BDF8"
  ];
  const crowdPool = (function buildCrowdPool() {
    const list = [];
    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let bay = 0; bay < 3; bay++) {
      const bayX = bay * 256 + 16;
      const usableW = 224;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 30; col++) {
          const baseX = bayX + (col + 0.5) * (usableW / 30) + (rand() - 0.5) * 2.2;
          list.push({
            tileX: baseX,
            row,
            col,
            shirt: CROWD_SHIRTS[Math.floor(rand() * CROWD_SHIRTS.length)],
            skin: rand() < 0.5 ? "#FDE68A" : (rand() < 0.7 ? "#FED7AA" : "#E2E8F0"),
            stickColor: rand() < 0.55 ? "#00E5FF" : "#FACC15",
            freq: 3.6 + rand() * 3.2,
            phase: rand() * Math.PI * 2,
            flashSeed: rand()
          });
        }
      }
    }
    return list;
  })();

  let currentMapProfile = {
    size: "medium",
    label: "MEDIUM TRACK",
    laneCount: 6,
    horseRadiusDesktop: 13,
    horseRadiusMobile: 11,
    bottomMarginDesktop: 18,
    bottomMarginMobile: 12
  };

  // Reusable small arrays to minimize per-frame GC allocations
  const top5Items = [];
  const ySortedDrawList = [];

  function getMeasureCtx() {
    if (!measureCtx) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      measureCtx = c.getContext("2d");
    }
    return measureCtx;
  }

  function makeOffscreen(w, h, dpr) {
    const scale = dpr || 1;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(w * scale));
    c.height = Math.max(1, Math.ceil(h * scale));
    const cctx = c.getContext("2d");
    if (scale !== 1) {
      cctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
    return { canvas: c, ctx: cctx };
  }

  function getPalette() {
    return JOCKEY_COLORS.map((c) => c.hex);
  }

  function setMapProfile(profile) {
    if (!profile) return;
    currentMapProfile = profile;
  }

  function getViewWidth() {
    return viewWidth;
  }

  function computeHorseDrawSize(horseCount) {
    const isCompact = viewWidth < 600 || viewHeight < 420;
    if (currentMapProfile.size === "small") {
      return isCompact ? 60 : 74;
    }
    if (currentMapProfile.size === "large") {
      const denseScale = horseCount > 150 ? 46 : 50;
      return isCompact ? 42 : denseScale;
    }
    return isCompact ? 52 : 62;
  }

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) * 0.5;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h * 60, s, l];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c * 0.5;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [
      Math.round((r + m) * 255),
      Math.round((g + m) * 255),
      Math.round((b + m) * 255)
    ];
  }

  /**
   * Build 12 OffscreenCanvas variants (512x448 each, 128x112 cells) from the loaded
   * Mecha Horse WebP atlas by selectively recoloring glowing cyan energy accents.
   * Wrapped in try/catch for safe file:// fallback.
   */
  function buildMechaColorVariants(img) {
    const w = MECHA_CELL_W * MECHA_COLS;
    const h = MECHA_CELL_H * MECHA_ROWS;

    const baseCanvas = document.createElement("canvas");
    baseCanvas.width = w;
    baseCanvas.height = h;
    const baseCtx = baseCanvas.getContext("2d", { willReadFrequently: true });
    baseCtx.imageSmoothingEnabled = true;
    baseCtx.imageSmoothingQuality = "high";
    baseCtx.drawImage(img, 0, 0, w, h);

    const atlases = [baseCanvas];
    let srcData;
    try {
      srcData = baseCtx.getImageData(0, 0, w, h).data;
    } catch (_) {
      SPRITE_STATE.variantAtlases = atlases;
      return;
    }

    for (let v = 1; v < JOCKEY_COLORS.length; v++) {
      const variant = JOCKEY_COLORS[v];
      const outCanvas = document.createElement("canvas");
      outCanvas.width = w;
      outCanvas.height = h;
      const outCtx = outCanvas.getContext("2d");

      if (variant.targetHue == null) {
        outCtx.drawImage(baseCanvas, 0, 0);
        atlases.push(outCanvas);
        continue;
      }

      const outImg = outCtx.createImageData(w, h);
      const dst = outImg.data;
      const targetHue = variant.targetHue;
      const satScale = variant.satScale || 1.0;

      for (let py = 0; py < h; py++) {
        const cellRow = (py / MECHA_CELL_H) | 0;
        const localY = py - cellRow * MECHA_CELL_H;
        const rowOff = py * w * 4;

        for (let px = 0; px < w; px++) {
          const i = rowOff + px * 4;
          const a = srcData[i + 3];
          if (a === 0) continue;

          const r = srcData[i];
          const g = srcData[i + 1];
          const b = srcData[i + 2];

          if (a > 24 && b > r + 22 && g > r + 8) {
            const cellCol = (px / MECHA_CELL_W) | 0;
            const localX = px - cellCol * MECHA_CELL_W;
            const isStunStarsZone =
              cellRow === 3 &&
              cellCol >= 2 &&
              localX > MECHA_CELL_W * 0.65 &&
              localY < MECHA_CELL_H * 0.58;

            if (!isStunStarsZone) {
              const [hue, sat, lig] = rgbToHsl(r, g, b);
              if (hue >= 172 && hue <= 218 && sat >= 0.38 && lig >= 0.22 && lig <= 0.88) {
                const newHue = targetHue + (hue - 196) * 0.55;
                const newSat = Math.min(1, sat * satScale);
                const [nr, ng, nb] = hslToRgb(newHue, newSat, lig);
                dst[i] = nr;
                dst[i + 1] = ng;
                dst[i + 2] = nb;
                dst[i + 3] = a;
                continue;
              }
            }
          }

          dst[i] = r;
          dst[i + 1] = g;
          dst[i + 2] = b;
          dst[i + 3] = a;
        }
      }

      outCtx.putImageData(outImg, 0, 0);
      atlases.push(outCanvas);
    }

    SPRITE_STATE.variantAtlases = atlases;
  }

  function loadMechaAtlas() {
    if (SPRITE_STATE.loading || SPRITE_STATE.ready) return;
    SPRITE_STATE.loading = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      SPRITE_STATE.image = img;
      buildMechaColorVariants(img);
      SPRITE_STATE.ready = true;
      SPRITE_STATE.loading = false;
      const cbs = SPRITE_STATE.onReadyCallbacks.slice();
      SPRITE_STATE.onReadyCallbacks.length = 0;
      for (let i = 0; i < cbs.length; i++) {
        try { cbs[i](); } catch (_) {}
      }
    };
    img.onerror = () => {
      SPRITE_STATE.loading = false;
    };
    img.src = MECHA_ATLAS_URL;
  }

  function onAtlasReady(cb) {
    if (typeof cb !== "function") return;
    if (SPRITE_STATE.ready) {
      cb();
    } else {
      SPRITE_STATE.onReadyCallbacks.push(cb);
    }
  }

  /* Procedural Fallback Robot Horse (used briefly before WebP atlas finishes loading) */
  function drawHorseCell(ctx, ox, oy, row, col, silk, coat) {
    ctx.save();
    ctx.translate(ox, oy);
    const isStun = row === 2;
    const isBoost = row === 1 && col < 3;
    const phases = [
      { front: -0.5, back: 0.55, bob: -1.5, lean: -0.05 },
      { front: 0.15, back: 0.18, bob: 1.0,  lean: 0.02 },
      { front: 0.55, back: -0.5, bob: -2.0, lean: -0.08 },
      { front: -0.15, back: -0.2, bob: 0.5, lean: 0.0 }
    ];
    const p = isStun ? { front: -0.1, back: 0.1, bob: 4, lean: 0.05 } : phases[col % 4];
    ctx.translate(48, 52 + p.bob);
    ctx.rotate(isBoost ? 0.08 : p.lean);

    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-12, 5);
    ctx.lineTo(-12 + Math.sin(p.back) * 11, 22);
    ctx.moveTo(12, 5);
    ctx.lineTo(12 + Math.sin(p.front) * 11, 22);
    ctx.stroke();

    ctx.fillStyle = coat.body;
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = silk.hex;
    ctx.beginPath();
    ctx.arc(2, -16, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(24, -14, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.ellipse(27, -13, 8, 4.5, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (isStun) {
      ctx.fillStyle = "#FACC15";
      ctx.beginPath();
      ctx.arc(26, -26, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function ensureHorseAtlas(variantIdx) {
    const vIdx = ((variantIdx % JOCKEY_COLORS.length) + JOCKEY_COLORS.length) % JOCKEY_COLORS.length;
    if (horseAtlases.has(vIdx)) return horseAtlases.get(vIdx);
    const { canvas, ctx } = makeOffscreen(SPRITE_FRAME_W * 4, SPRITE_FRAME_H * 3, 1);
    const silk = JOCKEY_COLORS[vIdx];
    const coat = HORSE_COATS[vIdx % HORSE_COATS.length];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        drawHorseCell(ctx, c * SPRITE_FRAME_W, r * SPRITE_FRAME_H, r, c, silk, coat);
      }
    }
    horseAtlases.set(vIdx, canvas);
    return canvas;
  }

  function ensureShadowCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (shadowCache && cachedShadowKey === key) return shadowCache;
    const w = Math.max(24, Math.round(drawSize * 0.78));
    const h = Math.max(8, Math.round(drawSize * 0.19));
    const { canvas, ctx } = makeOffscreen(w, h, dpr);
    const grad = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    grad.addColorStop(0, "rgba(15, 23, 42, 0.34)");
    grad.addColorStop(0.68, "rgba(15, 23, 42, 0.15)");
    grad.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    cachedShadowKey = key;
    shadowCache = { canvas, width: w, height: h, halfW: w / 2, halfH: h / 2 };
    return shadowCache;
  }

  // Cyan jet exhaust + glowing >>> chevrons (#00E5FF -> #E0F2FE)
  function ensureBoostTrailCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (boostTrailCache && cachedBoostKey === key) return boostTrailCache;

    const w = Math.max(42, Math.round(drawSize * 1.18));
    const h = Math.max(16, Math.round(drawSize * 0.42));
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    const grad = ctx.createLinearGradient(0, h / 2, w, h / 2);
    grad.addColorStop(0, "rgba(0, 229, 255, 0)");
    grad.addColorStop(0.55, "rgba(0, 229, 255, 0.42)");
    grad.addColorStop(1, "rgba(224, 242, 254, 0.90)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(0, h * 0.20, w, h * 0.60, h * 0.30);
    ctx.fill();

    // Glowing >>> chevrons inside trail
    ctx.strokeStyle = "rgba(224, 242, 254, 0.92)";
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let k = 0; k < 3; k++) {
      const cx = w * (0.28 + k * 0.22);
      ctx.beginPath();
      ctx.moveTo(cx - 4, h * 0.30);
      ctx.lineTo(cx + 3, h * 0.50);
      ctx.lineTo(cx - 4, h * 0.70);
      ctx.stroke();
    }

    cachedBoostKey = key;
    boostTrailCache = { canvas, width: w, height: h, halfH: h / 2 };
    return boostTrailCache;
  }

  // Golden circular halo ring for TOP 1 leader (#FACC15)
  function ensureLeaderHaloCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (leaderHaloCache && cachedHaloKey === key) return leaderHaloCache;

    const size = Math.max(56, Math.round(drawSize * 1.28));
    const { canvas, ctx } = makeOffscreen(size, size, dpr);
    const cx = size / 2;
    const cy = size / 2;
    const r = size * 0.40;

    const glow = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, size * 0.49);
    glow.addColorStop(0, "rgba(250, 204, 21, 0)");
    glow.addColorStop(0.55, "rgba(250, 204, 21, 0.30)");
    glow.addColorStop(1, "rgba(250, 204, 21, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#FACC15";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2.5, 0, Math.PI * 2);
    ctx.stroke();

    cachedHaloKey = key;
    leaderHaloCache = { canvas, size, half: size / 2 };
    return leaderHaloCache;
  }

  function ensureDustCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (dustCache && cachedDustKey === key) return dustCache;
    const frames = 4;
    const fw = Math.max(18, Math.round(drawSize * 0.40));
    const fh = Math.max(10, Math.round(drawSize * 0.20));
    const { canvas, ctx } = makeOffscreen(fw * frames, fh, dpr);
    for (let f = 0; f < frames; f++) {
      const ox = f * fw;
      const shift = (f / frames) * (fw * 0.45);
      ctx.fillStyle = `rgba(226, 232, 240, ${(0.42 - f * 0.08).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ox + fw * 0.72 - shift, fh * 0.68, fw * 0.16, fh * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(186, 230, 253, ${(0.34 - f * 0.06).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ox + fw * 0.40 - shift * 0.6, fh * 0.56 - f * 0.6, fw * 0.11, fh * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    cachedDustKey = key;
    dustCache = { canvas, frameW: fw, frameH: fh, frames };
    return dustCache;
  }

  // Layer 1: Bright Daylight Sci-Fi Sky + Modular 3-Bay Glass/Solar Grandstand (768px seamless)
  function ensureGrandstandTileCache(stadiumHeight, dpr) {
    const h = Math.max(82, Math.round(stadiumHeight));
    const key = `${h}_${dpr}`;
    if (grandstandTileCache && cachedGrandstandKey === key) return grandstandTileCache;

    const tileW = GRANDSTAND_TILE_WIDTH;
    const { canvas, ctx } = makeOffscreen(tileW, h, dpr);

    // 1. Bright sci-fi daytime sky
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, "#BAE6FD");
    skyGrad.addColorStop(0.55, "#E0F2FE");
    skyGrad.addColorStop(1, "#F2FBF6");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, tileW, h);

    // Soft bright clouds
    ctx.fillStyle = "rgba(255, 255, 255, 0.80)";
    const clouds = [
      [110, h * 0.20, 30, 9],
      [340, h * 0.15, 36, 10],
      [580, h * 0.22, 28, 9]
    ];
    for (let i = 0; i < clouds.length; i++) {
      const [cx, cy, rx, ry] = clouds[i];
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - rx * 0.45, cy + 2, rx * 0.6, ry * 0.72, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + rx * 0.45, cy + 2, rx * 0.62, ry * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Eco-futuristic urban greenery hills
    ctx.fillStyle = "#86EFAC";
    ctx.fillRect(0, h - 46, tileW, 46);
    ctx.fillStyle = "#4ADE80";
    for (let tx = 40; tx < tileW; tx += 128) {
      ctx.beginPath();
      ctx.arc(tx, h - 44, 18, Math.PI, 0);
      ctx.arc(tx + 22, h - 44, 14, Math.PI, 0);
      ctx.fill();
    }

    // 3. Modular Sci-Fi Grandstand (3 bays x 256px)
    const standTop = Math.max(30, h - 56);
    const deckTop = standTop + 4;
    const deckBottom = h - 13;
    const deckH = Math.max(24, deckBottom - deckTop);

    for (let bay = 0; bay < 3; bay++) {
      const bx = bay * 256 + 10;
      const bw = 236;

      // Curved glass dome canopy
      const canopyGrad = ctx.createLinearGradient(0, standTop - 16, 0, standTop + 2);
      canopyGrad.addColorStop(0, "#E0F2FE");
      canopyGrad.addColorStop(0.5, "#F8FAFC");
      canopyGrad.addColorStop(1, "#CBD5E1");
      ctx.fillStyle = canopyGrad;
      ctx.beginPath();
      ctx.moveTo(bx - 4, standTop + 1);
      ctx.quadraticCurveTo(bx + bw * 0.5, standTop - 21, bx + bw + 4, standTop + 1);
      ctx.closePath();
      ctx.fill();

      // Solar panel grid lines on glass canopy
      ctx.strokeStyle = "rgba(6, 182, 212, 0.30)";
      ctx.lineWidth = 1;
      for (let gx = bx + 28; gx < bx + bw - 16; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, standTop + 1);
        ctx.lineTo(gx, standTop - 11);
        ctx.stroke();
      }

      // White-silver alloy canopy rim + thin cyan accent
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(bx - 5, standTop, bw + 10, 4);
      ctx.fillStyle = "#06B6D4";
      ctx.fillRect(bx - 2, standTop + 3, bw + 4, 1.5);

      // Recessed dark-slate seating deck (left clean for Layer 2 animated crowd!)
      ctx.fillStyle = "#1E293B";
      ctx.fillRect(bx + 4, deckTop, bw - 8, deckH);

      // Subtle stepped seating tiers
      const rowH = deckH / 3;
      for (let r = 0; r < 3; r++) {
        ctx.fillStyle = r % 2 === 0 ? "#243247" : "#2E3F57";
        ctx.fillRect(bx + 4, deckTop + r * rowH, bw - 8, rowH - 1);
        ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
        ctx.fillRect(bx + 4, deckTop + (r + 1) * rowH - 1, bw - 8, 1);
      }

      // White-silver alloy structural pillars
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(bx, deckTop, 5, deckH + 2);
      ctx.fillRect(bx + bw - 5, deckTop, 5, deckH + 2);
      ctx.fillStyle = "#94A3B8";
      ctx.fillRect(bx + 4, deckTop, 1.5, deckH + 2);
      ctx.fillRect(bx + bw - 5, deckTop, 1.5, deckH + 2);
    }

    // 4. Sci-Fi LED ribbon bar along grandstand foot
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, h - 13, tileW, 13);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(0, h - 13, tileW, 2);
    ctx.fillStyle = "#00E5FF";
    ctx.fillRect(0, h - 7, tileW, 2.5);
    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    for (let lx = 0; lx < tileW; lx += 32) {
      ctx.fillRect(lx, h - 9, 10, 6);
    }

    cachedGrandstandKey = key;
    grandstandTileCache = { canvas, width: tileW, height: h, deckTop, deckH };
    return grandstandTileCache;
  }

  // Sci-Fi Brushed White-Silver Alloy Rail (seamless 512px)
  function drawAlloyRail(ctx, tileW, y, railH, isTop) {
    ctx.fillStyle = "#CBD5E1";
    ctx.fillRect(0, y, tileW, railH);
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(0, y + 2, tileW, 4);
    ctx.fillStyle = "#94A3B8";
    ctx.fillRect(0, y + railH - 3, tileW, 3);
    ctx.fillStyle = "#06B6D4";
    ctx.fillRect(0, isTop ? y + railH - 2 : y + 1, tileW, 1.5);

    // Modular rail posts every 64px
    for (let px = 0; px < tileW; px += 64) {
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(px + 28, y + 1, 8, railH - 2);
      ctx.fillStyle = "#06B6D4";
      ctx.fillRect(px + 30, y + 4, 4, railH - 8);
    }
  }

  // Layer 1: Bio-Turf Track Tile (512px seamless: #4F9D36 / #5BB13F + subtle cyan edge circuits)
  function ensureTrackTileCache(trackHeight, laneCount, mapSize, dpr) {
    const h = Math.max(100, Math.round(trackHeight));
    const key = `${h}_${laneCount}_${mapSize}_${dpr}`;
    if (trackTileCache && cachedTrackKey === key) return trackTileCache;

    const tileW = TRACK_TILE_WIDTH;
    const railH = RAIL_HEIGHT;
    const roadTop = railH;
    const roadBottom = h - railH;
    const roadH = Math.max(40, roadBottom - roadTop);

    const { canvas, ctx } = makeOffscreen(tileW, h, dpr);

    // 1. Alternating Bio-Turf vertical stripes (#4F9D36 and #5BB13F, zero black outlines)
    const stripeW = 32;
    for (let sx = 0; sx < tileW; sx += stripeW) {
      ctx.fillStyle = ((sx / stripeW) & 1) === 0 ? "#4F9D36" : "#5BB13F";
      ctx.fillRect(sx, roadTop, stripeW, roadH);
    }

    // Subtle turf micro-specks
    let seed = 4099 + h * 17;
    const fleckCount = Math.min(280, Math.round((tileW * roadH) / 680));
    for (let i = 0; i < fleckCount; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const gx = seed % tileW;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const gy = roadTop + (seed % roadH);
      ctx.fillStyle = (i & 1) === 0 ? "rgba(255, 255, 255, 0.08)" : "rgba(21, 83, 45, 0.14)";
      ctx.fillRect(gx, gy, 2, 1);
    }

    // 2. Subtle cyan tech circuit traces along top/bottom 14% edge bands only (keep center clean!)
    ctx.strokeStyle = "rgba(34, 211, 238, 0.28)";
    ctx.fillStyle = "rgba(34, 211, 238, 0.36)";
    ctx.lineWidth = 1.5;
    const bandTop = roadTop + Math.min(22, roadH * 0.11);
    const bandBot = roadBottom - Math.min(22, roadH * 0.11);

    // Top circuit line with angled step & nodes
    ctx.beginPath();
    ctx.moveTo(0, bandTop);
    ctx.lineTo(96, bandTop);
    ctx.lineTo(116, bandTop + 10);
    ctx.lineTo(256, bandTop + 10);
    ctx.lineTo(276, bandTop);
    ctx.lineTo(410, bandTop);
    ctx.lineTo(426, bandTop + 8);
    ctx.lineTo(512, bandTop);
    ctx.stroke();

    // Bottom circuit line mirrored
    ctx.beginPath();
    ctx.moveTo(0, bandBot);
    ctx.lineTo(120, bandBot);
    ctx.lineTo(140, bandBot - 10);
    ctx.lineTo(290, bandBot - 10);
    ctx.lineTo(310, bandBot);
    ctx.lineTo(440, bandBot);
    ctx.lineTo(458, bandBot - 8);
    ctx.lineTo(512, bandBot);
    ctx.stroke();

    const nodes = [
      [96, bandTop], [256, bandTop + 10], [410, bandTop],
      [120, bandBot], [290, bandBot - 10], [440, bandBot]
    ];
    for (let n = 0; n < nodes.length; n++) {
      ctx.beginPath();
      ctx.arc(nodes[n][0], nodes[n][1], 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Faint horizontal speed lane dividers (dashed [16, 16] wraps 512px seamlessly)
    if (laneCount > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([16, 16]);
      ctx.beginPath();
      for (let i = 1; i < laneCount; i++) {
        const y = Math.round(roadTop + (roadH / laneCount) * i) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(tileW, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 4. Sci-Fi Alloy Rails top & bottom
    drawAlloyRail(ctx, tileW, 0, railH, true);
    drawAlloyRail(ctx, tileW, h - railH, railH, false);

    cachedTrackKey = key;
    trackTileCache = { canvas, width: tileW, height: h };
    return trackTileCache;
  }

  // Sci-Fi Metallic START Launch Bays (centered on exact startOffsetX)
  function ensureStartLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (startLineCache && cachedStartKey === key) return startLineCache;

    const w = 28;
    const anchorX = 16;
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    // Metallic bay floor plate
    ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
    ctx.fillRect(0, 0, anchorX, h);
    ctx.fillStyle = "#94A3B8";
    ctx.fillRect(anchorX - 3, 0, 3, h);

    // Launch stall dividers
    const bayStep = Math.max(22, Math.floor(h / 10));
    ctx.fillStyle = "#CBD5E1";
    for (let y = 0; y < h; y += bayStep) {
      ctx.fillRect(0, y, anchorX - 2, 2);
      ctx.fillStyle = "#06B6D4";
      ctx.fillRect(anchorX - 6, y + 6, 3, Math.min(8, bayStep - 10));
      ctx.fillStyle = "#CBD5E1";
    }

    // Crisp start chalk/hologram strip
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(anchorX - 1, 0, 3, h);
    ctx.fillStyle = "#00E5FF";
    ctx.fillRect(anchorX + 2, 0, 2, h);

    cachedStartKey = key;
    startLineCache = { canvas, width: w, height: h, anchorX };
    return startLineCache;
  }

  // Digital Checkered FINISH Strip + White-Silver Hologram Portal (at exact startOffsetX + trackLength)
  function ensureFinishLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (finishLineCache && cachedFinishKey === key) return finishLineCache;

    const sq = 8;
    const cols = 3;
    const w = sq * cols + 10; // 24px checkers + portal rails
    const { canvas, ctx } = makeOffscreen(w, h, dpr);
    const rows = Math.ceil(h / sq);

    // Digital black-and-white checkered floor
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const y = r * sq;
        const cellH = Math.min(sq, h - y);
        ctx.fillStyle = (r + c) % 2 === 0 ? "#FFFFFF" : "#0F172A";
        ctx.fillRect(c * sq, y, sq, cellH);
      }
    }

    // Cyan hologram emitter strip on leading & trailing edges
    ctx.fillStyle = "#00E5FF";
    ctx.fillRect(0, 0, 2.5, h);
    ctx.fillRect(sq * cols, 0, 2, h);

    // Brushed white-silver portal cap top & bottom
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(0, 0, w, 12);
    ctx.fillRect(0, h - 12, w, 12);
    ctx.fillStyle = "#00E5FF";
    ctx.fillRect(2, 4, w - 4, 3);
    ctx.fillRect(2, h - 7, w - 4, 3);

    cachedFinishKey = key;
    finishLineCache = { canvas, width: w, height: h };
    return finishLineCache;
  }

  // PRESERVED existing vertical dashed milestone lines (coordinates untouched!)
  function ensureMilestoneLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (milestoneLineCache && cachedMilestoneKey === key) return milestoneLineCache;

    const w = 4;
    const buildDashed = (color) => {
      const { canvas, ctx } = makeOffscreen(w, h, dpr);
      ctx.fillStyle = color;
      for (let y = 1; y < h - 1; y += 12) {
        ctx.fillRect(1, y, 2, Math.min(6, h - 1 - y));
      }
      return canvas;
    };

    cachedMilestoneKey = key;
    milestoneLineCache = {
      normal: buildDashed("rgba(255, 255, 255, 0.36)"),
      danger: buildDashed("rgba(250, 204, 21, 0.65)"),
      width: w,
      height: h,
      halfW: w * 0.5
    };
    return milestoneLineCache;
  }

  function makeMarkerBadge(text, textColor, borderColor, bgColor, dpr) {
    const font = "800 10px 'Segoe UI', system-ui, sans-serif";
    const mCtx = getMeasureCtx();
    mCtx.font = font;
    const textW = Math.ceil(mCtx.measureText(text).width);
    const padX = 6;
    const pillW = Math.max(30, textW + padX * 2);
    const pillH = 16;
    const cw = pillW + 2;
    const ch = pillH + 2;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(1, 1, pillW, pillH, 4);
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(1, 1, pillW, pillH, 4);
    ctx.stroke();

    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = textColor;
    ctx.fillText(text, cw / 2, ch / 2 + 0.5);
    return { canvas, width: cw, height: ch, halfW: cw / 2 };
  }

  function ensureMarkerBadges(dpr) {
    if (cachedMarkerDpr === dpr && markerBadgeCache.START) return;
    cachedMarkerDpr = dpr;
    markerBadgeCache.START = makeMarkerBadge("START", "#0E7490", "#06B6D4", "rgba(255, 255, 255, 0.96)", dpr);
    markerBadgeCache["20%"] = makeMarkerBadge("20%", "#334155", "rgba(15, 23, 42, 0.25)", "rgba(255, 255, 255, 0.92)", dpr);
    markerBadgeCache["40%"] = makeMarkerBadge("40%", "#334155", "rgba(15, 23, 42, 0.25)", "rgba(255, 255, 255, 0.92)", dpr);
    markerBadgeCache["60%"] = makeMarkerBadge("60% ⚡", "#0E7490", "#06B6D4", "rgba(236, 254, 255, 0.96)", dpr);
    markerBadgeCache["80%"] = makeMarkerBadge("80% ⚡", "#B45309", "#F59E0B", "rgba(254, 252, 232, 0.96)", dpr);
    markerBadgeCache.FINISH = makeMarkerBadge("🏁 FINISH", "#0F172A", "#06B6D4", "rgba(224, 242, 254, 0.98)", dpr);
  }

  // Vivid 12-color team pill badge attached right over rider/saddle (0 fillText per frame)
  function renderHorseBadge(horse, drawSize, dpr, isDense) {
    const team = JOCKEY_COLORS[horse.variantIndex % JOCKEY_COLORS.length];
    const fontSize = isDense ? 8.5 : (drawSize >= 56 ? 9.5 : 9);
    const font = `900 ${fontSize}px 'Segoe UI', system-ui, sans-serif`;

    const mCtx = getMeasureCtx();
    mCtx.font = font;
    const textW = Math.ceil(mCtx.measureText(horse.shortLabel).width);

    const padX = isDense ? 4 : 5;
    const pillW = Math.max(isDense ? 20 : 24, textW + padX * 2);
    const pillH = isDense ? 12 : (fontSize + 4.5);
    const cw = pillW + 2;
    const ch = pillH + 2;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);

    ctx.fillStyle = team.hex;
    ctx.beginPath();
    ctx.roundRect(1, 1, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(1, 1, pillW, pillH, pillH / 2);
    ctx.stroke();

    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = team.text || "#FFFFFF";
    ctx.fillText(horse.shortLabel, cw / 2, ch / 2 + 0.5);

    return { canvas, width: cw, height: ch, halfW: cw / 2 };
  }

  const RANK_SUFFIX = ["", "LEAD", "2ND", "3RD", "4TH", "5TH"];

  function ensureRankTag(rank, horse, dpr) {
    if (cachedRankTagDpr !== dpr) {
      rankTagCache.clear();
      cachedRankTagDpr = dpr;
    }
    const key = `${rank}_${horse.shortLabel}`;
    if (rankTagCache.has(key)) return rankTagCache.get(key);

    const label = `${horse.shortLabel} - ${RANK_SUFFIX[rank] || `#${rank}`}`;
    const isLead = rank === 1;
    const font = isLead
      ? "900 9.5px 'Segoe UI', system-ui, sans-serif"
      : "800 8.5px 'Segoe UI', system-ui, sans-serif";
    const mCtx = getMeasureCtx();
    mCtx.font = font;
    const textW = Math.ceil(mCtx.measureText(label).width);
    const padX = isLead ? 7 : 5;
    const pillW = textW + padX * 2;
    const pillH = isLead ? 16 : 14;
    const cw = pillW + 2;
    const ch = pillH + 2;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);
    ctx.fillStyle = isLead ? "#FACC15" : "rgba(255, 255, 255, 0.94)";
    ctx.beginPath();
    ctx.roundRect(1, 1, pillW, pillH, 5);
    ctx.fill();

    ctx.strokeStyle = isLead ? "#0F172A" : "#06B6D4";
    ctx.lineWidth = isLead ? 1.4 : 1.1;
    ctx.beginPath();
    ctx.roundRect(1, 1, pillW, pillH, 5);
    ctx.stroke();

    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#0F172A";
    ctx.fillText(label, cw / 2, ch / 2 + 0.5);

    const tag = { canvas, width: cw, height: ch, halfW: cw / 2 };
    rankTagCache.set(key, tag);
    return tag;
  }

  function buildHorseCaches(horses) {
    if (!horses || horses.length === 0) return;
    const drawSize = computeHorseDrawSize(horses.length);
    const isDense = horses.length > 40;
    cachedDrawSize = drawSize;

    loadMechaAtlas();
    ensureShadowCache(drawSize, cachedDpr);
    ensureBoostTrailCache(drawSize, cachedDpr);
    ensureLeaderHaloCache(drawSize, cachedDpr);
    ensureDustCache(drawSize, cachedDpr);

    const rosterKey = `${horses.length}_${horses[0].id}_${horses[0].shortLabel}_${horses[horses.length - 1].id}_${horses[horses.length - 1].shortLabel}_${drawSize}_${cachedDpr}_${isDense ? 1 : 0}`;
    if (cachedBadgeRosterKey !== rosterKey || badgeCache.size !== horses.length) {
      badgeCache.clear();
      rankTagCache.clear();
      for (let i = 0; i < horses.length; i++) {
        const h = horses[i];
        badgeCache.set(h.id, renderHorseBadge(h, drawSize, cachedDpr, isDense));
      }
      cachedBadgeRosterKey = rosterKey;
    }
  }

  function syncViewport(canvas, ctx, hudTopEl) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    viewWidth = Math.max(300, Math.floor(rect.width));
    viewHeight = Math.max(220, Math.floor(rect.height));

    const dprChanged = cachedDpr !== dpr;
    cachedDpr = dpr;

    const targetW = Math.floor(viewWidth * dpr);
    const targetH = Math.floor(viewHeight * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (hudTopEl) {
      const hudRect = hudTopEl.getBoundingClientRect();
      const bottomOfHud = hudRect.bottom - rect.top;
      hudTopInset = Math.max(66, Math.ceil(bottomOfHud + 42));
    } else {
      hudTopInset = 114;
    }

    ensureMarkerBadges(dpr);
    return { width: viewWidth, height: viewHeight, dprChanged };
  }

  function getTrackBounds(horseCount) {
    const isCompact = viewHeight < 460 || viewWidth < 600;
    let stadiumHeight;
    if (viewHeight >= 560) {
      stadiumHeight = Math.max(122, Math.min(Math.floor(viewHeight * 0.25), hudTopInset));
    } else if (viewHeight >= 450) {
      stadiumHeight = Math.max(106, Math.min(Math.floor(viewHeight * 0.27), hudTopInset));
    } else {
      stadiumHeight = Math.max(82, Math.min(98, Math.round(viewHeight * 0.25)));
    }

    const trackTop = stadiumHeight;
    const availBelow = Math.max(120, viewHeight - trackTop);

    const profileMargin = isCompact ? 6 : 10;
    const trackHeight = Math.max(Math.min(availBelow - 4, 150), Math.round(availBelow - profileMargin));
    const trackBottom = trackTop + trackHeight;
    const railHeight = RAIL_HEIGHT;
    const roadTop = trackTop + railHeight;
    const roadBottom = trackBottom - railHeight;

    return {
      stadiumHeight,
      top: trackTop,
      bottom: trackBottom,
      height: trackHeight,
      railHeight,
      roadTop,
      roadBottom,
      roadHeight: Math.max(40, roadBottom - roadTop)
    };
  }

  function resolveLaneCount(horseCount) {
    const count = Math.max(2, horseCount || 2);
    if (count <= 12) return count;
    if (viewHeight < 420) {
      return Math.max(4, Math.round((currentMapProfile.laneCount || 6) * 0.6));
    }
    return currentMapProfile.laneCount || 6;
  }

  // Layer 2: Dynamic Animated Crowd inside modular grandstand seating decks + Mexican Wave + Flashes
  function drawDynamicCrowd(ctx, standTile, standOffsetX, animTime, leadScreenX, progress, lowFx) {
    const sTileW = standTile.width;
    const deckTop = standTile.deckTop;
    const rowH = standTile.deckH / 3;
    const step = lowFx ? 3 : 1;
    const baseAmp = 1.0 + progress * 2.2;
    const waveRadius = 160;
    const flashRate = progress > 0.65 ? 0.08 : 0.03;

    for (let tx = Math.floor(standOffsetX); tx < viewWidth; tx += sTileW) {
      for (let i = 0; i < crowdPool.length; i += step) {
        const sp = crowdPool[i];
        const sx = tx + sp.tileX;
        if (sx < -8 || sx > viewWidth + 8) continue;

        const distLead = Math.abs(sx - leadScreenX);
        const inWave = distLead <= waveRadius;
        const amp = inWave ? baseAmp * 1.8 : baseAmp;
        const bounce = Math.sin(animTime * sp.freq + sp.phase) * amp;
        const sy = deckTop + (sp.row + 0.68) * rowH - Math.max(0, bounce);

        // Torso
        ctx.fillStyle = sp.shirt;
        ctx.fillRect(Math.round(sx - 2.2), Math.round(sy - 3), 4.4, 5);
        // Head
        ctx.fillStyle = sp.skin;
        ctx.beginPath();
        ctx.arc(Math.round(sx), Math.round(sy - 4.8), 1.9, 0, Math.PI * 2);
        ctx.fill();

        // Mexican Wave lightsticks (cyan / gold)
        if (inWave && !lowFx) {
          const sway = Math.sin(animTime * 9 + sp.phase) * 2;
          ctx.strokeStyle = sp.stickColor;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx + 2, sy - 2);
          ctx.lineTo(sx + 3.5 + sway, sy - 8.5);
          ctx.stroke();
        }

        // Random camera flashes (120ms burst)
        if (!lowFx) {
          const pulse = Math.sin(animTime * 22 + sp.flashSeed * 197.3);
          if (pulse > 1 - flashRate) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
            ctx.beginPath();
            ctx.arc(sx, sy - 4.5, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  // Layer 2: 2–3 Camera Drones gently hovering near the Top 1–5 pack
  function drawCameraDrones(ctx, bounds, animTime, leadScreenX, lowFx) {
    if (lowFx) return;
    const droneCount = viewWidth < 600 ? 2 : 3;
    for (let i = 0; i < droneCount; i++) {
      const isTop = i % 2 === 0;
      const offsetX = i === 0 ? -40 : i === 1 ? -145 : 75;
      const dx = Math.max(40, Math.min(viewWidth - 40, leadScreenX + offsetX + Math.sin(animTime * 1.4 + i * 2.1) * 22));
      const baseY = isTop ? bounds.roadTop + 14 : bounds.roadBottom - 16;
      const dy = baseY + Math.sin(animTime * 3.1 + i * 1.7) * 3.5;

      // Soft translucent scan beam
      ctx.fillStyle = "rgba(0, 229, 255, 0.08)";
      ctx.beginPath();
      if (isTop) {
        ctx.moveTo(dx - 5, dy + 4);
        ctx.lineTo(dx + 5, dy + 4);
        ctx.lineTo(dx + 22, dy + 56);
        ctx.lineTo(dx - 22, dy + 56);
      } else {
        ctx.moveTo(dx - 5, dy - 4);
        ctx.lineTo(dx + 5, dy - 4);
        ctx.lineTo(dx + 22, dy - 56);
        ctx.lineTo(dx - 22, dy - 56);
      }
      ctx.closePath();
      ctx.fill();

      // Drone body
      ctx.fillStyle = "#F8FAFC";
      ctx.strokeStyle = "#0F172A";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(dx, dy, 8, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glowing cyan eye & rotor glow
      ctx.fillStyle = "#00E5FF";
      ctx.beginPath();
      ctx.arc(dx, dy, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 229, 255, 0.65)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dx - 11, dy - 3);
      ctx.lineTo(dx - 4, dy - 3);
      ctx.moveTo(dx + 4, dy - 3);
      ctx.lineTo(dx + 11, dy - 3);
      ctx.stroke();
    }
  }

  // Layer 2: Chasing glowing cyan >>> chevron clusters on turf
  function drawChasingChevrons(ctx, bounds, cameraX, laneCount, animTime, lowFx) {
    if (lowFx) return;
    const period = 320;
    const laneH = bounds.roadHeight / Math.max(1, laneCount);
    const laneStep = laneCount >= 8 ? 3 : laneCount >= 5 ? 2 : 1;
    const activeIdx = Math.floor(animTime * 4) % 3;
    const scrollX = -(((cameraX) % period + period) % period);

    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let lane = 1; lane < laneCount; lane += laneStep) {
      const cy = Math.round(bounds.roadTop + (lane + 0.5) * laneH);
      for (let bx = scrollX; bx < viewWidth + 60; bx += period) {
        const cx = bx + (lane % 2 === 0 ? 90 : 230);
        if (cx < -40 || cx > viewWidth + 40) continue;
        for (let k = 0; k < 3; k++) {
          const kx = cx + k * 11;
          ctx.strokeStyle = k === activeIdx ? "rgba(0, 229, 255, 0.42)" : "rgba(255, 255, 255, 0.16)";
          ctx.beginPath();
          ctx.moveTo(kx - 4, cy - 6);
          ctx.lineTo(kx + 4, cy);
          ctx.lineTo(kx - 4, cy + 6);
          ctx.stroke();
        }
      }
    }
  }

  function drawTrack(ctx, state, bounds, laneCount, animTime, leadScreenX, progress, lowFx) {
    ensureMarkerBadges(cachedDpr);

    // Layer 1: Sci-Fi Grandstand Parallax (0.25x)
    const standTile = ensureGrandstandTileCache(bounds.stadiumHeight, cachedDpr);
    const sTileW = standTile.width;
    const standOffsetX = -(((state.cameraX * GRANDSTAND_PARALLAX) % sTileW + sTileW) % sTileW);
    for (let x = Math.floor(standOffsetX); x < viewWidth; x += sTileW) {
      ctx.drawImage(standTile.canvas, x, 0, sTileW, bounds.stadiumHeight);
    }

    // Layer 2: Dynamic Crowd inside recessed grandstand bays
    drawDynamicCrowd(ctx, standTile, standOffsetX, animTime, leadScreenX, progress, lowFx);

    // Layer 1: Bio-Turf Track (1.0x)
    const trackTile = ensureTrackTileCache(bounds.height, laneCount, currentMapProfile.size, cachedDpr);
    const tTileW = trackTile.width;
    const trackOffsetX = -(((state.cameraX % tTileW) + tTileW) % tTileW);
    for (let x = Math.floor(trackOffsetX); x < viewWidth; x += tTileW) {
      ctx.drawImage(trackTile.canvas, x, bounds.top, tTileW, bounds.height);
    }

    // Clean mint apron below track
    if (bounds.bottom < viewHeight) {
      ctx.fillStyle = "#F2FBF6";
      ctx.fillRect(0, bounds.bottom, viewWidth, viewHeight - bounds.bottom);
    }

    // Layer 2: Chasing cyan >>> floor chevrons
    drawChasingChevrons(ctx, bounds, state.cameraX, laneCount, animTime, lowFx);

    // PRESERVED Layer 1: Existing 90-degree Vertical World Milestones (exact original coords!)
    const labelY = Math.max(4, bounds.top - 18);
    const markers = [
      { ratio: 0.2, key: "20%", danger: false },
      { ratio: 0.4, key: "40%", danger: false },
      { ratio: 0.6, key: "60%", danger: true },
      { ratio: 0.8, key: "80%", danger: true }
    ];

    const milestoneLines = ensureMilestoneLineCache(bounds.roadHeight, cachedDpr);
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const screenX = Math.round(state.startOffsetX + state.trackLength * m.ratio - state.cameraX);
      if (screenX < -50 || screenX > viewWidth + 50) continue;

      ctx.drawImage(
        m.danger ? milestoneLines.danger : milestoneLines.normal,
        Math.round(screenX - milestoneLines.halfW),
        bounds.roadTop,
        milestoneLines.width,
        milestoneLines.height
      );

      const badge = markerBadgeCache[m.key];
      if (badge) {
        ctx.drawImage(badge.canvas, Math.round(screenX - badge.halfW), labelY, badge.width, badge.height);
      }
    }

    // START Gate (at exact startOffsetX)
    const startScreenX = Math.round(state.startOffsetX - state.cameraX);
    if (startScreenX > -55 && startScreenX < viewWidth + 55) {
      const startSprite = ensureStartLineCache(bounds.roadHeight, cachedDpr);
      ctx.drawImage(
        startSprite.canvas,
        startScreenX - startSprite.anchorX,
        bounds.roadTop,
        startSprite.width,
        startSprite.height
      );

      // Layer 2: Glowing START laser barrier (on when idle, flashes off over 0.25s on launch)
      const laserAlpha = state.phase === "idle"
        ? 0.78 + Math.sin(animTime * 6) * 0.16
        : state.elapsedTime < 0.25
          ? Math.max(0, 1 - state.elapsedTime / 0.25) * 0.9
          : 0;
      if (laserAlpha > 0.02) {
        ctx.fillStyle = `rgba(0, 229, 255, ${(laserAlpha * 0.35).toFixed(2)})`;
        ctx.fillRect(startScreenX - 3, bounds.roadTop, 9, bounds.roadHeight);
        ctx.fillStyle = `rgba(224, 242, 254, ${laserAlpha.toFixed(2)})`;
        ctx.fillRect(startScreenX + 1, bounds.roadTop, 2, bounds.roadHeight);
      }

      const startBadge = markerBadgeCache.START;
      if (startBadge) {
        ctx.drawImage(startBadge.canvas, Math.round(startScreenX - startBadge.halfW), labelY, startBadge.width, startBadge.height);
      }
    }

    // FINISH Gate (at exact startOffsetX + trackLength)
    const finishScreenX = Math.round(state.startOffsetX + state.trackLength - state.cameraX);
    if (finishScreenX > -65 && finishScreenX < viewWidth + 65) {
      const finishSprite = ensureFinishLineCache(bounds.roadHeight, cachedDpr);
      ctx.drawImage(finishSprite.canvas, finishScreenX, bounds.roadTop, finishSprite.width, finishSprite.height);

      const finishBadge = markerBadgeCache.FINISH;
      if (finishBadge) {
        ctx.drawImage(
          finishBadge.canvas,
          Math.round(finishScreenX + finishSprite.width / 2 - finishBadge.halfW),
          labelY,
          finishBadge.width,
          finishBadge.height
        );
      }
    }
  }

  function resolveAnim(horse, elapsedTime) {
    const isDNF = horse.status === "dnf";
    const isStun = horse.stunTimer > 0 && !isDNF;
    const isBoost = horse.boostTimer > 0 && !isDNF && !isStun;
    const isMoving = horse.vx > 8 && !isDNF && !isStun;
    let row = 0, col = 0;
    if (isDNF || isStun) {
      row = 2;
      col = Math.floor(elapsedTime * 6) % 4;
    } else if (isBoost) {
      row = 1;
      col = Math.floor(elapsedTime * 11) % 3;
    } else if (isMoving) {
      row = 0;
      col = Math.floor(horse.x / 20 + horse.animOffset) % 4;
    }
    return { row, col, isDNF, isBoost, isStun, isMoving };
  }

  // Layer 3: Ground Scorch Marks (fade smoothly over 3s) & Meteor Warning Reticles (0.6s)
  function drawGroundEffects(ctx, state, minY, usableHeight, maxY, animTime) {
    const scorches = state.scorchMarks;
    if (scorches && scorches.length > 0) {
      for (let i = 0; i < scorches.length; i++) {
        const sc = scorches[i];
        const sx = state.startOffsetX + sc.worldX - state.cameraX;
        if (sx < -60 || sx > viewWidth + 60) continue;
        const rawY = minY + sc.laneRatio * usableHeight;
        const sy = Math.max(minY, Math.min(maxY, rawY)) + 16;
        const alpha = Math.max(0, sc.timer / sc.maxDuration) * 0.45;
        ctx.fillStyle = `rgba(30, 20, 14, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 22, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(249, 115, 22, ${(alpha * 0.45).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 12, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const meteors = state.activeMeteors;
    if (meteors && meteors.length > 0) {
      for (let i = 0; i < meteors.length; i++) {
        const m = meteors[i];
        if (m.phase !== "warning" || !m.horse) continue;
        const sx = state.startOffsetX + m.horse.x - state.cameraX;
        if (sx < -80 || sx > viewWidth + 80) continue;
        const rawY = minY + m.horse.laneRatio * usableHeight;
        const sy = Math.max(minY, Math.min(maxY, rawY)) + 14;
        const p = 1 - Math.max(0, m.timer / m.duration); // 0 -> 1
        const r = 34 - p * 20;

        ctx.strokeStyle = `rgba(239, 68, 68, ${(0.55 + p * 0.40).toFixed(2)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(sx, sy, r, r * 0.44, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "rgba(249, 115, 22, 0.85)";
        ctx.lineWidth = 1.4;
        const cross = 10 + (1 - p) * 6;
        ctx.beginPath();
        ctx.moveTo(sx - cross, sy);
        ctx.lineTo(sx + cross, sy);
        ctx.moveTo(sx, sy - cross * 0.45);
        ctx.lineTo(sx, sy + cross * 0.45);
        ctx.stroke();

        ctx.fillStyle = `rgba(249, 115, 22, ${(0.12 + Math.sin(animTime * 28) * 0.06).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, r * 0.85, r * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawHorse(ctx, horse, screenX, screenY, elapsedTime, drawSize, lowFx) {
    const useMecha = SPRITE_STATE.ready && SPRITE_STATE.variantAtlases.length > 0;
    const animFrame = horse.animator ? horse.animator.getFrame() : null;
    const fallback = resolveAnim(horse, elapsedTime);

    const isDNF = horse.status === "dnf";
    const isMeteorHit = animFrame ? animFrame.state === "meteor_hit" : false;
    const isStunnedState = animFrame ? animFrame.state === "stunned" : fallback.isStun;
    const isBoost = animFrame ? animFrame.state === "boost" : fallback.isBoost;
    const isStun = isMeteorHit || isStunnedState;
    const isMoving = horse.vx > 8 && !isDNF && !isStun;
    const isLeader = horse.rank === 1 && !isDNF;

    const frameAspect = useMecha ? (MECHA_CELL_H / MECHA_CELL_W) : (SPRITE_FRAME_H / SPRITE_FRAME_W);
    const pivotU = useMecha ? MECHA_PIVOT_U : BODY_ANCHOR_U;
    const pivotV = useMecha ? MECHA_PIVOT_V : HOOF_BOTTOM_V;
    const drawW = drawSize;
    const drawH = Math.round(drawSize * frameAspect);

    let wobble = 0;
    if (isMeteorHit && animFrame && (animFrame.col === 1 || animFrame.col === 2)) {
      wobble = Math.sin(elapsedTime * 52 + horse.animOffset) * 2.6;
    } else if (isStunnedState && !isDNF) {
      wobble = Math.sin(elapsedTime * 22 + horse.animOffset) * 1.1;
    }

    const bodyX = screenX + wobble;
    const footY = screenY + drawH * 0.34;
    const drawX = bodyX - drawW * pivotU;
    const drawY = footY - drawH * pivotV;

    // 1. Dynamic turf shadow (scales slightly with gallop stride)
    if (shadowCache) {
      const col = animFrame ? animFrame.col : fallback.col;
      const lift = isMoving ? (col === 1 || col === 3 ? 0.90 : 1.04) : 1.0;
      const sw = Math.round(shadowCache.width * lift);
      const sh = Math.round(shadowCache.height * lift);
      ctx.drawImage(shadowCache.canvas, Math.round(bodyX - sw * 0.5), Math.round(footY - sh * 0.5), sw, sh);
    }

    // 2. TOP 1 Golden Aura Halo (#FACC15)
    if (isLeader && leaderHaloCache) {
      const pulse = lowFx ? 1 : (0.96 + Math.sin(elapsedTime * 7) * 0.05);
      const hs = Math.round(leaderHaloCache.size * pulse);
      ctx.drawImage(
        leaderHaloCache.canvas,
        Math.round(bodyX - hs * 0.5),
        Math.round(footY - drawH * 0.42 - hs * 0.5),
        hs,
        hs
      );
    }

    // 3. Dust kick behind hooves
    if (!lowFx && isMoving && horse.vx > 24 && dustCache) {
      const dustFrame = Math.floor(horse.x / 18 + horse.animOffset) % dustCache.frames;
      ctx.drawImage(
        dustCache.canvas,
        dustFrame * dustCache.frameW * cachedDpr,
        0,
        dustCache.frameW * cachedDpr,
        dustCache.frameH * cachedDpr,
        Math.round(drawX + drawW * 0.14 - dustCache.frameW),
        Math.round(footY - dustCache.frameH + 2),
        dustCache.frameW,
        dustCache.frameH
      );
    }

    // 4. Electric cyan jet exhaust + chevrons when boosting
    if (isBoost && boostTrailCache) {
      ctx.drawImage(
        boostTrailCache.canvas,
        Math.round(drawX + drawW * 0.20 - boostTrailCache.width),
        Math.round(footY - drawH * 0.40 - boostTrailCache.halfH),
        boostTrailCache.width,
        boostTrailCache.height
      );
    }

    // 5. Mecha Horse sprite from normalized 4x4 WebP atlas
    if (useMecha) {
      const vIdx = ((horse.variantIndex % SPRITE_STATE.variantAtlases.length) + SPRITE_STATE.variantAtlases.length) % SPRITE_STATE.variantAtlases.length;
      const atlas = SPRITE_STATE.variantAtlases[vIdx];
      const col = animFrame ? animFrame.col : fallback.col;
      const row = animFrame ? animFrame.row : fallback.row;
      ctx.drawImage(
        atlas,
        col * MECHA_CELL_W,
        row * MECHA_CELL_H,
        MECHA_CELL_W,
        MECHA_CELL_H,
        Math.round(drawX),
        Math.round(drawY),
        drawW,
        drawH
      );
    } else {
      const atlas = ensureHorseAtlas(horse.variantIndex);
      ctx.drawImage(
        atlas,
        fallback.col * SPRITE_FRAME_W,
        fallback.row * SPRITE_FRAME_H,
        SPRITE_FRAME_W,
        SPRITE_FRAME_H,
        Math.round(drawX),
        Math.round(drawY),
        drawW,
        drawH
      );
    }

    // 6. Vivid compact badge over rider/saddle
    const badge = badgeCache.get(horse.id);
    if (badge) {
      const badgeAnchorV = useMecha ? 0.20 : 0.12;
      const badgeX = Math.round(bodyX - badge.halfW);
      const badgeY = Math.round(drawY + drawH * badgeAnchorV - badge.height);
      ctx.drawImage(badge.canvas, badgeX, badgeY, badge.width, badge.height);
    }

    return { bodyX, footY, drawY, drawH };
  }

  // Layer 4: TOP 1–5 Rank Tags (#ID - LEAD / 2ND..5TH) with Y-overlap avoidance
  function drawTop5RankTags(ctx, bounds) {
    if (top5Items.length === 0) return;
    top5Items.sort((a, b) => a.y - b.y);
    for (let i = 0; i < top5Items.length; i++) {
      const curr = top5Items[i];
      for (let j = 0; j < i; j++) {
        const prev = top5Items[j];
        if (Math.abs(curr.cx - prev.cx) < (curr.tag.width + prev.tag.width) * 0.5 + 3) {
          if (curr.y < prev.y + prev.tag.height + 2) {
            curr.y = prev.y + prev.tag.height + 2;
          }
        }
      }
      const clampedY = Math.max(bounds.roadTop + 2, Math.min(bounds.roadBottom - curr.tag.height - 2, curr.y));
      ctx.drawImage(
        curr.tag.canvas,
        Math.round(curr.cx - curr.tag.halfW),
        Math.round(clampedY),
        curr.tag.width,
        curr.tag.height
      );
    }
  }

  // Layer 5: Falling Meteor Fireballs, Photo-Finish Scanline & Finish Confetti
  function drawOverlayVFX(ctx, state, bounds, minY, usableHeight, maxY, lowFx) {
    // 1. Falling meteor fireballs
    const meteors = state.activeMeteors;
    if (meteors && meteors.length > 0) {
      for (let i = 0; i < meteors.length; i++) {
        const m = meteors[i];
        if (m.phase !== "impact") continue;
        const targetX = state.startOffsetX + m.impactX - state.cameraX;
        if (targetX < -120 || targetX > viewWidth + 120) continue;
        const rawY = minY + m.laneRatio * usableHeight;
        const targetY = Math.max(minY, Math.min(maxY, rawY)) + 8;
        const progress = 1 - Math.max(0, m.timer / m.duration); // 0 -> 1

        if (progress < 0.56) {
          const dropT = progress / 0.56;
          const mx = targetX - (1 - dropT) * 110;
          const my = targetY - (1 - dropT) * 190;

          // Flame tail
          const grad = ctx.createLinearGradient(mx - 42, my - 68, mx, my);
          grad.addColorStop(0, "rgba(249, 115, 22, 0)");
          grad.addColorStop(0.65, "rgba(239, 68, 68, 0.72)");
          grad.addColorStop(1, "rgba(250, 204, 21, 0.96)");
          ctx.strokeStyle = grad;
          ctx.lineWidth = 10;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(mx - 42, my - 68);
          ctx.lineTo(mx, my);
          ctx.stroke();

          // Glowing fireball core
          ctx.fillStyle = "#FEF08A";
          ctx.beginPath();
          ctx.arc(mx, my, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#F97316";
          ctx.lineWidth = 3;
          ctx.stroke();
        } else {
          // Expanding impact flash & smoke ring
          const burstT = (progress - 0.56) / 0.44;
          const alpha = Math.max(0, 1 - burstT);
          ctx.strokeStyle = `rgba(249, 115, 22, ${(alpha * 0.9).toFixed(2)})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.ellipse(targetX, targetY + 6, 12 + burstT * 36, 5 + burstT * 14, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = `rgba(148, 163, 184, ${(alpha * 0.45).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(targetX - 10 * burstT, targetY - 10 * burstT, 10 + burstT * 14, 0, Math.PI * 2);
          ctx.arc(targetX + 12 * burstT, targetY - 6 * burstT, 8 + burstT * 12, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2. Photo-Finish vertical cyan scanline at FINISH gate
    if (state.photoFinishTimer > 0) {
      const finishScreenX = Math.round(state.startOffsetX + state.trackLength - state.cameraX);
      const t = 1 - Math.max(0, state.photoFinishTimer / 0.65);
      const alpha = Math.max(0, 1 - t);
      const sweepX = finishScreenX + Math.sin(t * Math.PI * 2) * 14;
      ctx.fillStyle = `rgba(0, 229, 255, ${(alpha * 0.42).toFixed(2)})`;
      ctx.fillRect(sweepX - 8, bounds.roadTop, 16, bounds.roadHeight);
      ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.92).toFixed(2)})`;
      ctx.fillRect(sweepX - 1.5, bounds.roadTop, 3, bounds.roadHeight);
    }

    // 3. Finish-line celebration confetti
    const confetti = state.confetti;
    if (!lowFx && confetti && confetti.length > 0) {
      for (let i = 0; i < confetti.length; i++) {
        const c = confetti[i];
        const sx = state.startOffsetX + c.worldX - state.cameraX;
        if (sx < -20 || sx > viewWidth + 20) continue;
        const alpha = Math.max(0, Math.min(1, c.life));
        ctx.fillStyle = c.color;
        ctx.globalAlpha = alpha;
        ctx.fillRect(Math.round(sx), Math.round(bounds.roadTop + c.y), c.w, c.h);
      }
      ctx.globalAlpha = 1;
    }
  }

  function renderFrame(ctx, state) {
    const horses = state.bots;
    const horseCount = horses ? horses.length : 0;
    const lowFx = Boolean(state.config && state.config.lowFx);
    const animTime = state.animTime != null ? state.animTime : state.elapsedTime;
    const leader = state.rankedBots && state.rankedBots[0] ? state.rankedBots[0] : null;
    const leadWorldX = leader ? leader.x : 0;
    const leadScreenX = state.startOffsetX + leadWorldX - state.cameraX;
    const progress = state.trackLength > 0 ? Math.max(0, Math.min(1, leadWorldX / state.trackLength)) : 0;

    const bounds = getTrackBounds(horseCount);
    const laneCount = resolveLaneCount(horseCount);

    // Layer 1 + Layer 2 (sky, grandstand, dynamic crowd, Bio-Turf, milestones, gates)
    drawTrack(ctx, state, bounds, laneCount, animTime, leadScreenX, progress, lowFx);
    if (!horses || horseCount === 0) return;

    const useMecha = SPRITE_STATE.ready && SPRITE_STATE.variantAtlases.length > 0;
    const drawSize = cachedDrawSize || computeHorseDrawSize(horseCount);
    const frameAspect = useMecha ? (MECHA_CELL_H / MECHA_CELL_W) : (SPRITE_FRAME_H / SPRITE_FRAME_W);
    const pivotV = useMecha ? MECHA_PIVOT_V : HOOF_BOTTOM_V;
    const badgeAnchorV = useMecha ? 0.20 : 0.12;
    const drawH = Math.round(drawSize * frameAspect);
    const isDense = horseCount > 40;
    const badgeH = isDense ? 14 : 16;

    const topExtent = Math.ceil(drawH * (pivotV - 0.34 - badgeAnchorV) + badgeH);
    const bottomExtent = Math.ceil(drawH * 0.34 + 16);
    let minY = bounds.roadTop + topExtent + 6;
    let maxY = bounds.roadBottom - bottomExtent - 4;
    if (maxY < minY) {
      const midY = (bounds.roadTop + bounds.roadBottom) * 0.5;
      minY = midY;
      maxY = midY;
    }
    const usableHeight = Math.max(0, maxY - minY);

    // Layer 3: Ground scorch marks & meteor warning reticles
    drawGroundEffects(ctx, state, minY, usableHeight, maxY, animTime);

    // Layer 4: Collect visible horses, already ordered by laneRatio (Y-sorted naturally)
    const minVisibleX = -drawSize * 2.2;
    const maxVisibleX = viewWidth + drawSize * 1.5;
    top5Items.length = 0;
    ySortedDrawList.length = 0;

    for (let i = 0; i < horseCount; i++) {
      const horse = horses[i];
      const screenX = state.startOffsetX + horse.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const rawY = minY + horse.laneRatio * usableHeight;
      const screenY = rawY < minY ? minY : rawY > maxY ? maxY : rawY;
      ySortedDrawList.push({ horse, screenX, screenY });
    }

    // Y-sort strictly by screenY ascending so foreground horses overlap cleanly
    ySortedDrawList.sort((a, b) => a.screenY - b.screenY);

    for (let i = 0; i < ySortedDrawList.length; i++) {
      const entry = ySortedDrawList[i];
      const pos = drawHorse(ctx, entry.horse, entry.screenX, entry.screenY, animTime, drawSize, lowFx);
      if (entry.horse.rank >= 1 && entry.horse.rank <= 5) {
        const tag = ensureRankTag(entry.horse.rank, entry.horse, cachedDpr);
        top5Items.push({
          rank: entry.horse.rank,
          tag,
          cx: pos.bodyX,
          y: Math.round(pos.footY + 4)
        });
      }
    }

    // Draw TOP 1–5 rank tags (#ID - LEAD / 2ND..5TH) cleanly above entities with overlap push
    drawTop5RankTags(ctx, bounds);

    // Layer 2: Camera Drones hovering near top/bottom rails
    drawCameraDrones(ctx, bounds, animTime, leadScreenX, lowFx);

    // Layer 5: Meteor fireballs, photo-finish scanline, finish confetti
    drawOverlayVFX(ctx, state, bounds, minY, usableHeight, maxY, lowFx);
  }

  return {
    getPalette,
    setMapProfile,
    syncViewport,
    getViewWidth,
    buildHorseCaches,
    onAtlasReady,
    renderFrame
  };
})();
