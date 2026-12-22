/**
 * Horse Racing Derby Renderer — 100% Vector Mockup + OffscreenCanvas 60 FPS
 * - Zero external image assets: pre-renders daylight grandstand parallax, Derby turf
 *   512px seamless track tiles, white derby rails, 90-degree vertical milestones,
 *   and 8 jockey-silk horse mockup sprite sheets into OffscreenCanvases.
 * - 60 FPS loop uses pure ctx.drawImage() with rounded coordinates (0 fillText / 0 shadowBlur).
 */

const HorseRenderer = (function () {
  const TRACK_TILE_WIDTH = 512;
  const RAIL_HEIGHT = 14;
  const GRANDSTAND_PARALLAX = 0.25;
  const SPRITE_FRAME_W = 96;
  const SPRITE_FRAME_H = 84;
  const HOOF_BOTTOM_V = 76 / 84;
  const BODY_ANCHOR_U = 48 / 96;

  // 8 high-contrast Jockey Silk colors legible against bright Derby turf (#2E7D32 / #348C38)
  const JOCKEY_COLORS = [
    { name: "Crimson Silk",   hex: "#EF4444", trim: "#FEF08A" },
    { name: "Royal Blue",     hex: "#2563EB", trim: "#FFFFFF" },
    { name: "Tangerine",      hex: "#F97316", trim: "#FFFBEB" },
    { name: "Violet",         hex: "#9333EA", trim: "#FDE047" },
    { name: "Solar Gold",     hex: "#EAB308", trim: "#1E293B" },
    { name: "Magenta Pink",   hex: "#EC4899", trim: "#FFFFFF" },
    { name: "Sky Cyan",       hex: "#0EA5E9", trim: "#FFFFFF" },
    { name: "Emerald Mint",   hex: "#10B981", trim: "#FEF08A" }
  ];

  // 4 natural horse coat tones for visual variety
  const HORSE_COATS = [
    { body: "#8B4513", shade: "#6E340E", mane: "#2A1506" }, // Chestnut
    { body: "#5C3317", shade: "#42220D", mane: "#1A0D04" }, // Dark Bay
    { body: "#E2E8F0", shade: "#CBD5E1", mane: "#94A3B8" }, // Dapple Grey / White
    { body: "#334155", shade: "#1E293B", mane: "#0F172A" }  // Black Stallion
  ];

  // Offscreen Caches
  const horseAtlases = new Map(); // `${variantIdx}_${coatIdx}` -> HTMLCanvasElement (4x4 grid)
  const badgeCache = new Map();   // horse.id -> { canvas, width, height, halfW }
  const markerBadgeCache = {};
  let grandstandTileCache = null;
  let trackTileCache = null;
  let startLineCache = null;
  let finishLineCache = null;
  let milestoneLineCache = null;
  let shadowCache = null;
  let boostTrailCache = null;
  let dustCache = null;

  let cachedGrandstandKey = "";
  let cachedTrackKey = "";
  let cachedStartKey = "";
  let cachedFinishKey = "";
  let cachedMilestoneKey = "";
  let cachedMarkerDpr = 0;
  let cachedShadowKey = "";
  let cachedBoostKey = "";
  let cachedDustKey = "";
  let cachedBadgeRosterKey = "";
  let cachedDrawSize = 54;
  let cachedDpr = 1;
  let measureCtx = null;

  let viewWidth = 800;
  let viewHeight = 450;
  let hudTopInset = 92;

  let currentMapProfile = {
    size: "medium",
    label: "MEDIUM TRACK",
    laneCount: 6,
    horseRadiusDesktop: 13,
    horseRadiusMobile: 11,
    bottomMarginDesktop: 32,
    bottomMarginMobile: 20
  };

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
      return isCompact ? 50 : 60;
    }
    if (currentMapProfile.size === "large") {
      const denseScale = horseCount > 150 ? 40 : 45;
      return isCompact ? 38 : denseScale;
    }
    return isCompact ? 46 : 54;
  }

  /**
   * Draw a crisp 2D vector horse + jockey mockup inside a 96x84 cell (packed 4x3 atlas).
   * Row 0 (cols 0..3): gallop run (4 frames)
   * Row 1 (cols 0..2): boost surge (3 frames), col 3: DNF/rest frame
   * Row 2 (cols 0..3): stun (4 frames)
   */
  function drawHorseCell(ctx, ox, oy, row, col, silk, coat) {
    ctx.save();
    ctx.translate(ox, oy);

    const isDNF = row === 1 && col === 3;
    const isStun = row === 2;
    const isBoost = row === 1 && col < 3;

    // Gallop leg & body phase per frame
    const gallopPhases = [
      { front: -0.55, back: 0.62, bob: -1.5, lean: -0.06, tail: 0.25 },
      { front: 0.15,  back: 0.18, bob: 1.0,  lean: 0.02,  tail: 0.05 },
      { front: 0.62,  back: -0.52, bob: -2.0, lean: -0.09, tail: -0.2 },
      { front: -0.15, back: -0.22, bob: 0.5,  lean: 0.0,   tail: 0.1 }
    ];

    const phase = isDNF
      ? { front: 0.35, back: -0.35, bob: 8, lean: 0.12, tail: -0.4 }
      : isStun
        ? { front: -0.12, back: 0.12, bob: 1, lean: -0.05, tail: 0.0 }
        : gallopPhases[col % 4];

    const baseX = 48;
    const baseY = 50 + phase.bob;

    ctx.save();
    ctx.translate(baseX, baseY);
    if (isBoost) ctx.rotate(0.08);
    else ctx.rotate(phase.lean);

    // 1. Far legs (darker shade)
    ctx.strokeStyle = coat.shade;
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";

    // Far hind leg
    ctx.beginPath();
    ctx.moveTo(-14, 4);
    ctx.lineTo(-14 - Math.sin(phase.back * 0.7) * 11, 21 - Math.abs(phase.back) * 3);
    ctx.stroke();

    // Far front leg
    ctx.beginPath();
    ctx.moveTo(13, 4);
    ctx.lineTo(13 + Math.sin(phase.front * 0.7) * 12, 21 - Math.abs(phase.front) * 3);
    ctx.stroke();

    // 2. Flowing tail
    ctx.strokeStyle = coat.mane;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-19, -2);
    ctx.quadraticCurveTo(-29, -4 + phase.tail * 10, -33, 5 + phase.tail * 8);
    ctx.stroke();

    // 3. Horse torso
    ctx.fillStyle = coat.body;
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle belly highlight
    ctx.fillStyle = coat.shade;
    ctx.beginPath();
    ctx.ellipse(0, 5, 16, 4, 0, 0, Math.PI);
    ctx.fill();

    // 4. Near legs (main coat color + dark hooves)
    ctx.strokeStyle = coat.body;
    ctx.lineWidth = 4.6;

    const bhx = -13 + Math.sin(phase.back) * 12;
    const bhy = 23 - Math.max(0, Math.cos(phase.back) * 4);
    ctx.beginPath();
    ctx.moveTo(-12, 5);
    ctx.lineTo(bhx, bhy);
    ctx.stroke();
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(bhx - 2, bhy - 1.5, 4.5, 3);

    const fhx = 14 + Math.sin(phase.front) * 13;
    const fhy = 23 - Math.max(0, Math.cos(phase.front) * 4);
    ctx.beginPath();
    ctx.moveTo(12, 5);
    ctx.lineTo(fhx, fhy);
    ctx.stroke();
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(fhx - 2, fhy - 1.5, 4.5, 3);

    // 5. Neck & head
    ctx.fillStyle = coat.body;
    ctx.beginPath();
    ctx.moveTo(12, -4);
    ctx.lineTo(24, -18);
    ctx.lineTo(31, -15);
    ctx.lineTo(21, 3);
    ctx.closePath();
    ctx.fill();

    // Mane
    ctx.strokeStyle = coat.mane;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(13, -6);
    ctx.lineTo(23, -18);
    ctx.stroke();

    // Horse head & muzzle
    ctx.fillStyle = coat.body;
    ctx.beginPath();
    ctx.ellipse(30, -14, 8.5, 4.8, 0.32, 0, Math.PI * 2);
    ctx.fill();

    // Ear
    ctx.beginPath();
    ctx.moveTo(24, -18);
    ctx.lineTo(26, -24);
    ctx.lineTo(29, -18);
    ctx.closePath();
    ctx.fill();

    // Eye & bridle
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(28.5, -15.2, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(29, -15.2, 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(33, -12);
    ctx.lineTo(15, -8);
    ctx.stroke();

    // 6. Saddle cloth (bright silk + trim)
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.roundRect(-8, -10.5, 16, 10, 3);
    ctx.fill();
    ctx.fillStyle = silk.hex;
    ctx.beginPath();
    ctx.roundRect(-6.5, -9.2, 13, 7.5, 2);
    ctx.fill();

    // 7. Jockey (silks, helmet, goggles)
    // Jockey legs/boots
    ctx.fillStyle = "#F8FAFC";
    ctx.beginPath();
    ctx.roundRect(-2, -13, 5, 7, 2);
    ctx.fill();
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(-1, -7, 4.5, 4);

    // Jockey jersey torso (leaning forward)
    ctx.fillStyle = silk.hex;
    ctx.beginPath();
    ctx.ellipse(2, -16, 7.5, 5.2, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Silk trim stripe
    ctx.strokeStyle = silk.trim;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-2, -15);
    ctx.lineTo(6, -17.5);
    ctx.stroke();

    // Jockey helmet
    ctx.fillStyle = silk.hex;
    ctx.beginPath();
    ctx.arc(9.5, -22, 4.8, 0, Math.PI * 2);
    ctx.fill();
    // Helmet visor
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(11.5, -22.5, 4, 2);
    // Helmet stripe
    ctx.fillStyle = silk.trim;
    ctx.beginPath();
    ctx.arc(9.5, -23.5, 2.2, Math.PI, 0);
    ctx.fill();

    ctx.restore();

    // Stun spinning stars above head
    if (isStun) {
      for (let s = 0; s < 3; s++) {
        const a = (col / 4) * Math.PI * 2 + (s * Math.PI * 2) / 3;
        const sx = 66 + Math.cos(a) * 12;
        const sy = 15 + Math.sin(a) * 4;
        ctx.fillStyle = "#FACC15";
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#B45309";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // DNF high-contrast rest indicator legible over dark green turf
    if (isDNF) {
      ctx.font = "900 10.5px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#0F172A";
      ctx.lineWidth = 2.6;
      ctx.strokeText("Zzz", 66, 22);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText("Zzz", 66, 22);
    }

    ctx.restore();
  }

  function ensureHorseAtlas(variantIdx) {
    const vIdx = ((variantIdx % JOCKEY_COLORS.length) + JOCKEY_COLORS.length) % JOCKEY_COLORS.length;
    const cIdx = vIdx % HORSE_COATS.length;
    const key = vIdx;
    if (horseAtlases.has(key)) return horseAtlases.get(key);

    const cols = 4;
    const rows = 3; // Packed 4x3 atlas (384x252, ~81% less VRAM vs 32x 4x4 atlases)
    const { canvas, ctx } = makeOffscreen(SPRITE_FRAME_W * cols, SPRITE_FRAME_H * rows, 1);
    const silk = JOCKEY_COLORS[vIdx];
    const coat = HORSE_COATS[cIdx];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        drawHorseCell(ctx, c * SPRITE_FRAME_W, r * SPRITE_FRAME_H, r, c, silk, coat);
      }
    }

    horseAtlases.set(key, canvas);
    return canvas;
  }

  function ensureAllHorseAtlases() {
    if (horseAtlases.size >= JOCKEY_COLORS.length) return;
    for (let v = 0; v < JOCKEY_COLORS.length; v++) {
      ensureHorseAtlas(v);
    }
  }

  function ensureShadowCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (shadowCache && cachedShadowKey === key) return shadowCache;

    const w = Math.max(24, Math.round(drawSize * 0.78));
    const h = Math.max(8, Math.round(drawSize * 0.20));
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    const grad = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    grad.addColorStop(0, "rgba(15, 23, 42, 0.34)");
    grad.addColorStop(0.65, "rgba(15, 23, 42, 0.16)");
    grad.addColorStop(1, "rgba(15, 23, 42, 0)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();

    cachedShadowKey = key;
    shadowCache = { canvas, width: w, height: h, halfW: w / 2, halfH: h / 2 };
    return shadowCache;
  }

  function ensureBoostTrailCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (boostTrailCache && cachedBoostKey === key) return boostTrailCache;

    const w = Math.max(36, Math.round(drawSize * 1.1));
    const h = Math.max(14, Math.round(drawSize * 0.38));
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    const grad = ctx.createLinearGradient(0, h / 2, w, h / 2);
    grad.addColorStop(0, "rgba(250, 204, 21, 0)");
    grad.addColorStop(0.55, "rgba(250, 204, 21, 0.32)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0.65)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(0, h * 0.18, w, h * 0.64, h * 0.32);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.15, h * 0.35);
    ctx.lineTo(w * 0.88, h * 0.35);
    ctx.moveTo(w * 0.30, h * 0.68);
    ctx.lineTo(w * 0.94, h * 0.68);
    ctx.stroke();

    cachedBoostKey = key;
    boostTrailCache = { canvas, width: w, height: h, halfH: h / 2 };
    return boostTrailCache;
  }

  function ensureDustCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (dustCache && cachedDustKey === key) return dustCache;

    const frames = 4;
    const fw = Math.max(18, Math.round(drawSize * 0.42));
    const fh = Math.max(10, Math.round(drawSize * 0.22));
    const { canvas, ctx } = makeOffscreen(fw * frames, fh, dpr);

    for (let f = 0; f < frames; f++) {
      const ox = f * fw;
      const shift = (f / frames) * (fw * 0.45);
      ctx.fillStyle = `rgba(217, 179, 130, ${(0.45 - f * 0.08).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ox + fw * 0.72 - shift, fh * 0.70, fw * 0.16, fh * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(241, 245, 249, ${(0.35 - f * 0.05).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ox + fw * 0.40 - shift * 0.6, fh * 0.56 - f * 0.7, fw * 0.11, fh * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    cachedDustKey = key;
    dustCache = { canvas, frameW: fw, frameH: fh, frames };
    return dustCache;
  }

  // Layer 1 Mockup: Bright Daylight Sky + Classic Derby Grandstand Parallax Tile (512px)
  function ensureGrandstandTileCache(stadiumHeight, dpr) {
    const h = Math.max(70, Math.round(stadiumHeight));
    const key = `${h}_${dpr}`;
    if (grandstandTileCache && cachedGrandstandKey === key) return grandstandTileCache;

    const tileW = TRACK_TILE_WIDTH;
    const { canvas, ctx } = makeOffscreen(tileW, h, dpr);

    // 1. Bright daytime sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, "#BAE6FD");
    skyGrad.addColorStop(0.65, "#E0F2FE");
    skyGrad.addColorStop(1, "#F0FDF4");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, tileW, h);

    // 2. Soft stylized clouds (seamless wrap)
    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    const clouds = [
      [85, h * 0.22, 26, 10],
      [250, h * 0.16, 32, 11],
      [420, h * 0.24, 24, 9]
    ];
    for (let i = 0; i < clouds.length; i++) {
      const [cx, cy, rx, ry] = clouds[i];
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - rx * 0.45, cy + 2, rx * 0.6, ry * 0.75, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + rx * 0.45, cy + 2, rx * 0.65, ry * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Distant green hills
    ctx.fillStyle = "#86EFAC";
    ctx.fillRect(0, h - 42, tileW, 42);

    // 4. Grandstand structure (2 bays per 512px tile)
    const standTop = Math.max(24, h - 54);
    for (let bay = 0; bay < 2; bay++) {
      const bx = bay * 256 + 12;
      const bw = 232;

      // Canopy roof
      ctx.fillStyle = "#F8FAFC";
      ctx.beginPath();
      ctx.moveTo(bx - 6, standTop);
      ctx.lineTo(bx + bw + 6, standTop);
      ctx.lineTo(bx + bw, standTop - 11);
      ctx.lineTo(bx, standTop - 11);
      ctx.closePath();
      ctx.fill();

      // Green & gold derby trim on roof
      ctx.fillStyle = "#15803D";
      ctx.fillRect(bx - 4, standTop - 3, bw + 8, 3);
      ctx.fillStyle = "#D97706";
      ctx.fillRect(bx - 4, standTop, bw + 8, 2);

      // Stand seating tier backdrop
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(bx + 4, standTop + 2, bw - 8, 32);

      // Support pillars
      ctx.fillStyle = "#94A3B8";
      ctx.fillRect(bx + 6, standTop + 2, 5, 32);
      ctx.fillRect(bx + bw - 11, standTop + 2, 5, 32);

      // Colorful spectator dots
      const crowdColors = ["#EF4444", "#2563EB", "#F59E0B", "#10B981", "#EC4899", "#0F172A"];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 18; col++) {
          ctx.fillStyle = crowdColors[(row * 7 + col * 3 + bay) % crowdColors.length];
          ctx.beginPath();
          ctx.arc(bx + 18 + col * 11.5, standTop + 9 + row * 8, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Decorative bunting flags
      const flagColors = ["#16A34A", "#FACC15", "#EF4444", "#2563EB"];
      for (let f = 0; f < 10; f++) {
        const fx = bx + 14 + f * 21;
        ctx.fillStyle = flagColors[f % flagColors.length];
        ctx.beginPath();
        ctx.moveTo(fx, standTop + 2);
        ctx.lineTo(fx + 10, standTop + 2);
        ctx.lineTo(fx + 5, standTop + 7);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 5. Lower hedge wall separating stands from track rail
    ctx.fillStyle = "#166534";
    ctx.fillRect(0, h - 10, tileW, 10);
    ctx.fillStyle = "#22C55E";
    ctx.fillRect(0, h - 10, tileW, 2);

    cachedGrandstandKey = key;
    grandstandTileCache = { canvas, width: tileW, height: h };
    return grandstandTileCache;
  }

  // Draw crisp White Derby Track Rail (seamless 512px)
  function drawDerbyRail(ctx, tileW, y, railH, isTop) {
    // Rail backdrop shadow
    ctx.fillStyle = isTop ? "#14532D" : "#166534";
    ctx.fillRect(0, y, tileW, railH);

    // Horizontal white rail bars
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, y + 3, tileW, 4);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(0, y + 6, tileW, 1.5);

    // Vertical white fence posts every 32px (512 / 32 = 16 -> seamless)
    for (let px = 0; px < tileW; px += 32) {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(px + 12, y + 1, 5, railH - 2);
      ctx.fillStyle = "#15803D";
      ctx.fillRect(px + 12, y + 1, 5, 2);
    }

    // Crisp outer edge
    ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
    ctx.fillRect(0, isTop ? y + railH - 1 : y, tileW, 1);
  }

  // Layer 2: Pre-render 512px seamless bright Derby turf tile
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

    // 1. Alternating mowed grass stripes (64px period divides 512px cleanly)
    const stripeW = 32;
    for (let sx = 0; sx < tileW; sx += stripeW) {
      ctx.fillStyle = ((sx / stripeW) & 1) === 0 ? "#2E7D32" : "#358B39";
      ctx.fillRect(sx, roadTop, stripeW, roadH);
    }

    // Subtle turf texture flecks
    let seed = 4099 + h * 13;
    const fleckCount = Math.min(360, Math.round((tileW * roadH) / 520));
    for (let i = 0; i < fleckCount; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const gx = seed % tileW;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const gy = roadTop + (seed % roadH);
      ctx.fillStyle = (i & 1) === 0 ? "rgba(255, 255, 255, 0.08)" : "rgba(20, 83, 45, 0.22)";
      ctx.fillRect(gx, gy, 2, 1);
    }

    // 2. White chalk lane dividers (dashed [16, 16] divides 512px seamlessly)
    if (laneCount > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.26)";
      ctx.lineWidth = 1.25;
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

    // 3. Sparse directional chalk chevrons (>>>)
    const laneH = roadH / Math.max(1, laneCount);
    const chevronHalfH = Math.max(4, Math.min(8, laneH * 0.22));
    const laneStep = laneCount >= 8 ? 3 : laneCount >= 5 ? 2 : 1;
    let slot = 0;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let lane = 0; lane < laneCount; lane += laneStep) {
      const cy = Math.round(roadTop + (lane + 0.5) * laneH);
      const cx = slot % 2 === 0 ? 140 : 396;
      for (let k = -1; k <= 1; k++) {
        const kx = cx + k * 10;
        ctx.beginPath();
        ctx.moveTo(kx - 4, cy - chevronHalfH);
        ctx.lineTo(kx + 4, cy);
        ctx.lineTo(kx - 4, cy + chevronHalfH);
        ctx.stroke();
      }
      slot++;
    }

    // 4. White Derby Rails top & bottom
    drawDerbyRail(ctx, tileW, 0, railH, true);
    drawDerbyRail(ctx, tileW, h - railH, railH, false);

    cachedTrackKey = key;
    trackTileCache = { canvas, width: tileW, height: h };
    return trackTileCache;
  }

  function ensureStartLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (startLineCache && cachedStartKey === key) return startLineCache;

    const w = 16;
    const anchorX = 8;
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    ctx.fillRect(anchorX - 4, 0, 8, h);

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(anchorX - 1.5, 0, 3, h);

    ctx.fillStyle = "#FACC15";
    ctx.fillRect(anchorX - 1.5, 0, 3, 6);
    ctx.fillRect(anchorX - 1.5, h - 6, 3, 6);

    cachedStartKey = key;
    startLineCache = { canvas, width: w, height: h, anchorX };
    return startLineCache;
  }

  function ensureFinishLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (finishLineCache && cachedFinishKey === key) return finishLineCache;

    const sq = 8;
    const cols = 3; // 24px wide strict 90-degree vertical finish line
    const w = sq * cols;
    const { canvas, ctx } = makeOffscreen(w, h, dpr);
    const rows = Math.ceil(h / sq);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const y = r * sq;
        const cellH = Math.min(sq, h - y);
        ctx.fillStyle = (r + c) % 2 === 0 ? "#FFFFFF" : "#1E293B";
        ctx.fillRect(c * sq, y, sq, cellH);
      }
    }

    ctx.fillStyle = "#D97706";
    ctx.fillRect(0, 0, 2, h);

    cachedFinishKey = key;
    finishLineCache = { canvas, width: w, height: h };
    return finishLineCache;
  }

  // Pre-cache vertical dashed milestone lines (0 setLineDash / beginPath / stroke per frame)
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
      danger: buildDashed("rgba(254, 240, 138, 0.60)"),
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
    markerBadgeCache.START = makeMarkerBadge("START", "#15803D", "#15803D", "rgba(255, 255, 255, 0.95)", dpr);
    markerBadgeCache["20%"] = makeMarkerBadge("20%", "#334155", "rgba(15, 23, 42, 0.28)", "rgba(255, 255, 255, 0.90)", dpr);
    markerBadgeCache["40%"] = makeMarkerBadge("40%", "#334155", "rgba(15, 23, 42, 0.28)", "rgba(255, 255, 255, 0.90)", dpr);
    markerBadgeCache["60%"] = makeMarkerBadge("60% ⚡", "#B45309", "#D97706", "rgba(255, 251, 235, 0.95)", dpr);
    markerBadgeCache["80%"] = makeMarkerBadge("80% ⚡", "#BE123C", "#E11D48", "rgba(255, 241, 242, 0.95)", dpr);
    markerBadgeCache.FINISH = makeMarkerBadge("🏁 FINISH", "#B45309", "#D97706", "rgba(254, 243, 199, 0.98)", dpr);
  }

  // Light, crisp ID Badge above horse head (compact mode when >40 horses reduces badge wall)
  function renderHorseBadge(horse, drawSize, dpr, isDense) {
    const fontSize = isDense ? 8.5 : (drawSize >= 48 ? 10 : 9);
    const font = `800 ${fontSize}px 'Segoe UI', system-ui, sans-serif`;

    const mCtx = getMeasureCtx();
    mCtx.font = font;
    const textW = Math.ceil(mCtx.measureText(horse.shortLabel).width);

    const padX = isDense ? 4 : 5;
    const dotSize = isDense ? 4 : 5;
    const gap = isDense ? 2.5 : 3;
    const pillW = Math.max(isDense ? 20 : 24, textW + padX * 2 + dotSize + gap);
    const pillH = isDense ? 13 : (fontSize + 5);
    const cw = pillW + 4;
    const ch = pillH + 4;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);

    ctx.fillStyle = isDense ? "rgba(255, 255, 255, 0.88)" : "rgba(255, 255, 255, 0.94)";
    ctx.beginPath();
    ctx.roundRect(2, 2, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.strokeStyle = horse.color;
    ctx.lineWidth = isDense ? 1.2 : 1.4;
    ctx.beginPath();
    ctx.roundRect(2, 2, pillW, pillH, pillH / 2);
    ctx.stroke();

    const dotCx = 2 + padX + dotSize / 2;
    const cy = 2 + pillH / 2;
    ctx.fillStyle = horse.color;
    ctx.beginPath();
    ctx.arc(dotCx, cy, dotSize / 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = font;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#0F172A";
    ctx.fillText(horse.shortLabel, dotCx + dotSize / 2 + gap, cy + 0.5);

    return { canvas, width: cw, height: ch, halfW: cw / 2 };
  }

  function buildHorseCaches(horses) {
    if (!horses || horses.length === 0) return;
    const drawSize = computeHorseDrawSize(horses.length);
    const isDense = horses.length > 40;
    cachedDrawSize = drawSize;

    // Pre-build all 8 curated 4x3 horse atlases before frame 1 (zero lazy spike)
    ensureAllHorseAtlases();
    ensureShadowCache(drawSize, cachedDpr);
    ensureBoostTrailCache(drawSize, cachedDpr);
    ensureDustCache(drawSize, cachedDpr);

    const rosterKey = `${horses.length}_${horses[0].id}_${horses[0].shortLabel}_${horses[horses.length - 1].id}_${horses[horses.length - 1].shortLabel}_${drawSize}_${cachedDpr}_${isDense ? 1 : 0}`;
    if (cachedBadgeRosterKey !== rosterKey || badgeCache.size !== horses.length) {
      badgeCache.clear();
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
      hudTopInset = Math.max(66, Math.ceil(bottomOfHud + 24));
    } else {
      hudTopInset = 88;
    }

    ensureMarkerBadges(dpr);
    return { width: viewWidth, height: viewHeight, dprChanged };
  }

  function getTrackBounds(horseCount) {
    const isCompact = viewHeight < 460 || viewWidth < 600;

    let stadiumHeight;
    if (viewHeight >= 560) {
      stadiumHeight = Math.max(116, Math.min(Math.floor(viewHeight * 0.24), hudTopInset));
    } else if (viewHeight >= 450) {
      const base = Math.round(100 + ((viewHeight - 450) / 110) * 16);
      stadiumHeight = Math.max(base, Math.min(Math.floor(viewHeight * 0.28), hudTopInset));
    } else {
      const base = Math.max(78, Math.min(96, Math.round(viewHeight * 0.24)));
      stadiumHeight = Math.max(base, Math.min(Math.floor(viewHeight * 0.30), hudTopInset));
    }

    const trackTop = stadiumHeight;
    const availBelow = Math.max(120, viewHeight - trackTop);

    const profileMargin = isCompact
      ? (currentMapProfile.bottomMarginMobile || 20)
      : (currentMapProfile.bottomMarginDesktop || 32);

    let bottomMargin = profileMargin;
    if (!isCompact) {
      if (currentMapProfile.size === "small") {
        const smallScale = Math.min(1, Math.max(0, ((horseCount || 10) - 2) / 28));
        const extraRatio = 0.12 - smallScale * 0.05;
        bottomMargin = Math.max(20, Math.min(profileMargin, Math.round(availBelow * extraRatio)));
      } else if (currentMapProfile.size === "medium") {
        bottomMargin = Math.max(20, Math.min(profileMargin, Math.round(availBelow * 0.06)));
      } else {
        bottomMargin = profileMargin;
      }
    }

    const minTrackHeight = Math.min(availBelow - 8, 148);
    const trackHeight = Math.max(minTrackHeight, Math.round(availBelow - bottomMargin));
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

  function drawTrack(ctx, cameraX, trackLength, startOffsetX, horseCount) {
    const bounds = getTrackBounds(horseCount);
    const laneCount = resolveLaneCount(horseCount);
    ensureMarkerBadges(cachedDpr);

    // Layer 1: Bright Daylight Grandstand Parallax (0.25x)
    const standTile = ensureGrandstandTileCache(bounds.stadiumHeight, cachedDpr);
    const sTileW = standTile.width;
    const standOffsetX = -(((cameraX * GRANDSTAND_PARALLAX) % sTileW + sTileW) % sTileW);
    for (let x = Math.floor(standOffsetX); x < viewWidth; x += sTileW) {
      ctx.drawImage(standTile.canvas, x, 0, sTileW, bounds.stadiumHeight);
    }

    // Layer 2: Seamless 512px Derby Turf Track (1.0x)
    const trackTile = ensureTrackTileCache(bounds.height, laneCount, currentMapProfile.size, cachedDpr);
    const tTileW = trackTile.width;
    const trackOffsetX = -(((cameraX % tTileW) + tTileW) % tTileW);
    for (let x = Math.floor(trackOffsetX); x < viewWidth; x += tTileW) {
      ctx.drawImage(trackTile.canvas, x, bounds.top, tTileW, bounds.height);
    }

    // Clean light turf apron below track if bottomMargin > 0
    if (bounds.bottom < viewHeight) {
      ctx.fillStyle = "#DCFCE7";
      ctx.fillRect(0, bounds.bottom, viewWidth, viewHeight - bounds.bottom);
    }

    // Layer 3: Strict 90-degree Vertical World Markers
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
      const screenX = Math.round(startOffsetX + trackLength * m.ratio - cameraX);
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

    // Start Line
    const startScreenX = Math.round(startOffsetX - cameraX);
    if (startScreenX > -45 && startScreenX < viewWidth + 45) {
      const startSprite = ensureStartLineCache(bounds.roadHeight, cachedDpr);
      ctx.drawImage(
        startSprite.canvas,
        startScreenX - startSprite.anchorX,
        bounds.roadTop,
        startSprite.width,
        startSprite.height
      );

      const startBadge = markerBadgeCache.START;
      if (startBadge) {
        ctx.drawImage(
          startBadge.canvas,
          Math.round(startScreenX - startBadge.halfW),
          labelY,
          startBadge.width,
          startBadge.height
        );
      }
    }

    // Finish Line
    const finishScreenX = Math.round(startOffsetX + trackLength - cameraX);
    if (finishScreenX > -55 && finishScreenX < viewWidth + 55) {
      const finishSprite = ensureFinishLineCache(bounds.roadHeight, cachedDpr);
      ctx.drawImage(
        finishSprite.canvas,
        finishScreenX,
        bounds.roadTop,
        finishSprite.width,
        finishSprite.height
      );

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

    return bounds;
  }

  function resolveAnim(horse, elapsedTime) {
    const isDNF = horse.status === "dnf";
    const isStun = horse.stunTimer > 0 && !isDNF;
    const isBoost = horse.boostTimer > 0 && !isDNF && !isStun;
    const isMoving = horse.vx > 8 && !isDNF && !isStun;

    let row = 0;
    let col = 0;
    if (isDNF) {
      row = 1;
      col = 3;
    } else if (isStun) {
      row = 2;
      const t = Math.max(0, elapsedTime - (horse.stunStartTime != null ? horse.stunStartTime : elapsedTime));
      col = Math.floor(t * 7) % 4;
    } else if (isBoost) {
      row = 1;
      const t = Math.max(0, elapsedTime - (horse.boostStartTime != null ? horse.boostStartTime : elapsedTime));
      col = Math.floor(t * 11) % 3;
    } else if (isMoving) {
      row = 0;
      // Tie gallop stride directly to distance traveled
      col = Math.floor(horse.x / 20 + horse.animOffset) % 4;
    }

    return { row, col, isDNF, isBoost, isStun, isMoving };
  }

  function drawHorse(ctx, horse, screenX, screenY, elapsedTime, drawSize) {
    const { row, col, isDNF, isBoost, isStun, isMoving } = resolveAnim(horse, elapsedTime);
    const drawW = drawSize;
    const drawH = Math.round(drawSize * (SPRITE_FRAME_H / SPRITE_FRAME_W));

    const wobble = isStun ? Math.sin(elapsedTime * 30 + horse.animOffset) * 1.8 : 0;
    const bodyX = screenX + wobble;
    const footY = screenY + drawH * 0.34;
    const drawX = bodyX - drawW * BODY_ANCHOR_U;
    const drawY = footY - drawH * HOOF_BOTTOM_V;

    // 1. Soft turf shadow
    if (shadowCache) {
      ctx.drawImage(
        shadowCache.canvas,
        Math.round(bodyX - shadowCache.halfW),
        Math.round(footY - shadowCache.halfH),
        shadowCache.width,
        shadowCache.height
      );
    }

    // 2. Turf/dust kick behind hooves
    if (isMoving && horse.vx > 24 && dustCache) {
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

    // 3. Golden surge trail when boosting
    if (isBoost && boostTrailCache) {
      ctx.drawImage(
        boostTrailCache.canvas,
        Math.round(drawX + drawW * 0.16 - boostTrailCache.width),
        Math.round(footY - drawH * 0.44 - boostTrailCache.halfH),
        boostTrailCache.width,
        boostTrailCache.height
      );
    }

    // 4. Horse + Jockey mockup sprite (pre-built 4x3 atlas)
    const atlas = ensureHorseAtlas(horse.variantIndex);
    if (isDNF) ctx.globalAlpha = 0.72;
    ctx.drawImage(
      atlas,
      col * SPRITE_FRAME_W,
      row * SPRITE_FRAME_H,
      SPRITE_FRAME_W,
      SPRITE_FRAME_H,
      Math.round(drawX),
      Math.round(drawY),
      drawW,
      drawH
    );
    if (isDNF) ctx.globalAlpha = 1;

    // 5. Crisp ID Badge above horse head
    const badge = badgeCache.get(horse.id);
    if (badge) {
      const badgeX = Math.round(bodyX - badge.halfW);
      const badgeY = Math.round(drawY + drawH * 0.08 - badge.height);
      if (isDNF) ctx.globalAlpha = 0.72;
      ctx.drawImage(badge.canvas, badgeX, badgeY, badge.width, badge.height);
      if (isDNF) ctx.globalAlpha = 1;
    }
  }

  function renderFrame(ctx, state) {
    const horses = state.bots;
    const horseCount = horses ? horses.length : 0;
    const bounds = drawTrack(ctx, state.cameraX, state.trackLength, state.startOffsetX, horseCount);
    if (!horses || horseCount === 0) return;

    const drawSize = cachedDrawSize || computeHorseDrawSize(horseCount);
    const drawH = Math.round(drawSize * (SPRITE_FRAME_H / SPRITE_FRAME_W));
    const isDense = horseCount > 40;
    const badgeH = isDense ? 17 : (drawSize >= 48 ? 19 : 18);

    // Lock entire horse + top ID badge + hoof shadow inside [roadTop + padding, roadBottom - padding]
    const topExtent = Math.ceil(drawH * (HOOF_BOTTOM_V - 0.34 - 0.08) + badgeH);
    const bottomExtent = Math.ceil(drawH * 0.34 + Math.max(4, drawSize * 0.1));
    let minY = bounds.roadTop + topExtent + 6;
    let maxY = bounds.roadBottom - bottomExtent - 5;

    if (maxY < minY) {
      const midY = (bounds.roadTop + bounds.roadBottom) * 0.5;
      minY = midY;
      maxY = midY;
    }

    const usableHeight = Math.max(0, maxY - minY);
    const minVisibleX = -drawSize * 2.2;
    const maxVisibleX = viewWidth + drawSize * 1.5;

    // Pass 1: DNF horses
    for (let i = 0; i < horseCount; i++) {
      const horse = horses[i];
      if (horse.status !== "dnf") continue;
      const screenX = state.startOffsetX + horse.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const rawY = minY + horse.laneRatio * usableHeight;
      const screenY = rawY < minY ? minY : rawY > maxY ? maxY : rawY;
      drawHorse(ctx, horse, screenX, screenY, state.elapsedTime, drawSize);
    }

    // Pass 2: Active / finished horses
    for (let i = 0; i < horseCount; i++) {
      const horse = horses[i];
      if (horse.status === "dnf") continue;
      const screenX = state.startOffsetX + horse.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const rawY = minY + horse.laneRatio * usableHeight;
      const screenY = rawY < minY ? minY : rawY > maxY ? maxY : rawY;
      drawHorse(ctx, horse, screenX, screenY, state.elapsedTime, drawSize);
    }
  }

  return {
    getPalette,
    setMapProfile,
    syncViewport,
    getViewWidth,
    buildHorseCaches,
    renderFrame
  };
})();
