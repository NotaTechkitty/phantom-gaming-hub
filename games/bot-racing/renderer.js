/**
 * Bot Racing Renderer — Master Sprite Sheet + Offscreen Canvas Optimization
 * - Nạp cấu hình `assets/sprites/bot-sprite.json` & atlas `assets/sprites/bot-master-spritesheet.webp`.
 * - Tiền tạo 8 biến thể màu giáp bot (giữ nguyên visor xanh, sọc trắng, bánh xe & sao choáng)
 *   bằng Offscreen Canvas 1 lần duy nhất khi init (`method: "offscreen-canvas-init"`).
 * - Pre-cache ID Badge (top), bóng đổ gầm, vệt tốc độ Boost và vạch đích caro vào Offscreen Canvas
 *   để vòng lặp 60 FPS chỉ gọi `drawImage()` với tọa độ làm tròn pixel siêu mượt (0 fillText / 0 shadowBlur).
 */

const BotRenderer = (function () {
  const ASSET_ROOT = "../../";

  // Cấu hình mặc định khớp hoàn toàn với assets/sprites/bot-sprite.json (dùng ngay cả khi mở file://)
  const DEFAULT_BOT_SPRITE_CONFIG = {
    rawFile: "assets/sprites/bot-raw.png",
    file: "assets/sprites/bot-master-spritesheet.webp",
    preprocess: {
      enabled: true,
      removeBackground: "edge-flood-fill",
      whiteThreshold: 240,
      preserveInnerWhite: true,
      cropByBoundingBox: true,
      gridCols: 4,
      gridRows: 4,
      frameWidth: 128,
      frameHeight: 128,
      align: "bottom-center",
      padding: 6,
      webpQuality: 85
    },
    animations: {
      run: { row: 0, frames: [0, 1, 2, 3], fps: 8, loop: true },
      boost: { row: 1, frames: [0, 1, 2], fps: 10, loop: true },
      stun: { row: 2, frames: [0, 1, 2, 3], fps: 6, loop: true },
      broken: { row: 3, frames: [0, 1, 2, 3], fps: 5, loop: false, holdLastFrame: true }
    },
    render: {
      renderSize: 52,
      facing: "right",
      idBadgePosition: "top",
      cacheColorVariants: {
        enabled: true,
        method: "offscreen-canvas-init",
        paletteCount: 8
      }
    }
  };

  // 8 biến thể màu giáp Neon Arcade (variant 0 giữ nguyên cam gốc từ master spritesheet)
  const COLOR_VARIANTS = [
    { name: "Phantom Orange", hex: "#FF7A1A", targetHue: null, satScale: 1.0 },
    { name: "Cyber Cyan",     hex: "#00E5FF", targetHue: 192,  satScale: 1.05 },
    { name: "Plasma Purple",  hex: "#A855F7", targetHue: 274,  satScale: 1.02 },
    { name: "Crimson Red",    hex: "#F43F5E", targetHue: 350,  satScale: 1.08 },
    { name: "Emerald Green",  hex: "#22C55E", targetHue: 142,  satScale: 1.02 },
    { name: "Solar Gold",     hex: "#FACC15", targetHue: 48,   satScale: 1.06 },
    { name: "Neon Pink",      hex: "#EC4899", targetHue: 326,  satScale: 1.05 },
    { name: "Cobalt Blue",    hex: "#3B82F6", targetHue: 218,  satScale: 1.06 }
  ];

  // Trạng thái Sprite Sheet & Config động
  const SPRITE_STATE = {
    config: DEFAULT_BOT_SPRITE_CONFIG,
    masterImage: null,
    ready: false,
    variantAtlases: [], // HTMLCanvasElement[paletteCount] (512x512 mỗi biến thể)
    onReadyCallbacks: []
  };

  // Offscreen Caches
  const botFallbackCache = new Map(); // Dự phòng trong vài ms chờ ảnh WebP tải xong
  const botBadgeCache = new Map();    // bot.id -> { canvas, width, height, halfW }
  const iconCache = {};               // "⚡" | "💫" | "🪨" -> HTMLCanvasElement
  let finishLineCache = null;
  let shadowCache = null;
  let boostTrailCache = null;
  let wheelSpinCache = null;          // { variants: HTMLCanvasElement[], stepW, stepH, steps }
  let wheelDustCache = null;          // { canvas, frameW, frameH, frames }

  let cachedFinishHeight = 0;
  let cachedShadowKey = "";
  let cachedBoostKey = "";
  let cachedWheelKey = "";
  let cachedDustKey = "";
  let cachedRadius = 0;
  let cachedDrawSize = 52;
  let cachedDpr = 1;

  // Tọa độ chuẩn của thân bot & tâm bánh xe trong ô 128x128 sau khi căn thẳng hàng lốp xe
  const BODY_ANCHOR_U = 75.5 / 128; // Tâm đầu/thân bot (để căn ID Badge & bóng gầm thẳng trục)
  const TIRE_BOTTOM_V = 122 / 128;  // Mặt tiếp xúc lốp xe với mặt đường
  const WHEEL_HUB_U = 56 / 128;     // Tâm mâm bánh xe chính (trái-trước)
  const WHEEL_HUB_V = 111 / 128;
  const WHEEL_STEPS = 12;           // 12 góc quay (mỗi bước 30°) pre-cache vào Offscreen Canvas

  // Viewport Metrics (chỉ cập nhật khi resize)
  let viewWidth = 800;
  let viewHeight = 450;
  let hudTopInset = 92;

  // Map Tier Presets (Small / Medium / Large)
  let currentMapProfile = {
    size: "medium",
    label: "MAP VỪA",
    laneCount: 6,
    botRadiusDesktop: 13,
    botRadiusMobile: 11,
    bottomMarginDesktop: 34,
    bottomMarginMobile: 22,
    trackColor: "#131C32"
  };

  function resolveAssetUrl(path) {
    if (!path) return "";
    if (/^(https?:|data:|blob:|\/|\.\.\/)/i.test(path)) return path;
    return ASSET_ROOT + path.replace(/^\.?\//, "");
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

  // RGB (0..255) -> HSL (h: 0..360, s: 0..1, l: 0..1)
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
    if (max === r) {
      h = (g - b) / d + (g < b ? 6 : 0);
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    return [h * 60, s, l];
  }

  // HSL (h: 0..360, s: 0..1, l: 0..1) -> RGB (0..255)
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
   * Tạo sẵn N bản atlas Offscreen Canvas bằng cách đổi màu chọn lọc lớp giáp cam của bot,
   * giữ nguyên hoàn toàn visor xanh cyan, sọc trắng, bánh xe tối, khói và sao choáng vàng.
   */
  function buildSpriteColorVariants(img) {
    const cfg = SPRITE_STATE.config;
    const pre = cfg.preprocess || DEFAULT_BOT_SPRITE_CONFIG.preprocess;
    const cacheCfg = (cfg.render && cfg.render.cacheColorVariants) || {};
    const enabled = cacheCfg.enabled !== false;
    const paletteCount = enabled
      ? Math.max(1, Math.min(COLOR_VARIANTS.length, cacheCfg.paletteCount || 8))
      : 1;

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const frameW = pre.frameWidth || Math.floor(w / (pre.gridCols || 4));
    const frameH = pre.frameHeight || Math.floor(h / (pre.gridRows || 4));

    // Variant 0: Bản gốc (copy trực tiếp vào Offscreen Canvas để vẽ GPU nhanh nhất)
    const baseCanvas = document.createElement("canvas");
    baseCanvas.width = w;
    baseCanvas.height = h;
    const baseCtx = baseCanvas.getContext("2d", { willReadFrequently: true });
    baseCtx.drawImage(img, 0, 0);

    const atlases = [baseCanvas];
    if (paletteCount <= 1) {
      SPRITE_STATE.variantAtlases = atlases;
      return;
    }

    const srcImageData = baseCtx.getImageData(0, 0, w, h);
    const src = srcImageData.data;

    for (let v = 1; v < paletteCount; v++) {
      const variant = COLOR_VARIANTS[v % COLOR_VARIANTS.length];
      const outCanvas = document.createElement("canvas");
      outCanvas.width = w;
      outCanvas.height = h;
      const outCtx = outCanvas.getContext("2d");

      if (variant.targetHue == null) {
        outCtx.drawImage(baseCanvas, 0, 0);
        atlases.push(outCanvas);
        continue;
      }

      const outData = outCtx.createImageData(w, h);
      const dst = outData.data;
      const targetHue = variant.targetHue;
      const satScale = variant.satScale || 1.0;

      for (let py = 0; py < h; py++) {
        const cellRow = (py / frameH) | 0;
        const localY = py - cellRow * frameH;
        const rowOffset = py * w * 4;

        for (let px = 0; px < w; px++) {
          const i = rowOffset + px * 4;
          const a = src[i + 3];
          if (a === 0) {
            dst[i + 3] = 0;
            continue;
          }

          const r = src[i];
          const g = src[i + 1];
          const b = src[i + 2];

          // Lọc nhanh: giáp cam luôn có R > G > B rõ rệt
          if (a > 20 && r > b + 24 && r >= g) {
            const cellCol = (px / frameW) | 0;
            const localX = px - cellCol * frameW;

            // Giữ nguyên lửa cam ở nửa trái frame (row 1, col 3) nếu sau này dùng frame 3
            const isBoostOrangeFlame = cellRow === 1 && cellCol === 3 && localX < frameW * 0.4;
            // Giữ nguyên các ngôi sao choáng phía trên đầu ở hàng stun (row 2)
            const isStunStarsZone = cellRow === 2 && localY < frameH * 0.28;
            // Giữ nguyên màu bánh xe theo thiết kế gốc (không đổi màu la-zăng theo màu giáp)
            const isWheelZone = localY > frameH * 0.77 && localX < frameW * 0.56;

            if (!isBoostOrangeFlame && !isStunStarsZone && !isWheelZone) {
              const [hue, sat, lig] = rgbToHsl(r, g, b);
              // Giáp cam gốc nằm gọn trong hue 6..42°, tránh bụi cát có độ bão hòa thấp sát đáy
              const minSat = localY > frameH - 18 ? 0.42 : 0.30;
              if (hue >= 6 && hue <= 42 && sat >= minSat && lig >= 0.12 && lig <= 0.86) {
                const newHue = targetHue + (hue - 26) * 0.72;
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

      outCtx.putImageData(outData, 0, 0);
      atlases.push(outCanvas);
    }

    SPRITE_STATE.variantAtlases = atlases;
  }

  function loadMasterSpritesheet(config) {
    const baseUrl = resolveAssetUrl(config.file || DEFAULT_BOT_SPRITE_CONFIG.file);
    const filePath = baseUrl.includes("?") ? baseUrl : `${baseUrl}?v=3`;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      SPRITE_STATE.masterImage = img;
      try {
        buildSpriteColorVariants(img);
      } catch (err) {
        // Fallback nếu canvas bị tainted (vd mở trực tiếp file:// trên trình duyệt chặn getImageData)
        SPRITE_STATE.variantAtlases = [img];
      }
      SPRITE_STATE.ready = true;
      for (let i = 0; i < SPRITE_STATE.onReadyCallbacks.length; i++) {
        SPRITE_STATE.onReadyCallbacks[i]();
      }
    };
    img.onerror = () => {
      SPRITE_STATE.ready = false;
    };
    img.src = filePath;
  }

  function initSpriteAssets(onReady) {
    if (typeof onReady === "function") {
      if (SPRITE_STATE.ready) {
        onReady();
      } else {
        SPRITE_STATE.onReadyCallbacks.push(onReady);
      }
    }

    if (SPRITE_STATE.masterImage || SPRITE_STATE._loading) return;
    SPRITE_STATE._loading = true;

    const jsonUrl = resolveAssetUrl("assets/sprites/bot-sprite.json");
    if (typeof fetch === "function" && location.protocol !== "file:") {
      fetch(jsonUrl, { cache: "no-cache" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.botSprite) {
            SPRITE_STATE.config = data.botSprite;
          }
          loadMasterSpritesheet(SPRITE_STATE.config);
        })
        .catch(() => {
          loadMasterSpritesheet(SPRITE_STATE.config);
        });
    } else {
      loadMasterSpritesheet(SPRITE_STATE.config);
    }
  }

  function getPalette() {
    const cacheCfg = (SPRITE_STATE.config.render && SPRITE_STATE.config.render.cacheColorVariants) || {};
    const count = Math.max(1, Math.min(COLOR_VARIANTS.length, cacheCfg.paletteCount || 8));
    return COLOR_VARIANTS.slice(0, count).map((v) => v.hex);
  }

  function ensureIconCaches(dpr) {
    if (iconCache["⚡"] && cachedDpr === dpr) return;
    const icons = ["⚡", "💫", "🪨"];
    const size = 24;
    for (let i = 0; i < icons.length; i++) {
      const symbol = icons[i];
      const { canvas, ctx } = makeOffscreen(size, size, dpr);
      ctx.font = "16px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(symbol, size / 2, size / 2 + 1);
      iconCache[symbol] = { canvas, size };
    }
  }

  function ensureShadowCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (shadowCache && cachedShadowKey === key) return shadowCache;

    const w = Math.max(20, Math.round(drawSize * 0.72));
    const h = Math.max(8, Math.round(drawSize * 0.22));
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    const grad = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.42)");
    grad.addColorStop(0.65, "rgba(0, 0, 0, 0.22)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");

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

    const w = Math.max(36, Math.round(drawSize * 1.15));
    const h = Math.max(14, Math.round(drawSize * 0.42));
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    const grad = ctx.createLinearGradient(0, h / 2, w, h / 2);
    grad.addColorStop(0, "rgba(0, 240, 255, 0)");
    grad.addColorStop(0.55, "rgba(56, 189, 248, 0.26)");
    grad.addColorStop(1, "rgba(0, 240, 255, 0.52)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(0, h * 0.16, w, h * 0.68, h * 0.34);
    ctx.fill();

    // 2 tia tốc độ thanh mảnh
    ctx.strokeStyle = "rgba(224, 242, 254, 0.72)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(w * 0.15, h * 0.35);
    ctx.lineTo(w * 0.88, h * 0.35);
    ctx.moveTo(w * 0.32, h * 0.68);
    ctx.lineTo(w * 0.94, h * 0.68);
    ctx.stroke();

    cachedBoostKey = key;
    boostTrailCache = { canvas, width: w, height: h, halfH: h / 2 };
    return boostTrailCache;
  }

  /**
   * Pre-render 12 góc quay (mỗi góc 30°) cho trục/nan hoa bánh xe phối cảnh elip,
   * giữ đúng màu lốp cao su tối + viền mảnh nguyên bản của thiết kế gốc (không đổi màu neon).
   */
  function ensureWheelSpinCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (wheelSpinCache && cachedWheelKey === key) return wheelSpinCache;

    // Nằm gọn bên trong lòng mâm bánh xe gốc (không làm phình viền lốp)
    const rx = Math.max(2.2, drawSize * 0.043);
    const ry = Math.max(3.6, drawSize * 0.070);
    const stepW = Math.ceil(rx * 2.5 + 4);
    const stepH = Math.ceil(ry * 2.4 + 4);
    const { canvas, ctx } = makeOffscreen(stepW * WHEEL_STEPS, stepH, dpr);

    for (let s = 0; s < WHEEL_STEPS; s++) {
      const angle = (s / WHEEL_STEPS) * Math.PI * 2;
      const cx = s * stepW + stepW / 2;
      const cy = stepH / 2;

      // 1. Nền lòng mâm tối (màu xám thép tối đúng thiết kế gốc) để che dấu +/x tĩnh trên ảnh gốc
      ctx.fillStyle = "#2A3240";
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
      ctx.fill();

      // 2. Vấu gai lốp tinh tế ôm sát mép ngoài lốp cao su (không tràn ra ngoài bánh)
      ctx.strokeStyle = "rgba(148, 163, 184, 0.34)";
      ctx.lineWidth = Math.max(0.8, drawSize * 0.015);
      const treadCount = 6;
      for (let t = 0; t < treadCount; t++) {
        const ta = angle + (t / treadCount) * Math.PI * 2;
        const x1 = cx + Math.cos(ta) * (rx * 1.02);
        const y1 = cy + Math.sin(ta) * (ry * 1.00);
        const x2 = cx + Math.cos(ta) * (rx * 1.18);
        const y2 = cy + Math.sin(ta) * (ry * 1.10);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // 3. Viền mâm rất mảnh đúng tông đồng-cam trầm nguyên bản của thiết kế gốc
      ctx.strokeStyle = "#B87344";
      ctx.lineWidth = Math.max(0.75, drawSize * 0.015);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.94, ry * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 4. 4 nan hoa kim loại mảnh (giống họa tiết +/× nguyên bản) xoay mượt 360°
      const spokeLen = 0.78;
      for (let k = 0; k < 4; k++) {
        const sa = angle + (k * Math.PI) / 2;
        const sx = cx + Math.cos(sa) * rx * spokeLen;
        const sy = cy + Math.sin(sa) * ry * spokeLen;
        ctx.strokeStyle = k === 0 ? "#E2E8F0" : "#94A3B8";
        ctx.lineWidth = Math.max(0.85, drawSize * 0.018);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }

      // 5. Tâm trục nhỏ gọn màu xám bạc
      ctx.fillStyle = "#CBD5E1";
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0.75, drawSize * 0.016), 0, Math.PI * 2);
      ctx.fill();
    }

    cachedWheelKey = key;
    wheelSpinCache = { canvas, stepW, stepH, halfW: stepW / 2, halfH: stepH / 2, steps: WHEEL_STEPS };
    return wheelSpinCache;
  }

  /**
   * Pre-render 4 frame bụi lăn sát mặt đường phía sau bánh xe khi chạy nhanh.
   */
  function ensureWheelDustCache(drawSize, dpr) {
    const key = `${Math.round(drawSize)}_${dpr}`;
    if (wheelDustCache && cachedDustKey === key) return wheelDustCache;

    const frames = 4;
    const fw = Math.max(18, Math.round(drawSize * 0.42));
    const fh = Math.max(10, Math.round(drawSize * 0.20));
    const { canvas, ctx } = makeOffscreen(fw * frames, fh, dpr);

    for (let f = 0; f < frames; f++) {
      const ox = f * fw;
      const shift = (f / frames) * (fw * 0.45);
      // 2 vệt trượt nhỏ sát đất + 1 hạt bụi bay lùi phía sau lốp
      ctx.fillStyle = `rgba(203, 213, 225, ${(0.34 - f * 0.06).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ox + fw * 0.72 - shift, fh * 0.68, fw * 0.16, fh * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(148, 163, 184, ${(0.28 - f * 0.04).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ox + fw * 0.42 - shift * 0.6, fh * 0.56 - f * 0.7, fw * 0.11, fh * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Vệt tốc độ mảnh sát mặt đường
      ctx.strokeStyle = "rgba(226, 232, 240, 0.24)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox + fw * 0.22, fh * 0.82);
      ctx.lineTo(ox + fw * 0.86 - shift * 0.5, fh * 0.82);
      ctx.stroke();
    }

    cachedDustKey = key;
    wheelDustCache = { canvas, frameW: fw, frameH: fh, frames };
    return wheelDustCache;
  }

  function ensureFinishLineCache(trackHeight, dpr) {
    const h = Math.max(80, Math.round(trackHeight));
    if (finishLineCache && cachedFinishHeight === h && cachedDpr === dpr) {
      return finishLineCache;
    }

    const sq = 12;
    const cols = 2;
    const w = sq * cols;
    const { canvas, ctx } = makeOffscreen(w, h, dpr);
    const rows = Math.ceil(h / sq);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const y = r * sq;
        const cellH = Math.min(sq, h - y);
        ctx.fillStyle = (r + c) % 2 === 0 ? "#F8FAFC" : "#0F172A";
        ctx.fillRect(c * sq, y, sq, cellH);
      }
    }

    cachedFinishHeight = h;
    finishLineCache = { canvas, width: w, height: h };
    return finishLineCache;
  }

  // Pre-render ID Badge phía trên đầu bot (`idBadgePosition: "top"`)
  function renderBotBadge(bot, drawSize, dpr) {
    const fontSize = drawSize >= 48 ? 10 : 9;
    const font = `800 ${fontSize}px 'Segoe UI', system-ui, sans-serif`;

    // Đo kích thước chữ bằng canvas tạm siêu nhẹ
    const measure = makeOffscreen(8, 8, 1);
    measure.ctx.font = font;
    const textW = Math.ceil(measure.ctx.measureText(bot.shortLabel).width);

    const padX = 5;
    const dotSize = 4;
    const gap = 3;
    const pillW = Math.max(24, textW + padX * 2 + dotSize + gap);
    const pillH = fontSize + 5;
    const cw = pillW + 4;
    const ch = pillH + 4;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);

    // Nền kính tối gọn gàng
    ctx.fillStyle = "rgba(8, 12, 22, 0.84)";
    ctx.beginPath();
    ctx.roundRect(2, 2, pillW, pillH, pillH / 2);
    ctx.fill();

    // Viền mảnh theo màu giáp bot để dễ nhận diện giữa đám đông
    ctx.strokeStyle = bot.color;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.roundRect(2, 2, pillW, pillH, pillH / 2);
    ctx.stroke();

    // Chấm màu định danh bên trái chữ
    const dotCx = 2 + padX + dotSize / 2;
    const cy = 2 + pillH / 2;
    ctx.fillStyle = bot.color;
    ctx.beginPath();
    ctx.arc(dotCx, cy, dotSize / 2, 0, Math.PI * 2);
    ctx.fill();

    // Nhãn ID sắc nét
    ctx.font = font;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#F8FAFC";
    ctx.fillText(bot.shortLabel, dotCx + dotSize / 2 + gap, cy + 0.5);

    return { canvas, width: cw, height: ch, halfW: cw / 2 };
  }

  // Fallback capsule đơn giản (chỉ hiển thị vài ms trước khi WebP tải xong)
  function renderBotFallbackVariant(bot, radius, dpr, variant) {
    const w = radius * 2.25;
    const h = radius * 1.65;
    const pad = variant === "boost" ? 10 : 6;
    const cw = Math.ceil(w + pad * 2);
    const ch = Math.ceil(h + pad * 2);
    const cx = cw / 2;
    const cy = ch / 2;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);
    if (variant === "dnf") ctx.globalAlpha = 0.42;

    ctx.fillStyle = bot.color;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.46);
    ctx.fill();

    ctx.strokeStyle = variant === "boost" ? "#FFFFFF" : "rgba(255, 255, 255, 0.58)";
    ctx.lineWidth = variant === "boost" ? 2 : 1.25;
    ctx.stroke();

    return { canvas, width: cw, height: ch, halfW: cw / 2, halfH: ch / 2 };
  }

  function setMapProfile(profile) {
    if (!profile) return;
    currentMapProfile = profile;
  }

  function computeBotRadius(botCount) {
    const isCompact = viewWidth < 600 || viewHeight < 420;
    const base = isCompact ? currentMapProfile.botRadiusMobile : currentMapProfile.botRadiusDesktop;
    if (botCount > 150) return Math.max(8, base - 0.8);
    return base;
  }

  function computeBotDrawSize(botCount) {
    const baseSize = (SPRITE_STATE.config.render && SPRITE_STATE.config.render.renderSize) || 52;
    const isCompact = viewWidth < 600 || viewHeight < 420;

    if (currentMapProfile.size === "small") {
      return Math.round(baseSize * (isCompact ? 0.90 : 1.08));
    }
    if (currentMapProfile.size === "large") {
      const denseScale = botCount > 150 ? 0.76 : 0.84;
      return Math.round(baseSize * (isCompact ? 0.68 : denseScale));
    }
    // Map vừa (31–100 bot): chuẩn đúng renderSize = 52 trên Desktop
    return Math.round(baseSize * (isCompact ? 0.82 : 1.0));
  }

  function buildBotCaches(bots) {
    if (!bots || bots.length === 0) return;
    const radius = computeBotRadius(bots.length);
    const drawSize = computeBotDrawSize(bots.length);
    cachedRadius = radius;
    cachedDrawSize = drawSize;

    botBadgeCache.clear();
    botFallbackCache.clear();
    ensureIconCaches(cachedDpr);
    ensureShadowCache(drawSize, cachedDpr);
    ensureBoostTrailCache(drawSize, cachedDpr);
    ensureWheelSpinCache(drawSize, cachedDpr);
    ensureWheelDustCache(drawSize, cachedDpr);

    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i];
      botBadgeCache.set(bot.id, renderBotBadge(bot, drawSize, cachedDpr));
      if (!SPRITE_STATE.ready) {
        botFallbackCache.set(bot.id, {
          normal: renderBotFallbackVariant(bot, radius, cachedDpr, "normal"),
          boost: renderBotFallbackVariant(bot, radius, cachedDpr, "boost"),
          dnf: renderBotFallbackVariant(bot, radius, cachedDpr, "dnf")
        });
      }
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
      const canvasRect = rect;
      const bottomOfHud = hudRect.bottom - canvasRect.top;
      hudTopInset = Math.max(66, Math.ceil(bottomOfHud + 24));
    } else {
      hudTopInset = 88;
    }

    ensureIconCaches(dpr);
    return { width: viewWidth, height: viewHeight, dprChanged };
  }

  function getViewWidth() {
    return viewWidth;
  }

  function getTrackBounds(botCount) {
    const maxTop = Math.floor(viewHeight * 0.34);
    const availTop = Math.min(hudTopInset, maxTop);
    const isCompact = viewHeight < 450 || viewWidth < 600;
    const minBottomMargin = isCompact ? 14 : 22;
    const maxAvailHeight = Math.max(120, viewHeight - availTop - minBottomMargin);

    const count = Math.max(2, botCount || 2);
    let desiredHeight;
    if (count <= 10) {
      desiredHeight = 128 + count * 44;
    } else if (count <= 30) {
      const t = (count - 10) / 20;
      desiredHeight = Math.max(380, maxAvailHeight * (0.62 + t * 0.2));
    } else if (count <= 100) {
      const t = (count - 30) / 70;
      desiredHeight = maxAvailHeight * (0.80 + t * 0.16);
    } else {
      desiredHeight = maxAvailHeight;
    }

    const trackHeight = Math.round(Math.max(136, Math.min(maxAvailHeight, desiredHeight)));
    const top = Math.round(availTop + (maxAvailHeight - trackHeight) / 2);
    const bottom = top + trackHeight;
    return { top, bottom, height: trackHeight };
  }

  function drawTrack(ctx, cameraX, trackLength, startOffsetX, botCount) {
    ctx.fillStyle = "#080C16";
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    const bounds = getTrackBounds(botCount);

    // Mặt đường đua theo cỡ Map
    ctx.fillStyle = currentMapProfile.trackColor || "#131C32";
    ctx.fillRect(0, bounds.top, viewWidth, bounds.height);

    // Viền neon trên (Cyan) & dưới (Purple) dùng 2 lớp stroke thay vì shadowBlur
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(0, 240, 255, 0.22)";
    ctx.beginPath();
    ctx.moveTo(0, bounds.top);
    ctx.lineTo(viewWidth, bounds.top);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#00F0FF";
    ctx.beginPath();
    ctx.moveTo(0, bounds.top);
    ctx.lineTo(viewWidth, bounds.top);
    ctx.stroke();

    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(168, 85, 247, 0.22)";
    ctx.beginPath();
    ctx.moveTo(0, bounds.bottom);
    ctx.lineTo(viewWidth, bounds.bottom);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#A855F7";
    ctx.beginPath();
    ctx.moveTo(0, bounds.bottom);
    ctx.lineTo(viewWidth, bounds.bottom);
    ctx.stroke();

    // Các làn chạy ngang
    const count = Math.max(2, botCount || 2);
    const laneCount = count <= 12
      ? count
      : (viewHeight < 420
        ? Math.max(4, Math.round(currentMapProfile.laneCount * 0.6))
        : currentMapProfile.laneCount);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
    ctx.lineWidth = 1;
    ctx.setLineDash([16, 18]);
    ctx.lineDashOffset = cameraX;
    ctx.beginPath();
    for (let i = 1; i < laneCount; i++) {
      const y = bounds.top + (bounds.height / laneCount) * i;
      ctx.moveTo(0, y);
      ctx.lineTo(viewWidth, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Các mốc khoảng cách (20%, 40%, 60%, 80%)
    const markers = [0.2, 0.4, 0.6, 0.8];
    const isNarrow = viewWidth < 520;
    ctx.font = isNarrow ? "700 10px 'Segoe UI', sans-serif" : "700 11px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    for (let i = 0; i < markers.length; i++) {
      const ratio = markers[i];
      const screenX = startOffsetX + trackLength * ratio - cameraX;
      if (screenX < -50 || screenX > viewWidth + 50) continue;

      ctx.strokeStyle = ratio >= 0.6 ? "rgba(244, 63, 94, 0.24)" : "rgba(0, 240, 255, 0.14)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(screenX, bounds.top + 3);
      ctx.lineTo(screenX, bounds.bottom - 3);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = ratio >= 0.6 ? "rgba(251, 113, 133, 0.82)" : "rgba(148, 163, 184, 0.68)";
      const label = ratio >= 0.6
        ? (isNarrow ? `${Math.round(ratio * 100)}% ⚡` : `${Math.round(ratio * 100)}% ⚡ DANGER`)
        : `${Math.round(ratio * 100)}%`;
      ctx.fillText(label, screenX, bounds.top - 7);
    }

    // Vạch xuất phát (Start Line)
    const startScreenX = startOffsetX - cameraX;
    if (startScreenX > -40 && startScreenX < viewWidth + 40) {
      ctx.strokeStyle = "rgba(0, 240, 255, 0.6)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(startScreenX, bounds.top);
      ctx.lineTo(startScreenX, bounds.bottom);
      ctx.stroke();

      ctx.fillStyle = "#00F0FF";
      ctx.font = "800 11px 'Segoe UI', sans-serif";
      ctx.fillText("START", startScreenX, bounds.top - 7);
    }

    // Vạch đích kẻ caro (từ Offscreen Cache)
    const finishScreenX = startOffsetX + trackLength - cameraX;
    if (finishScreenX > -50 && finishScreenX < viewWidth + 50) {
      const finishSprite = ensureFinishLineCache(bounds.height, cachedDpr);
      ctx.drawImage(
        finishSprite.canvas,
        Math.round(finishScreenX),
        bounds.top,
        finishSprite.width,
        finishSprite.height
      );

      ctx.fillStyle = "#FACC15";
      ctx.font = "900 12px 'Segoe UI', sans-serif";
      ctx.fillText("🏁 FINISH", finishScreenX + finishSprite.width / 2, bounds.top - 7);
    }

    return bounds;
  }

  function resolveAnimationFrame(bot, elapsedTime) {
    const anims = SPRITE_STATE.config.animations || DEFAULT_BOT_SPRITE_CONFIG.animations;
    const isDNF = bot.status === "dnf";
    const isStun = bot.stunTimer > 0 && !isDNF;
    const isBoost = bot.boostTimer > 0 && !isDNF && !isStun;
    const isMoving = bot.vx > 8 && !isDNF && !isStun;

    let animKey = "run";
    let animTime = elapsedTime;
    let useOffset = true;

    if (isDNF) {
      animKey = "broken";
      animTime = Math.max(0, elapsedTime - (bot.dnfStartTime != null ? bot.dnfStartTime : elapsedTime));
      useOffset = false;
    } else if (isStun) {
      animKey = "stun";
      animTime = Math.max(0, elapsedTime - (bot.stunStartTime != null ? bot.stunStartTime : elapsedTime));
      useOffset = false;
    } else if (isBoost) {
      animKey = "boost";
      animTime = Math.max(0, elapsedTime - (bot.boostStartTime != null ? bot.boostStartTime : elapsedTime));
      useOffset = false;
    }

    const anim = anims[animKey] || anims.run;
    const frames = anim.frames && anim.frames.length > 0 ? anim.frames : [0];
    let frameIndex = 0;

    if (animKey === "run" && !isMoving) {
      frameIndex = 0;
    } else {
      // Đồng bộ nhịp animation chạy theo tốc độ lăn thực tế thay vì nhịp cố định
      const baseFps = anim.fps || 8;
      const effectiveFps = animKey === "run"
        ? Math.max(5, Math.min(11, baseFps * (0.7 + Math.min(1.4, bot.vx / 220) * 0.55)))
        : baseFps;
      const rawStep = Math.floor(animTime * effectiveFps + (useOffset ? bot.animOffset : 0));
      if (anim.loop === false) {
        frameIndex = anim.holdLastFrame !== false
          ? Math.min(frames.length - 1, Math.max(0, rawStep))
          : Math.min(frames.length - 1, Math.max(0, rawStep));
      } else {
        frameIndex = ((rawStep % frames.length) + frames.length) % frames.length;
      }
    }

    return {
      animKey,
      row: anim.row || 0,
      col: frames[frameIndex],
      isDNF,
      isBoost,
      isStun,
      isMoving
    };
  }

  /**
   * Vẽ từng bot bằng Sprite Sheet 4x4 (đã căn phẳng mặt lốp) + bánh xe quay đồng bộ quãng đường `bot.x`
   * + 8 biến thể màu Offscreen Canvas + Top ID Badge cache.
   * Hoàn toàn 0 fillText / 0 beginPath / 0 shadowBlur trong vòng lặp 60 FPS!
   */
  function drawBot(ctx, bot, screenX, screenY, elapsedTime, radius, drawSize) {
    const animInfo = resolveAnimationFrame(bot, elapsedTime);
    const { isDNF, isBoost, isStun, isMoving, row, col } = animInfo;

    // Góc quay bánh xe tính trực tiếp từ quãng đường vật lý (rad = distance / wheelRadius)
    const wheelPixelR = Math.max(4.5, drawSize * 0.095);
    const wheelAngle = bot.x / wheelPixelR;

    // Bánh xe bám chặt mặt đường — chỉ rung cơ khí siêu nhẹ (<0.4px), tuyệt đối KHÔNG nhún nhảy!
    const roadHum = isMoving ? Math.sin(wheelAngle * 1.5 + bot.animOffset) * 0.35 : 0;
    const wobble = isStun ? Math.sin(elapsedTime * 32 + bot.animOffset) * 2.0 : 0;

    // Vị trí gốc thân bot (anchor tại tâm thân & mặt tiếp xúc lốp xe)
    const bodyX = screenX + wobble;
    const footY = screenY + drawSize * 0.34;
    const drawX = bodyX - drawSize * BODY_ANCHOR_U;
    const drawY = footY + roadHum - drawSize * TIRE_BOTTOM_V;

    // 1. Bóng đổ gầm bám sát dưới bánh xe (1 lệnh drawImage)
    if (shadowCache) {
      ctx.drawImage(
        shadowCache.canvas,
        Math.round(bodyX - shadowCache.halfW),
        Math.round(footY - shadowCache.halfH),
        shadowCache.width,
        shadowCache.height
      );
    }

    // 2. Vệt bụi lăn sát mặt đường ngay sau bánh xe khi lăn bánh (đồng bộ với góc quay bánh xe)
    if (isMoving && bot.vx > 24 && wheelDustCache) {
      const dustFrame = ((Math.floor(wheelAngle * 0.8) % wheelDustCache.frames) + wheelDustCache.frames) % wheelDustCache.frames;
      const rearTireX = drawX + drawSize * (WHEEL_HUB_U - 0.06);
      ctx.drawImage(
        wheelDustCache.canvas,
        dustFrame * wheelDustCache.frameW * cachedDpr,
        0,
        wheelDustCache.frameW * cachedDpr,
        wheelDustCache.frameH * cachedDpr,
        Math.round(rearTireX - wheelDustCache.frameW),
        Math.round(footY - wheelDustCache.frameH + 2),
        wheelDustCache.frameW,
        wheelDustCache.frameH
      );
    }

    // 3. Vệt tốc độ Neon Boost phía sau động cơ phản lực
    if (isBoost && boostTrailCache) {
      ctx.drawImage(
        boostTrailCache.canvas,
        Math.round(drawX + drawSize * 0.14 - boostTrailCache.width),
        Math.round(footY - drawSize * 0.44 - boostTrailCache.halfH),
        boostTrailCache.width,
        boostTrailCache.height
      );
    }

    // 4. Vẽ Sprite từ Atlas biến thể màu + lớp bánh xe quay mượt đồng bộ quãng đường
    const pre = SPRITE_STATE.config.preprocess || DEFAULT_BOT_SPRITE_CONFIG.preprocess;
    const renderCfg = SPRITE_STATE.config.render || DEFAULT_BOT_SPRITE_CONFIG.render;
    const atlases = SPRITE_STATE.variantAtlases;

    if (SPRITE_STATE.ready && atlases.length > 0) {
      const variantIdx = (bot.variantIndex != null ? bot.variantIndex : bot.id - 1) % atlases.length;
      const atlas = atlases[variantIdx] || atlases[0];
      const fw = pre.frameWidth || 128;
      const fh = pre.frameHeight || 128;

      const needDim = isDNF && col >= 3;
      const isLeft = renderCfg.facing === "left";
      // Hơi chúi nhẹ thân xe về trước khi Boost (xoay quanh đúng điểm tiếp xúc bánh xe để lốp không nhấc khỏi đường)
      const leanAngle = isBoost ? 0.075 : (isMoving && bot.vx > 140 ? 0.025 : 0);

      if (needDim) ctx.globalAlpha = 0.86;

      if (isLeft || leanAngle !== 0) {
        ctx.save();
        ctx.translate(Math.round(bodyX), Math.round(footY));
        if (isLeft) ctx.scale(-1, 1);
        if (leanAngle !== 0) ctx.rotate(leanAngle);
        const localDrawX = Math.round(-drawSize * BODY_ANCHOR_U);
        const localDrawY = Math.round(roadHum - drawSize * TIRE_BOTTOM_V);
        ctx.drawImage(atlas, col * fw, row * fh, fw, fh, localDrawX, localDrawY, drawSize, drawSize);

        // Vẽ bánh xe quay đồng bộ cho trạng thái chạy & boost (giữ nguyên màu bánh gốc)
        if (!isDNF && !isStun && wheelSpinCache) {
          const wStep = ((Math.floor((wheelAngle / (Math.PI * 2)) * wheelSpinCache.steps) % wheelSpinCache.steps) + wheelSpinCache.steps) % wheelSpinCache.steps;
          const wCx = localDrawX + drawSize * WHEEL_HUB_U;
          const wCy = localDrawY + drawSize * WHEEL_HUB_V;
          ctx.drawImage(
            wheelSpinCache.canvas,
            wStep * wheelSpinCache.stepW * cachedDpr,
            0,
            wheelSpinCache.stepW * cachedDpr,
            wheelSpinCache.stepH * cachedDpr,
            Math.round(wCx - wheelSpinCache.halfW),
            Math.round(wCy - wheelSpinCache.halfH),
            wheelSpinCache.stepW,
            wheelSpinCache.stepH
          );
        }
        ctx.restore();
      } else {
        const rx = Math.round(drawX);
        const ry = Math.round(drawY);
        ctx.drawImage(atlas, col * fw, row * fh, fw, fh, rx, ry, drawSize, drawSize);

        // Vẽ bánh xe quay đồng bộ cho trạng thái chạy / nghỉ (giữ nguyên màu bánh gốc)
        if (!isDNF && !isStun && wheelSpinCache) {
          const wStep = ((Math.floor((wheelAngle / (Math.PI * 2)) * wheelSpinCache.steps) % wheelSpinCache.steps) + wheelSpinCache.steps) % wheelSpinCache.steps;
          const wCx = rx + drawSize * WHEEL_HUB_U;
          const wCy = ry + drawSize * WHEEL_HUB_V;
          ctx.drawImage(
            wheelSpinCache.canvas,
            wStep * wheelSpinCache.stepW * cachedDpr,
            0,
            wheelSpinCache.stepW * cachedDpr,
            wheelSpinCache.stepH * cachedDpr,
            Math.round(wCx - wheelSpinCache.halfW),
            Math.round(wCy - wheelSpinCache.halfH),
            wheelSpinCache.stepW,
            wheelSpinCache.stepH
          );
        }
      }

      if (needDim) ctx.globalAlpha = 1;
    } else {
      const cached = botFallbackCache.get(bot.id);
      if (cached) {
        const sprite = isDNF ? cached.dnf : isBoost ? cached.boost : cached.normal;
        ctx.drawImage(
          sprite.canvas,
          Math.round(bodyX - sprite.halfW),
          Math.round(screenY - sprite.halfH),
          sprite.width,
          sprite.height
        );
      }
    }

    // 5. ID Badge căn thẳng trục trên đầu bot (`idBadgePosition: "top" | "bottom"`)
    const badge = botBadgeCache.get(bot.id);
    if (badge) {
      const badgePos = renderCfg.idBadgePosition || "top";
      const badgeX = Math.round(bodyX - badge.halfW);
      const badgeY = badgePos === "bottom"
        ? Math.round(footY + 2)
        : Math.round(drawY + drawSize * 0.14 - badge.height);

      if (isDNF) ctx.globalAlpha = 0.72;
      ctx.drawImage(badge.canvas, badgeX, badgeY, badge.width, badge.height);
      if (isDNF) ctx.globalAlpha = 1;
    }

    // 6. Icon dự phòng khi chưa nạp xong sprite
    if (!SPRITE_STATE.ready) {
      const iconKey = isDNF ? "🪨" : isStun ? "💫" : isBoost ? "⚡" : null;
      if (iconKey && iconCache[iconKey]) {
        const icon = iconCache[iconKey];
        const floatY = Math.sin(elapsedTime * 10 + bot.animOffset) * 2.2;
        ctx.drawImage(
          icon.canvas,
          Math.round(bodyX - icon.size / 2),
          Math.round(screenY - radius - icon.size * 0.85 + floatY),
          icon.size,
          icon.size
        );
      }
    }
  }

  function renderFrame(ctx, state) {
    const bots = state.bots;
    const botCount = bots ? bots.length : 0;
    const bounds = drawTrack(ctx, state.cameraX, state.trackLength, state.startOffsetX, botCount);
    if (!bots || botCount === 0) return;

    const radius = cachedRadius || computeBotRadius(botCount);
    const drawSize = cachedDrawSize || computeBotDrawSize(botCount);
    const useExactLaneCenter = botCount <= 12;

    // Chừa khoảng thoáng trên (cho sprite + top ID badge không chạm viền neon) và dưới (cho bánh xe + bóng đổ)
    const padTop = Math.round(drawSize * 0.66 + 22);
    const padBottom = Math.round(drawSize * 0.38 + 6);
    const usableHeight = Math.max(24, bounds.height - padTop - padBottom);
    const minVisibleX = -drawSize * 2.2;
    const maxVisibleX = viewWidth + drawSize * 1.5;

    // 2 pass cố định (0 cấp phát mảng, 0 sort mỗi frame vì bots đã xếp sẵn theo laneRatio)
    // Pass 1: Bot DNF (broken) nằm lớp dưới
    for (let i = 0; i < botCount; i++) {
      const bot = bots[i];
      if (bot.status !== "dnf") continue;
      const screenX = state.startOffsetX + bot.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const screenY = useExactLaneCenter
        ? bounds.top + padTop + (bot.laneRatio - 0.5 / botCount) * (botCount > 1 ? usableHeight / (1 - 1 / botCount) : 0)
        : bounds.top + padTop + bot.laneRatio * usableHeight;
      drawBot(ctx, bot, screenX, screenY, state.elapsedTime, radius, drawSize);
    }

    // Pass 2: Bot đang chạy / boost / stun / đã cán đích nằm lớp trên
    for (let i = 0; i < botCount; i++) {
      const bot = bots[i];
      if (bot.status === "dnf") continue;
      const screenX = state.startOffsetX + bot.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const screenY = useExactLaneCenter
        ? bounds.top + padTop + (bot.laneRatio - 0.5 / botCount) * (botCount > 1 ? usableHeight / (1 - 1 / botCount) : 0)
        : bounds.top + padTop + bot.laneRatio * usableHeight;
      drawBot(ctx, bot, screenX, screenY, state.elapsedTime, radius, drawSize);
    }
  }

  return {
    SPRITE_STATE,
    initSpriteAssets,
    getPalette,
    setMapProfile,
    syncViewport,
    getViewWidth,
    buildBotCaches,
    drawBot,
    renderFrame
  };
})();
