// Pure Sprite Sheet Processor (no DOM UI updates inside)

export function createSpriteProcessor() {
  const spriteSheet = {
    ready: false,
    sourceLabel: "",
    sliceMethod: "",
    whiteKeyed: false,
    cellSize: 0,
    frames: [],
    tintCache: new Map(),
  };

  function clearSpriteSheet() {
    spriteSheet.ready = false;
    spriteSheet.sourceLabel = "";
    spriteSheet.sliceMethod = "";
    spriteSheet.whiteKeyed = false;
    spriteSheet.cellSize = 0;
    spriteSheet.frames = [];
    spriteSheet.tintCache.clear();
    return getStatus();
  }

  function getStatus() {
    return {
      ready: spriteSheet.ready,
      sourceLabel: spriteSheet.sourceLabel,
      sliceMethod: spriteSheet.sliceMethod,
      whiteKeyed: spriteSheet.whiteKeyed,
      cellSize: spriteSheet.cellSize,
      frames: spriteSheet.frames,
    };
  }

  function keyBorderWhiteBackground(imgData) {
    const { width: w, height: h, data } = imgData;
    const corners = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4,
    ];
    const looksOpaqueWhite = (idx) => {
      const r = data[idx], g = data[idx + 1], b = data[idx + 2], a = data[idx + 3];
      return a > 240 && r >= 244 && g >= 244 && b >= 244 && (Math.max(r, g, b) - Math.min(r, g, b)) <= 12;
    };
    if (!corners.every(looksOpaqueWhite)) return false;

    const isNearWhite = (pxIdx) => {
      const i = pxIdx * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a === 0) return false;
      return r >= 242 && g >= 242 && b >= 242 && (Math.max(r, g, b) - Math.min(r, g, b)) <= 14;
    };

    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;

    const tryPush = (px) => {
      if (!visited[px] && isNearWhite(px)) {
        visited[px] = 1;
        queue[tail++] = px;
      }
    };

    for (let x = 0; x < w; x++) {
      tryPush(x);
      tryPush((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      tryPush(y * w);
      tryPush(y * w + (w - 1));
    }

    while (head < tail) {
      const p = queue[head++];
      data[p * 4 + 3] = 0;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) tryPush(p - 1);
      if (x < w - 1) tryPush(p + 1);
      if (y > 0) tryPush(p - w);
      if (y < h - 1) tryPush(p + w);
    }

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        const i = p * 4;
        if (data[i + 3] > 0) {
          const adjZero =
            data[(p - 1) * 4 + 3] === 0 ||
            data[(p + 1) * 4 + 3] === 0 ||
            data[(p - w) * 4 + 3] === 0 ||
            data[(p + w) * 4 + 3] === 0;
          if (adjZero && data[i] >= 232 && data[i + 1] >= 232 && data[i + 2] >= 232) {
            data[i + 3] = Math.round(data[i + 3] * 0.45);
          }
        }
      }
    }
    return true;
  }

  function processSpriteSheetImage(img, sourceLabel, expectedFrames = 6) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (iw < 60 || ih < 20) {
      throw new Error("Image dimensions too small for a sprite sheet.");
    }

    const maxWorkW = 2400;
    const scale = iw > maxWorkW ? maxWorkW / iw : 1;
    const w = Math.max(60, Math.round(iw * scale));
    const h = Math.max(20, Math.round(ih * scale));

    const workCanvas = document.createElement("canvas");
    workCanvas.width = w;
    workCanvas.height = h;
    const wCtx = workCanvas.getContext("2d", { willReadFrequently: true });
    wCtx.drawImage(img, 0, 0, w, h);

    const imgData = wCtx.getImageData(0, 0, w, h);
    const whiteKeyed = keyBorderWhiteBackground(imgData);
    if (whiteKeyed) {
      wCtx.putImageData(imgData, 0, 0);
    }

    const data = imgData.data;
    const alphaThreshold = 14;
    const minSegWidth = Math.max(8, Math.floor(w * 0.012));

    const colHasInk = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        if (data[(y * w + x) * 4 + 3] > alphaThreshold) {
          colHasInk[x] = 1;
          break;
        }
      }
    }

    let segments = [];
    let inSeg = false;
    let segStart = 0;
    for (let x = 0; x < w; x++) {
      if (colHasInk[x] && !inSeg) {
        inSeg = true;
        segStart = x;
      } else if (!colHasInk[x] && inSeg) {
        inSeg = false;
        if (x - segStart >= minSegWidth) {
          segments.push({ x0: segStart, x1: x - 1 });
        }
      }
    }
    if (inSeg && w - segStart >= minSegWidth) {
      segments.push({ x0: segStart, x1: w - 1 });
    }

    while (segments.length > expectedFrames) {
      let bestIdx = 0;
      let minGap = Infinity;
      for (let i = 0; i < segments.length - 1; i++) {
        const gap = segments[i + 1].x0 - segments[i].x1;
        if (gap < minGap) {
          minGap = gap;
          bestIdx = i;
        }
      }
      segments.splice(bestIdx, 2, {
        x0: segments[bestIdx].x0,
        x1: segments[bestIdx + 1].x1,
      });
    }

    let sliceMethod = "Alpha Gaps";
    if (segments.length < 2) {
      segments = [];
      const fw = w / expectedFrames;
      for (let i = 0; i < expectedFrames; i++) {
        segments.push({
          x0: Math.floor(i * fw),
          x1: Math.min(w - 1, Math.floor((i + 1) * fw) - 1),
        });
      }
      sliceMethod = "Even 1×6 Fallback";
    } else if (segments.length !== expectedFrames) {
      sliceMethod = `Alpha Gaps (${segments.length} detected)`;
    }

    const boxes = segments.map((seg) => {
      let y0 = h, y1 = 0;
      for (let y = 0; y < h; y++) {
        for (let x = seg.x0; x <= seg.x1; x++) {
          if (data[(y * w + x) * 4 + 3] > alphaThreshold) {
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (y1 < y0) {
        return { x: seg.x0, y: 0, sw: Math.max(1, seg.x1 - seg.x0 + 1), sh: h };
      }
      return {
        x: seg.x0,
        y: y0,
        sw: Math.max(1, seg.x1 - seg.x0 + 1),
        sh: Math.max(1, y1 - y0 + 1),
      };
    });

    const maxDim = Math.max(...boxes.map((b) => Math.max(b.sw, b.sh)));
    const pad = Math.ceil(maxDim * 0.08);
    const cellSize = Math.min(256, Math.max(64, maxDim + pad * 2));
    const fitScale = (cellSize - 12) / maxDim;

    const frames = boxes.map((b) => {
      const fc = document.createElement("canvas");
      fc.width = cellSize;
      fc.height = cellSize;
      const fCtx = fc.getContext("2d");
      const dw = b.sw * fitScale;
      const dh = b.sh * fitScale;
      const dx = (cellSize - dw) / 2;
      const dy = (cellSize - dh) / 2;
      fCtx.drawImage(workCanvas, b.x, b.y, b.sw, b.sh, dx, dy, dw, dh);
      return fc;
    });

    spriteSheet.ready = true;
    spriteSheet.sourceLabel = sourceLabel;
    spriteSheet.sliceMethod = sliceMethod;
    spriteSheet.whiteKeyed = whiteKeyed;
    spriteSheet.cellSize = cellSize;
    spriteSheet.frames = frames;
    spriteSheet.tintCache.clear();

    return {
      ready: true,
      sourceLabel,
      frames,
      cellSize,
      sliceMethod,
      whiteKeyed,
    };
  }

  function getTintedSpriteFrame(frameIdx, tintKey, tintHex, isOver = false, shouldTint = true) {
    if (!spriteSheet.ready) return null;
    const clamped = Math.max(0, Math.min(spriteSheet.frames.length - 1, frameIdx));
    const rawFrame = spriteSheet.frames[clamped];
    if (!shouldTint || (tintKey === "Sky" && !isOver)) {
      return rawFrame;
    }
    const cacheKey = `${isOver ? "OVER" : tintKey}_${clamped}`;
    if (spriteSheet.tintCache.has(cacheKey)) {
      return spriteSheet.tintCache.get(cacheKey);
    }
    const sz = spriteSheet.cellSize;
    const tc = document.createElement("canvas");
    tc.width = sz;
    tc.height = sz;
    const tCtx = tc.getContext("2d");

    tCtx.globalCompositeOperation = "source-over";
    tCtx.drawImage(rawFrame, 0, 0);

    tCtx.globalCompositeOperation = isOver ? "source-atop" : "color";
    tCtx.globalAlpha = isOver ? 0.56 : 0.88;
    tCtx.fillStyle = tintHex;
    tCtx.fillRect(0, 0, sz, sz);

    tCtx.globalAlpha = 1;
    tCtx.globalCompositeOperation = "destination-in";
    tCtx.drawImage(rawFrame, 0, 0);

    spriteSheet.tintCache.set(cacheKey, tc);
    return tc;
  }

  return {
    getStatus,
    clearSpriteSheet,
    keyBorderWhiteBackground,
    processSpriteSheetImage,
    getTintedSpriteFrame,
  };
}
