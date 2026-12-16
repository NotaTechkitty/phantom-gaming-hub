/**
 * Bot Racing Renderer & Offscreen Cache + Sprite Hook
 * - Pre-render từng bot (normal / boost / dnf), icon sự kiện và vạch đích caro
 *   vào Offscreen Canvas để vòng lặp 60 FPS chỉ dùng drawImage() siêu nhẹ.
 * - Tách sẵn hàm `drawBot()` & `SPRITE_CONFIG` cho Sprite Sheet 4 khung hình (6–8 FPS).
 */

const BotRenderer = (function () {
  // Cấu hình Sprite Hook chờ sẵn (để null -> dùng Offscreen Canvas cache tự vẽ)
  const SPRITE_CONFIG = {
    image: null,        // HTMLImageElement khi nạp sprite sheet 4 frame
    frames: 4,
    fps: 7,             // 6–8 FPS
    frameWidth: 48,
    frameHeight: 48
  };

  // Offscreen Caches
  const botSpriteCache = new Map(); // bot.id -> { normal, boost, dnf, halfW, halfH }
  const iconCache = {};             // "⚡" | "💫" | "🪨" -> HTMLCanvasElement
  let finishLineCache = null;       // HTMLCanvasElement
  let cachedFinishHeight = 0;
  let cachedRadius = 0;
  let cachedDpr = 1;

  // Viewport Metrics (chỉ cập nhật khi resize, không gọi getBoundingClientRect mỗi frame)
  let viewWidth = 800;
  let viewHeight = 450;
  let hudTopInset = 92;

  function makeOffscreen(w, h, dpr) {
    const c = document.createElement("canvas");
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(h * dpr);
    const cctx = c.getContext("2d");
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { canvas: c, ctx: cctx };
  }

  function ensureIconCaches(dpr) {
    if (iconCache["⚡"] && cachedDpr === dpr) return;
    const icons = ["⚡", "💫", "🪨"];
    const size = 28;
    for (let i = 0; i < icons.length; i++) {
      const symbol = icons[i];
      const { canvas, ctx } = makeOffscreen(size, size, dpr);
      ctx.font = "18px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(symbol, size / 2, size / 2 + 1);
      iconCache[symbol] = { canvas, size };
    }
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

  function renderBotVariant(bot, radius, dpr, variant) {
    const w = radius * 2.25;
    const h = radius * 1.65;
    const pad = variant === "boost" ? 12 : 6;
    const cw = Math.ceil(w + pad * 2);
    const ch = Math.ceil(h + pad * 2);
    const cx = cw / 2;
    const cy = ch / 2;

    const { canvas, ctx } = makeOffscreen(cw, ch, dpr);

    if (variant === "dnf") {
      ctx.globalAlpha = 0.42;
    }

    if (variant === "boost") {
      ctx.shadowColor = "#00F0FF";
      ctx.shadowBlur = 10;
    }

    // Thân viên nang bo tròn
    ctx.fillStyle = bot.color;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.46);
    ctx.fill();

    // Highlight phía trên
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
    ctx.beginPath();
    ctx.roundRect(cx - w * 0.36, cy - h * 0.38, w * 0.72, h * 0.26, h * 0.2);
    ctx.fill();

    // Viền thân bot
    ctx.strokeStyle = variant === "boost" ? "#FFFFFF" : "rgba(255, 255, 255, 0.58)";
    ctx.lineWidth = variant === "boost" ? 2 : 1.25;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.46);
    ctx.stroke();

    // Nhãn ID ở giữa
    const fontSize = Math.max(9, Math.min(12, Math.floor(radius * 0.88)));
    ctx.font = `800 ${fontSize}px 'Segoe UI', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#0B0F19";
    ctx.fillText(bot.shortLabel, cx + 0.6, cy + 0.8);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(bot.shortLabel, cx, cy);

    // Dấu X đỏ cho DNF
    if (variant === "dnf") {
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = "#F43F5E";
      ctx.lineWidth = 2.3;
      const s = radius * 0.56;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s);
      ctx.lineTo(cx + s, cy + s);
      ctx.moveTo(cx + s, cy - s);
      ctx.lineTo(cx - s, cy + s);
      ctx.stroke();
    }

    return { canvas, width: cw, height: ch, halfW: cw / 2, halfH: ch / 2 };
  }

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

  function buildBotCaches(bots) {
    if (!bots || bots.length === 0) return;
    const radius = computeBotRadius(bots.length);
    cachedRadius = radius;
    botSpriteCache.clear();
    ensureIconCaches(cachedDpr);

    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i];
      botSpriteCache.set(bot.id, {
        normal: renderBotVariant(bot, radius, cachedDpr, "normal"),
        boost: renderBotVariant(bot, radius, cachedDpr, "boost"),
        dnf: renderBotVariant(bot, radius, cachedDpr, "dnf")
      });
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

    // Tự động tính lề trên đường đua theo chiều cao thực tế của HUD trên mobile/desktop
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
    const maxAvailHeight = Math.max(110, viewHeight - availTop - minBottomMargin);

    const count = Math.max(2, botCount || 2);
    let desiredHeight;
    if (count <= 10) {
      // Ít bot (2–10): độ rộng đường đua gọn gàng, căn giữa để các bot bám sát so kè
      desiredHeight = 96 + count * 36;
    } else if (count <= 30) {
      // Map Nhỏ (11–30 bot): mở rộng dần 58% -> 78% chiều cao khả dụng
      const t = (count - 10) / 20;
      desiredHeight = Math.max(360, maxAvailHeight * (0.58 + t * 0.2));
    } else if (count <= 100) {
      // Map Vừa (31–100 bot): 78% -> 94% chiều cao khả dụng
      const t = (count - 30) / 70;
      desiredHeight = maxAvailHeight * (0.78 + t * 0.16);
    } else {
      // Map Lớn (101–200 bot): tận dụng 100% chiều cao khả dụng
      desiredHeight = maxAvailHeight;
    }

    const trackHeight = Math.round(Math.max(120, Math.min(maxAvailHeight, desiredHeight)));
    const top = Math.round(availTop + (maxAvailHeight - trackHeight) / 2);
    const bottom = top + trackHeight;
    return { top, bottom, height: trackHeight };
  }

  function drawTrack(ctx, cameraX, trackLength, startOffsetX, botCount) {
    // Nền sân vận động tối (solid + dải nền đường đua, không tạo shadowBlur nặng mỗi frame)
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

    // Các làn chạy ngang: khi <= 12 bot chia đúng mỗi bot 1 làn; đông hơn thì theo cỡ Map
    const count = Math.max(2, botCount || 2);
    const laneCount = count <= 12
      ? count
      : (viewHeight < 420
        ? Math.max(4, Math.round(currentMapProfile.laneCount * 0.6))
        : currentMapProfile.laneCount);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
    ctx.lineWidth = 1;
    ctx.setLineDash([16, 18]);
    ctx.lineDashOffset = cameraX * 0.9;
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

    // Vạch đích kẻ caro (vẽ 1 lần từ Offscreen Cache!)
    const finishScreenX = startOffsetX + trackLength - cameraX;
    if (finishScreenX > -50 && finishScreenX < viewWidth + 50) {
      const finishSprite = ensureFinishLineCache(bounds.height, cachedDpr);
      ctx.drawImage(
        finishSprite.canvas,
        finishScreenX,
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

  /**
   * SPRITE HOOK: Hàm vẽ từng bot tách biệt.
   * - Nếu đã có SPRITE_CONFIG.image -> vẽ Sprite Sheet 4 khung hình ở 6–8 FPS.
   * - Mặc định -> vẽ từ Offscreen Canvas cache bằng 1 lệnh drawImage() cực nhanh.
   */
  function drawBot(ctx, bot, screenX, screenY, elapsedTime, radius) {
    const isDNF = bot.status === "dnf";
    const isBoost = bot.boostTimer > 0 && !isDNF;
    const isStun = bot.stunTimer > 0 && !isDNF;
    const isMoving = bot.vx > 8 && !isDNF && !isStun;

    const bounce = isMoving ? Math.abs(Math.sin(elapsedTime * 15 + bot.animOffset)) * -3.2 : 0;
    const wobble = isStun ? Math.sin(elapsedTime * 35) * 2.2 : 0;

    const x = screenX + wobble;
    const y = screenY + bounce;

    // Vệt tia sáng nhẹ khi Boost
    if (isBoost) {
      const trailLen = radius * 2.4;
      ctx.fillStyle = "rgba(0, 240, 255, 0.34)";
      ctx.fillRect(x - trailLen, y - radius * 0.5, trailLen, radius);
      ctx.strokeStyle = "#E0F2FE";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - trailLen * 0.9, y - 2);
      ctx.lineTo(x - trailLen * 0.55, y + 2);
      ctx.lineTo(x - trailLen * 0.25, y - 3);
      ctx.stroke();
    }

    // Bóng đổ gầm nhẹ
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.beginPath();
    ctx.ellipse(screenX, screenY + radius * 0.82, radius * 0.88, radius * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // 1. Sprite Sheet 4 khung hình (khi Boss cung cấp ảnh sprite sau này)
    if (SPRITE_CONFIG.image && SPRITE_CONFIG.image.complete) {
      const frame = isMoving
        ? Math.floor(elapsedTime * SPRITE_CONFIG.fps + bot.animOffset) % SPRITE_CONFIG.frames
        : 0;
      const drawSize = radius * 2.4;
      if (isDNF) ctx.globalAlpha = 0.45;
      ctx.drawImage(
        SPRITE_CONFIG.image,
        frame * SPRITE_CONFIG.frameWidth,
        0,
        SPRITE_CONFIG.frameWidth,
        SPRITE_CONFIG.frameHeight,
        x - drawSize / 2,
        y - drawSize / 2,
        drawSize,
        drawSize
      );
      if (isDNF) ctx.globalAlpha = 1;
    } else {
      // 2. Vẽ từ Offscreen Canvas cache (0 roundRect, 0 fillText, 0 shadowBlur trong 60 FPS)
      const cached = botSpriteCache.get(bot.id);
      if (cached) {
        const sprite = isDNF ? cached.dnf : isBoost ? cached.boost : cached.normal;
        ctx.drawImage(
          sprite.canvas,
          x - sprite.halfW,
          y - sprite.halfH,
          sprite.width,
          sprite.height
        );
      }
    }

    // Icon sự kiện từ Offscreen Cache (không gọi fillText emoji mỗi frame)
    const iconKey = isDNF ? "🪨" : isStun ? "💫" : isBoost ? "⚡" : null;
    if (iconKey && iconCache[iconKey]) {
      const icon = iconCache[iconKey];
      const floatY = Math.sin(elapsedTime * 10 + bot.animOffset) * 2.2;
      ctx.drawImage(
        icon.canvas,
        x - icon.size / 2,
        y - radius - icon.size * 0.82 + floatY,
        icon.size,
        icon.size
      );
    }
  }

  function renderFrame(ctx, state) {
    const bots = state.bots;
    const botCount = bots ? bots.length : 0;
    const bounds = drawTrack(ctx, state.cameraX, state.trackLength, state.startOffsetX, botCount);
    if (!bots || botCount === 0) return;

    const radius = cachedRadius || computeBotRadius(botCount);
    const useExactLaneCenter = botCount <= 12;
    const padY = radius + 6;
    const usableHeight = Math.max(36, bounds.height - padY * 2);
    const minVisibleX = -radius * 3;
    const maxVisibleX = viewWidth + radius * 3;

    // 2 pass cố định (0 cấp phát mảng, 0 sort mỗi frame vì bots đã xếp sẵn theo laneRatio)
    // Pass 1: Bot DNF nằm dưới
    for (let i = 0; i < botCount; i++) {
      const bot = bots[i];
      if (bot.status !== "dnf") continue;
      const screenX = state.startOffsetX + bot.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const screenY = useExactLaneCenter
        ? bounds.top + bot.laneRatio * bounds.height
        : bounds.top + padY + bot.laneRatio * usableHeight;
      drawBot(ctx, bot, screenX, screenY, state.elapsedTime, radius);
    }

    // Pass 2: Bot đang chạy / đã cán đích nằm trên
    for (let i = 0; i < botCount; i++) {
      const bot = bots[i];
      if (bot.status === "dnf") continue;
      const screenX = state.startOffsetX + bot.x - state.cameraX;
      if (screenX < minVisibleX || screenX > maxVisibleX) continue;
      const screenY = useExactLaneCenter
        ? bounds.top + bot.laneRatio * bounds.height
        : bounds.top + padY + bot.laneRatio * usableHeight;
      drawBot(ctx, bot, screenX, screenY, state.elapsedTime, radius);
    }
  }

  return {
    SPRITE_CONFIG,
    setMapProfile,
    syncViewport,
    getViewWidth,
    buildBotCaches,
    drawBot,
    renderFrame
  };
})();
