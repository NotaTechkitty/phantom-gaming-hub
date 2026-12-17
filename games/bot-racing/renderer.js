/**
 * Bot Racing Renderer — Dark Neon Cyber Arcade + Master Sprite Sheet + OffscreenCanvas Optimization
 * - Nạp cấu hình `assets/sprites/bot-sprite.json`, atlas `assets/sprites/bot-master-spritesheet.webp`
 *   và ảnh khán đài parallax `assets/background/stadium-top.webp`.
 * - Pre-render tile mặt đường 512px (nhựa tối #0F172A, circuit lines cyan/tím, vạch chia làn,
 *   mũi tên tốc độ >>>, viền curb sọc chéo cyan/hồng) vào OffscreenCanvas — chỉ vẽ lại khi init,
 *   đổi size map (Nhỏ/Vừa/Lớn) hoặc resize cửa sổ.
 * - Vòng lặp 60 FPS tuyệt đối 0 `ctx.shadowBlur`, 0 `fillText`, chỉ dùng `ctx.drawImage()` siêu mượt.
 */

const BotRenderer = (function () {
  const ASSET_ROOT = "../../";
  const STADIUM_IMAGE_PATH = "assets/background/stadium-top.webp";
  const TRACK_TILE_WIDTH = 512;
  const CURB_HEIGHT = 13;
  const STADIUM_PARALLAX = 0.25;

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

  // Trạng thái Ảnh nền khán đài (Top Parallax)
  const BG_STATE = {
    stadiumImage: null,
    stadiumReady: false,
    loading: false
  };

  // Offscreen Caches
  const botFallbackCache = new Map(); // Dự phòng trong vài ms chờ ảnh WebP tải xong
  const botBadgeCache = new Map();    // bot.id -> { canvas, width, height, halfW }
  const iconCache = {};               // "⚡" | "💫" | "🪨" -> HTMLCanvasElement
  const markerBadgeCache = {};        // "START" | "20%" | ... | "FINISH" -> { canvas, width, height, halfW }
  let stadiumTileCache = null;        // { canvas, width, height }
  let trackTileCache = null;          // { canvas, width, height }
  let startLineCache = null;          // { canvas, width, height, anchorX }
  let finishLineCache = null;         // { canvas, width, height }
  let shadowCache = null;
  let boostTrailCache = null;
  let wheelSpinCache = null;          // { variants: HTMLCanvasElement[], stepW, stepH, steps }
  let wheelDustCache = null;          // { canvas, frameW, frameH, frames }

  let cachedStadiumKey = "";
  let cachedTrackKey = "";
  let cachedStartKey = "";
  let cachedFinishKey = "";
  let cachedMarkerDpr = 0;
  let cachedShadowKey = "";
  let cachedBoostKey = "";
  let cachedWheelKey = "";
  let cachedDustKey = "";
  let cachedRadius = 0;
  let cachedDrawSize = 52;
  let cachedDpr = 1;
  let cachedBadgeRosterKey = "";
  let measureCtx = null;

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
    label: "MEDIUM MAP",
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

  function loadStadiumAsset() {
    if (BG_STATE.stadiumImage || BG_STATE.loading) return;
    BG_STATE.loading = true;

    const baseUrl = resolveAssetUrl(STADIUM_IMAGE_PATH);
    const filePath = baseUrl.includes("?") ? baseUrl : `${baseUrl}?v=1`;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      BG_STATE.stadiumImage = img;
      BG_STATE.stadiumReady = true;
      cachedStadiumKey = "";
      for (let i = 0; i < SPRITE_STATE.onReadyCallbacks.length; i++) {
        SPRITE_STATE.onReadyCallbacks[i]();
      }
    };
    img.onerror = () => {
      BG_STATE.stadiumReady = false;
    };
    img.src = filePath;
  }

  function initSpriteAssets(onReady) {
    if (typeof onReady === "function") {
      SPRITE_STATE.onReadyCallbacks.push(onReady);
      if (SPRITE_STATE.ready) {
        onReady();
      }
    }

    loadStadiumAsset();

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

  // Pre-render tile khán đài theo đúng chiều cao stadiumHeight để cuộn parallax 0.25x siêu mượt
  function ensureStadiumTileCache(stadiumHeight, dpr) {
    const h = Math.max(60, Math.round(stadiumHeight));
    const readyFlag = BG_STATE.stadiumReady && BG_STATE.stadiumImage ? 1 : 0;
    const key = `${h}_${dpr}_${readyFlag}`;
    if (stadiumTileCache && cachedStadiumKey === key) return stadiumTileCache;

    if (readyFlag) {
      const img = BG_STATE.stadiumImage;
      const natW = img.naturalWidth || img.width || 1205;
      const natH = img.naturalHeight || img.height || 240;
      const tileW = Math.max(120, Math.round(natW * (h / natH)));
      const { canvas, ctx } = makeOffscreen(tileW, h, dpr);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, tileW, h);

      // Dải phân tách mảnh sát mép dưới khán đài để tiếp giáp sắc nét với curb trên
      ctx.fillStyle = "rgba(7, 11, 20, 0.85)";
      ctx.fillRect(0, h - 2, tileW, 2);

      cachedStadiumKey = key;
      stadiumTileCache = { canvas, width: tileW, height: h };
      return stadiumTileCache;
    }

    // Fallback gọn nhẹ trong vài ms chờ WebP tải xong
    const tileW = 512;
    const { canvas, ctx } = makeOffscreen(tileW, h, dpr);
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, "#060913");
    skyGrad.addColorStop(0.7, "#0F172A");
    skyGrad.addColorStop(1, "#162038");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, tileW, h);

    // Đường chân tường khán đài tạm
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(0, h - 14, tileW, 14);
    ctx.fillStyle = "rgba(0, 240, 255, 0.35)";
    ctx.fillRect(0, h - 14, tileW, 1.5);
    ctx.fillStyle = "#070B14";
    ctx.fillRect(0, h - 2, tileW, 2);

    cachedStadiumKey = key;
    stadiumTileCache = { canvas, width: tileW, height: h };
    return stadiumTileCache;
  }

  // Vẽ dải viền đường đua (Curb) sọc chéo Cyan (#00F0FF) / Hồng (#EC4899) / Tối (#1E293B) liền mạch 512px
  function drawSeamlessCurb(ctx, tileW, y, curbH, isTop) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, tileW, curbH);
    ctx.clip();

    // Nền tối chuẩn #1E293B
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(0, y, tileW, curbH);

    // Chu kỳ 64px chia hết hoàn toàn cho 512px (512 = 8 * 64) -> ghép vòng không lộ vết nối
    const period = 64;
    const stripeW = 14;
    const slant = isTop ? 9 : -9;

    for (let sx = -period; sx < tileW + period; sx += period) {
      // Sọc chéo Cyan (#00F0FF)
      ctx.fillStyle = "#00F0FF";
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx + stripeW, y);
      ctx.lineTo(sx + stripeW + slant, y + curbH);
      ctx.lineTo(sx + slant, y + curbH);
      ctx.closePath();
      ctx.fill();

      // Sọc chéo Hồng/Tím (#EC4899)
      const px = sx + 32;
      ctx.fillStyle = "#EC4899";
      ctx.beginPath();
      ctx.moveTo(px, y);
      ctx.lineTo(px + stripeW, y);
      ctx.lineTo(px + stripeW + slant, y + curbH);
      ctx.lineTo(px + slant, y + curbH);
      ctx.closePath();
      ctx.fill();
    }

    // Dải highlight nhẹ cho khối 2D phẳng sắc nét (không phối cảnh 3D)
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fillRect(0, isTop ? y + 1 : y + curbH - 2, tileW, 1);

    // Đường viền mép ngoài & mép trong tiếp giáp mặt nhựa
    ctx.fillStyle = "#090E1A";
    ctx.fillRect(0, isTop ? y : y + curbH - 1, tileW, 1);
    ctx.fillStyle = isTop ? "rgba(0, 240, 255, 0.65)" : "rgba(236, 72, 153, 0.65)";
    ctx.fillRect(0, isTop ? y + curbH - 1.5 : y, tileW, 1.5);

    ctx.restore();
  }

  // Vẽ họa tiết đường mạch điện (circuit lines) mảnh, mờ (opacity 0.08–0.12) chạy dọc 2 mép đường
  function drawEdgeCircuitLines(ctx, tileW, roadTop, roadBottom) {
    const roadH = roadBottom - roadTop;
    if (roadH < 56) return;

    const bandTop = roadTop + 10;
    const bandBot = roadBottom - 10;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Mạch Cyan dọc mép trên (bắt đầu & kết thúc cùng tung độ tại x=0 và x=512 để nối liền mạch)
    ctx.strokeStyle = "rgba(0, 240, 255, 0.10)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, bandTop);
    ctx.lineTo(74, bandTop);
    ctx.lineTo(86, bandTop + 9);
    ctx.lineTo(192, bandTop + 9);
    ctx.lineTo(204, bandTop);
    ctx.lineTo(342, bandTop);
    ctx.lineTo(354, bandTop + 8);
    ctx.lineTo(436, bandTop + 8);
    ctx.lineTo(448, bandTop);
    ctx.lineTo(tileW, bandTop);
    ctx.stroke();

    // Nhánh phụ tím mép trên
    ctx.strokeStyle = "rgba(168, 85, 247, 0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(118, bandTop + 9);
    ctx.lineTo(126, bandTop + 17);
    ctx.lineTo(168, bandTop + 17);
    ctx.moveTo(378, bandTop + 8);
    ctx.lineTo(386, bandTop + 15);
    ctx.lineTo(418, bandTop + 15);
    ctx.stroke();

    // Các nút hàn (nodes) mảnh mép trên
    const topNodes = [
      [74, bandTop, "rgba(0, 240, 255, 0.12)"],
      [168, bandTop + 17, "rgba(168, 85, 247, 0.11)"],
      [204, bandTop, "rgba(0, 240, 255, 0.12)"],
      [418, bandTop + 15, "rgba(168, 85, 247, 0.11)"]
    ];
    for (let i = 0; i < topNodes.length; i++) {
      ctx.fillStyle = topNodes[i][2];
      ctx.beginPath();
      ctx.arc(topNodes[i][0], topNodes[i][1], 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mạch Tím dọc mép dưới (nối liền mạch tại x=0 và x=512)
    ctx.strokeStyle = "rgba(168, 85, 247, 0.10)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, bandBot);
    ctx.lineTo(96, bandBot);
    ctx.lineTo(108, bandBot - 9);
    ctx.lineTo(226, bandBot - 9);
    ctx.lineTo(238, bandBot);
    ctx.lineTo(368, bandBot);
    ctx.lineTo(380, bandBot - 8);
    ctx.lineTo(462, bandBot - 8);
    ctx.lineTo(474, bandBot);
    ctx.lineTo(tileW, bandBot);
    ctx.stroke();

    // Nhánh phụ cyan mép dưới
    ctx.strokeStyle = "rgba(0, 240, 255, 0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(140, bandBot - 9);
    ctx.lineTo(148, bandBot - 17);
    ctx.lineTo(194, bandBot - 17);
    ctx.moveTo(404, bandBot - 8);
    ctx.lineTo(412, bandBot - 15);
    ctx.lineTo(444, bandBot - 15);
    ctx.stroke();

    // Các nút hàn (nodes) mảnh mép dưới
    const botNodes = [
      [96, bandBot, "rgba(168, 85, 247, 0.12)"],
      [194, bandBot - 17, "rgba(0, 240, 255, 0.11)"],
      [238, bandBot, "rgba(168, 85, 247, 0.12)"],
      [444, bandBot - 15, "rgba(0, 240, 255, 0.11)"]
    ];
    for (let i = 0; i < botNodes.length; i++) {
      ctx.fillStyle = botNodes[i][2];
      ctx.beginPath();
      ctx.arc(botNodes[i][0], botNodes[i][1], 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // Vẽ cụm mũi tên tốc độ (>>>) mảnh, mờ hướng sang phải để tăng cảm giác di chuyển
  function drawSpeedChevrons(ctx, centerX, centerY, halfH, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const step = 11;
    const tip = Math.min(8, halfH * 0.85);
    for (let k = -1; k <= 1; k++) {
      const cx = centerX + k * step;
      ctx.beginPath();
      ctx.moveTo(cx - tip * 0.55, centerY - halfH);
      ctx.lineTo(cx + tip * 0.55, centerY);
      ctx.lineTo(cx - tip * 0.55, centerY + halfH);
      ctx.stroke();
    }
  }

  /**
   * Pre-render 1 tile mặt đường rộng 512px, cao bằng trackHeight vào OffscreenCanvas.
   * Chỉ vẽ lại khi khởi tạo, đổi size map (Nhỏ/Vừa/Lớn), đổi số làn hoặc resize màn hình.
   */
  function ensureTrackTileCache(trackHeight, laneCount, mapSize, dpr) {
    const h = Math.max(100, Math.round(trackHeight));
    const key = `${h}_${laneCount}_${mapSize}_${dpr}`;
    if (trackTileCache && cachedTrackKey === key) return trackTileCache;

    const tileW = TRACK_TILE_WIDTH;
    const curbH = CURB_HEIGHT;
    const roadTop = curbH;
    const roadBottom = h - curbH;
    const roadH = Math.max(40, roadBottom - roadTop);

    const { canvas, ctx } = makeOffscreen(tileW, h, dpr);

    // 1. Mặt nhựa tối màu #0F172A độ tương phản thấp để bot & badge ID nổi bật
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, roadTop, tileW, roadH);

    // Nhiễu hạt asphalt siêu nhẹ (dùng LCG cố định để đồng nhất mọi lần resize)
    let seed = 1337 + h * 17;
    const grainCount = Math.min(480, Math.round((tileW * roadH) / 420));
    for (let i = 0; i < grainCount; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const gx = seed % tileW;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const gy = roadTop + (seed % roadH);
      ctx.fillStyle = (i & 1) === 0 ? "rgba(30, 41, 59, 0.34)" : "rgba(7, 11, 20, 0.30)";
      ctx.fillRect(gx, gy, (i & 3) === 0 ? 2 : 1, 1);
    }

    // Vùng viền tối rất dịu sát 2 mép curb (phẳng 2D)
    ctx.fillStyle = "rgba(8, 12, 22, 0.32)";
    ctx.fillRect(0, roadTop, tileW, 5);
    ctx.fillRect(0, roadBottom - 5, tileW, 5);

    // 2. Đường mạch điện (circuit lines) mảnh, mờ màu cyan & tím dọc 2 mép đường
    drawEdgeCircuitLines(ctx, tileW, roadTop, roadBottom);

    // 3. Vạch chia làn ngang đứt nét mờ (opacity 0.15–0.20) chia đều theo roadHeight
    // Chu kỳ [16, 16] = 32px chia hết cho 512px -> ghép ngang hoàn toàn liền mạch
    if (laneCount > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.17)";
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

    // 4. Cụm mũi tên chỉ hướng tốc độ (>>>) màu cyan/tím mờ đặt thưa
    const laneH = roadH / Math.max(1, laneCount);
    const chevronHalfH = Math.max(4, Math.min(8.5, laneH * 0.22));
    const laneStep = laneCount >= 8 ? 3 : laneCount >= 5 ? 2 : 1;
    let slot = 0;
    for (let lane = 0; lane < laneCount; lane += laneStep) {
      const cy = Math.round(roadTop + (lane + 0.5) * laneH);
      const cx = slot % 2 === 0 ? 136 : 392;
      const color = slot % 2 === 0 ? "rgba(0, 240, 255, 0.11)" : "rgba(168, 85, 247, 0.11)";
      drawSpeedChevrons(ctx, cx, cy, chevronHalfH, color);
      slot++;
    }

    // 5. Viền đường đua (Curb) trên & dưới thẳng ngang 100%
    drawSeamlessCurb(ctx, tileW, 0, curbH, true);
    drawSeamlessCurb(ctx, tileW, h - curbH, curbH, false);

    cachedTrackKey = key;
    trackTileCache = { canvas, width: tileW, height: h };
    return trackTileCache;
  }

  // Pre-render vạch START thẳng đứng 90° (Cyan sáng + dải kẻ sọc mảnh)
  function ensureStartLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (startLineCache && cachedStartKey === key) return startLineCache;

    const w = 18;
    const anchorX = 9;
    const { canvas, ctx } = makeOffscreen(w, h, dpr);

    // Dải hắt sáng cyan phẳng (thay thế hoàn toàn shadowBlur)
    ctx.fillStyle = "rgba(0, 240, 255, 0.16)";
    ctx.fillRect(anchorX - 5, 0, 10, h);

    // Dải kẻ sọc mảnh ngay bên trái vạch chính
    const seg = 8;
    for (let y = 0; y < h; y += seg) {
      ctx.fillStyle = ((y / seg) & 1) === 0 ? "rgba(0, 240, 255, 0.72)" : "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(anchorX - 6, y, 3, Math.min(seg, h - y));
    }

    // Đường thẳng đứng 90° màu cyan sáng (#00F0FF)
    ctx.fillStyle = "#00F0FF";
    ctx.fillRect(anchorX - 1.5, 0, 3, h);

    cachedStartKey = key;
    startLineCache = { canvas, width: w, height: h, anchorX };
    return startLineCache;
  }

  // Pre-render vạch FINISH caro 24px dựng thẳng đứng 90° chuẩn xác tại tọa độ về đích
  function ensureFinishLineCache(roadHeight, dpr) {
    const h = Math.max(40, Math.round(roadHeight));
    const key = `${h}_${dpr}`;
    if (finishLineCache && cachedFinishKey === key) {
      return finishLineCache;
    }

    const sq = 8;
    const cols = 3; // 3 * 8 = 24px (nằm chuẩn trong 20px–24px)
    const w = sq * cols;
    const { canvas, ctx } = makeOffscreen(w, h, dpr);
    const rows = Math.ceil(h / sq);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const y = r * sq;
        const cellH = Math.min(sq, h - y);
        ctx.fillStyle = (r + c) % 2 === 0 ? "#E0F2FE" : "#0F172A";
        ctx.fillRect(c * sq, y, sq, cellH);
      }
    }

    // Viền sắc nét 90° ở đúng mép đón đích (x = 0) để không gây ảo giác lệch làn
    ctx.fillStyle = "#00F0FF";
    ctx.fillRect(0, 0, 1.5, h);
    ctx.fillStyle = "rgba(0, 240, 255, 0.35)";
    ctx.fillRect(w - 1, 0, 1, h);

    cachedFinishKey = key;
    finishLineCache = { canvas, width: w, height: h };
    return finishLineCache;
  }

  // Pre-render các biển báo mốc thế giới (START, 20%, 40%, 60%, 80%, FINISH) -> 0 fillText ở 60 FPS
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
    ctx.lineWidth = 1;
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
    markerBadgeCache.START = makeMarkerBadge("START", "#00F0FF", "rgba(0, 240, 255, 0.72)", "rgba(8, 13, 25, 0.90)", dpr);
    markerBadgeCache["20%"] = makeMarkerBadge("20%", "#CBD5E1", "rgba(0, 240, 255, 0.35)", "rgba(8, 13, 25, 0.84)", dpr);
    markerBadgeCache["40%"] = makeMarkerBadge("40%", "#CBD5E1", "rgba(0, 240, 255, 0.35)", "rgba(8, 13, 25, 0.84)", dpr);
    markerBadgeCache["60%"] = makeMarkerBadge("60% ⚡", "#FDA4AF", "rgba(236, 72, 153, 0.55)", "rgba(24, 10, 24, 0.88)", dpr);
    markerBadgeCache["80%"] = makeMarkerBadge("80% ⚡", "#FDA4AF", "rgba(236, 72, 153, 0.65)", "rgba(24, 10, 24, 0.88)", dpr);
    markerBadgeCache.FINISH = makeMarkerBadge("🏁 FINISH", "#FACC15", "rgba(250, 204, 21, 0.78)", "rgba(14, 16, 28, 0.92)", dpr);
  }

  // Pre-render ID Badge phía trên đầu bot (`idBadgePosition: "top"`)
  function renderBotBadge(bot, drawSize, dpr) {
    const fontSize = drawSize >= 48 ? 10 : 9;
    const font = `800 ${fontSize}px 'Segoe UI', system-ui, sans-serif`;

    // Đo kích thước chữ bằng canvas đo dùng chung (tránh cấp phát canvas thừa)
    const mCtx = getMeasureCtx();
    mCtx.font = font;
    const textW = Math.ceil(mCtx.measureText(bot.shortLabel).width);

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

    ensureIconCaches(cachedDpr);
    ensureShadowCache(drawSize, cachedDpr);
    ensureBoostTrailCache(drawSize, cachedDpr);
    ensureWheelSpinCache(drawSize, cachedDpr);
    ensureWheelDustCache(drawSize, cachedDpr);

    const rosterKey = `${bots.length}_${bots[0].id}_${bots[0].shortLabel}_${bots[bots.length - 1].id}_${bots[bots.length - 1].shortLabel}_${drawSize}_${cachedDpr}`;
    const needBadges = cachedBadgeRosterKey !== rosterKey || botBadgeCache.size !== bots.length;

    if (needBadges) {
      botBadgeCache.clear();
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        botBadgeCache.set(bot.id, renderBotBadge(bot, drawSize, cachedDpr));
      }
      cachedBadgeRosterKey = rosterKey;
    }

    if (SPRITE_STATE.ready) {
      if (botFallbackCache.size > 0) botFallbackCache.clear();
    } else if (needBadges || botFallbackCache.size !== bots.length) {
      botFallbackCache.clear();
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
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
    ensureMarkerBadges(dpr);
    return { width: viewWidth, height: viewHeight, dprChanged };
  }

  function getViewWidth() {
    return viewWidth;
  }

  function getTrackBounds(botCount) {
    const isCompact = viewHeight < 460 || viewWidth < 600;

    // 1. Vùng khán đài (Top Parallax): cố định từ y = 0 đến y = stadiumHeight (~100px–120px)
    let stadiumHeight;
    if (viewHeight >= 560) {
      stadiumHeight = 116;
    } else if (viewHeight >= 450) {
      stadiumHeight = Math.round(100 + ((viewHeight - 450) / 110) * 16);
    } else {
      stadiumHeight = Math.max(84, Math.min(100, Math.round(viewHeight * 0.24)));
    }

    const trackTop = stadiumHeight;
    const availBelow = Math.max(120, viewHeight - trackTop);

    // 2. Vùng đường đua (Track): co giãn theo 3 size Map (Nhỏ / Vừa / Lớn) và kích thước cửa sổ
    const profileMargin = isCompact
      ? (currentMapProfile.bottomMarginMobile || 22)
      : (currentMapProfile.bottomMarginDesktop || 34);

    let bottomMargin = profileMargin;
    if (!isCompact) {
      if (currentMapProfile.size === "small") {
        // Map Nhỏ (2–30 bot): gọn gàng vừa mắt trên màn hình lớn
        const smallScale = Math.min(1, Math.max(0, ((botCount || 10) - 2) / 28));
        const extraRatio = 0.26 - smallScale * 0.08;
        bottomMargin = Math.max(profileMargin, Math.round(availBelow * extraRatio));
      } else if (currentMapProfile.size === "medium") {
        // Map Vừa (31–100 bot): cân đối
        bottomMargin = Math.max(profileMargin, Math.round(availBelow * 0.08));
      } else {
        // Map Lớn (101–200 bot): mở rộng tối đa diện tích đường đua
        bottomMargin = profileMargin;
      }
    }

    // Đảm bảo luôn đủ chiều cao tối thiểu cho curb + bot + badge
    const minTrackHeight = Math.min(availBelow - 8, 148);
    const trackHeight = Math.max(minTrackHeight, Math.round(availBelow - bottomMargin));
    const trackBottom = trackTop + trackHeight;
    const curbHeight = CURB_HEIGHT;
    const roadTop = trackTop + curbHeight;
    const roadBottom = trackBottom - curbHeight;

    return {
      stadiumHeight,
      top: trackTop,
      bottom: trackBottom,
      height: trackHeight,
      curbHeight,
      roadTop,
      roadBottom,
      roadHeight: Math.max(40, roadBottom - roadTop)
    };
  }

  function resolveLaneCount(botCount) {
    const count = Math.max(2, botCount || 2);
    if (count <= 12) return count;
    if (viewHeight < 420) {
      return Math.max(4, Math.round((currentMapProfile.laneCount || 6) * 0.6));
    }
    return currentMapProfile.laneCount || 6;
  }

  function drawTrack(ctx, cameraX, trackLength, startOffsetX, botCount) {
    const bounds = getTrackBounds(botCount);
    const laneCount = resolveLaneCount(botCount);
    ensureMarkerBadges(cachedDpr);

    // =========================================================================
    // LỚP 1: KHÁN ĐÀI (TOP PARALLAX 0.25x) — y = 0 .. trackTop
    // =========================================================================
    const stadiumTile = ensureStadiumTileCache(bounds.stadiumHeight, cachedDpr);
    const sTileW = stadiumTile.width;
    const stadiumOffsetX = -(((cameraX * STADIUM_PARALLAX) % sTileW + sTileW) % sTileW);
    for (let x = Math.floor(stadiumOffsetX); x < viewWidth; x += sTileW) {
      ctx.drawImage(stadiumTile.canvas, x, 0, sTileW, bounds.stadiumHeight);
    }

    // =========================================================================
    // LỚP 2: TILE MẶT ĐƯỜNG 512px (OFFSCREEN CANVAS, CUỘN 1.0x THEO cameraX)
    // =========================================================================
    const trackTile = ensureTrackTileCache(bounds.height, laneCount, currentMapProfile.size, cachedDpr);
    const tTileW = trackTile.width;
    const trackOffsetX = -(((cameraX % tTileW) + tTileW) % tTileW);
    for (let x = Math.floor(trackOffsetX); x < viewWidth; x += tTileW) {
      ctx.drawImage(trackTile.canvas, x, bounds.top, tTileW, bounds.height);
    }

    // Dải nền tối phía dưới đường đua (nếu bottomMargin > 0)
    if (bounds.bottom < viewHeight) {
      const belowH = viewHeight - bounds.bottom;
      ctx.fillStyle = "#080C16";
      ctx.fillRect(0, bounds.bottom, viewWidth, belowH);
      ctx.fillStyle = "rgba(168, 85, 247, 0.14)";
      ctx.fillRect(0, bounds.bottom, viewWidth, 1);
    }

    // =========================================================================
    // LỚP 3: CÁC VẠCH MỐC THẾ GIỚI (THẲNG ĐỨNG 90° TUYỆT ĐỐI)
    // =========================================================================
    const labelY = Math.max(4, bounds.top - 18);

    // 3a. Mốc tiến độ 20%, 40%, 60%, 80%
    const markers = [
      { ratio: 0.2, key: "20%", danger: false },
      { ratio: 0.4, key: "40%", danger: false },
      { ratio: 0.6, key: "60%", danger: true },
      { ratio: 0.8, key: "80%", danger: true }
    ];

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const screenX = Math.round(startOffsetX + trackLength * m.ratio - cameraX);
      if (screenX < -50 || screenX > viewWidth + 50) continue;

      ctx.strokeStyle = m.danger ? "rgba(236, 72, 153, 0.26)" : "rgba(0, 240, 255, 0.16)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(screenX + 0.5, bounds.roadTop + 1);
      ctx.lineTo(screenX + 0.5, bounds.roadBottom - 1);
      ctx.stroke();
      ctx.setLineDash([]);

      const badge = markerBadgeCache[m.key];
      if (badge) {
        ctx.drawImage(badge.canvas, Math.round(screenX - badge.halfW), labelY, badge.width, badge.height);
      }
    }

    // 3b. Vạch START (Cyan sáng + kẻ sọc mảnh thẳng đứng 90°)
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

    // 3c. Vạch FINISH (Caro 24px dựng thẳng đứng 90° chuẩn xác tại tọa độ về đích)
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
    const renderCfg = SPRITE_STATE.config.render || DEFAULT_BOT_SPRITE_CONFIG.render;
    const badgePos = renderCfg.idBadgePosition || "top";
    const badgeH = drawSize >= 48 ? 19 : 18;

    // Khóa chặt vùng chạy của bot (kể cả số ID badge trên đầu và lốp/bóng đổ phía dưới)
    // nằm hoàn toàn bên trong [trackTop + curbHeight + padding, trackBottom - curbHeight - padding]
    const topSpriteReach = drawSize * (TIRE_BOTTOM_V - 0.34);
    const topBadgeReach = badgePos === "top" ? drawSize * (TIRE_BOTTOM_V - 0.34 - 0.14) + badgeH : 0;
    const botTopExtent = Math.ceil(Math.max(topSpriteReach, topBadgeReach));

    const bottomShadowReach = drawSize * 0.34 + Math.max(4, drawSize * 0.11);
    const bottomBadgeReach = badgePos === "bottom" ? drawSize * 0.34 + 2 + badgeH : 0;
    const botBottomExtent = Math.ceil(Math.max(bottomShadowReach, bottomBadgeReach));

    const topPadding = 6;
    const bottomPadding = 5;
    let minBotY = bounds.roadTop + botTopExtent + topPadding;
    let maxBotY = bounds.roadBottom - botBottomExtent - bottomPadding;

    // Fallback an toàn nếu màn hình cực thấp khiến khoảng trống âm
    if (maxBotY < minBotY) {
      const midY = (bounds.roadTop + bounds.roadBottom) * 0.5;
      minBotY = midY;
      maxBotY = midY;
    }

    const usableHeight = Math.max(0, maxBotY - minBotY);
    const minVisibleX = -drawSize * 2.2;
    const maxVisibleX = viewWidth + drawSize * 1.5;

    // 2 pass cố định (0 cấp phát mảng, 0 sort mỗi frame vì bots đã xếp sẵn theo laneRatio)
    // Pass 1: Bot DNF (broken) nằm lớp dưới
    for (let i = 0; i < botCount; i++) {
      const bot = bots[i];
      if (bot.status !== "dnf") continue;
      const screenX = state.startOffsetX + bot.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const rawY = minBotY + bot.laneRatio * usableHeight;
      const screenY = rawY < minBotY ? minBotY : rawY > maxBotY ? maxBotY : rawY;
      drawBot(ctx, bot, screenX, screenY, state.elapsedTime, radius, drawSize);
    }

    // Pass 2: Bot đang chạy / boost / stun / đã cán đích nằm lớp trên
    for (let i = 0; i < botCount; i++) {
      const bot = bots[i];
      if (bot.status === "dnf") continue;
      const screenX = state.startOffsetX + bot.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const rawY = minBotY + bot.laneRatio * usableHeight;
      const screenY = rawY < minBotY ? minBotY : rawY > maxBotY ? maxBotY : rawY;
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
