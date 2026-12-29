import { formatCode, getBatchRange, getPaletteFor } from "./stateStore.js";
import { validateCustomX } from "./validators.js";

export function computeGridColumns(count) {
  if (count <= 1) return 1;
  if (count <= 225) return Math.ceil(Math.sqrt(count));
  // Cap at 15 rows maximum
  return Math.ceil(count / 15);
}

export function computeBubbleSizeAndGap(
  count,
  cols,
  stageEl,
  isWinners = false,
  isFullTier = false,
  viewportWidth = window.innerWidth,
  viewportHeight = window.innerHeight
) {
  const isMob = viewportWidth <= 720;
  const rows = Math.max(1, Math.ceil(count / cols));

  // Measure actual inner stage width; on mobile use viewport-derived height so shrinking grids don't trap availH
  const rawW = stageEl?.clientWidth ? stageEl.clientWidth - 12 : (isMob ? Math.max(280, viewportWidth - 58) : 870);
  const availW = Math.max(240, rawW);
  const availH = isMob
    ? Math.max(300, viewportHeight - 360)
    : (stageEl?.clientHeight ? stageEl.clientHeight - 12 : 450);

  let colGap;
  let rowGap;
  let padX;
  let padTop;
  let padBottom;

  if (isWinners && isFullTier) {
    // Reserve space above each row so floating crowns never clip or collide with the row above
    colGap = cols >= 10 ? (isMob ? 6 : 10) : (isMob ? 12 : 16);
    padX = isMob ? 20 : 36;
    padBottom = isMob ? 14 : 18;
    const crownFactor = 0.44;
    const maxW = (availW - padX - (cols - 1) * colGap) / cols;
    const maxH = (availH - padBottom) / (rows + Math.max(1, rows) * crownFactor);
    const minSize = isMob ? 17 : 20;
    const maxSize = isMob ? 84 : 112;
    const size = Math.max(minSize, Math.min(maxSize, Math.floor(Math.min(maxW, maxH))));
    rowGap = Math.max(isMob ? 14 : 18, Math.ceil(size * 0.42));
    padTop = Math.max(isMob ? 24 : 28, Math.ceil(size * 0.46));
    return { size, colGap, rowGap, padTop, padX: padX / 2, padBottom };
  }

  if (isWinners) {
    colGap = cols >= 10 ? (isMob ? 4 : 8) : (isMob ? 8 : 12);
    rowGap = cols >= 10 ? (isMob ? 8 : 12) : (isMob ? 12 : 16);
    padX = isMob ? 16 : 28;
    padTop = isMob ? 18 : 22;
    padBottom = isMob ? 14 : 18;
  } else {
    const baseGap = count > 100 ? (isMob ? 2 : 5) : count > 36 ? (isMob ? 4 : 7) : (isMob ? 6 : 10);
    colGap = baseGap;
    rowGap = baseGap;
    padX = isMob ? 10 : 20;
    padTop = isMob ? 14 : 18;
    padBottom = isMob ? 12 : 14;
  }

  const maxW = (availW - padX - (cols - 1) * colGap) / cols;
  const maxH = (availH - padTop - padBottom - (rows - 1) * rowGap) / rows;
  const rawSize = Math.floor(Math.min(maxW, maxH));
  const minSize = isMob ? 17 : 20;
  const maxSize = isMob ? 84 : 112;
  const size = Math.max(minSize, Math.min(maxSize, rawSize));

  return { size, colGap, rowGap, padTop, padX: padX / 2, padBottom };
}

const CROWN_SVG = `<svg class="winner-crown" viewBox="0 0 36 24" aria-hidden="true">
  <path d="M3 20 L6 7 L13 13 L18 3 L23 13 L30 7 L33 20 Z" fill="#FACC15" stroke="#92400E" stroke-width="2" stroke-linejoin="round"/>
  <rect x="4" y="19" width="28" height="3.5" rx="1.5" fill="#F59E0B" stroke="#92400E" stroke-width="1.5"/>
  <circle cx="18" cy="3.5" r="2" fill="#FEF08A" stroke="#92400E" stroke-width="1.2"/>
  <circle cx="6" cy="7" r="1.6" fill="#FEF08A" stroke="#92400E" stroke-width="1.1"/>
  <circle cx="30" cy="7" r="1.6" fill="#FEF08A" stroke="#92400E" stroke-width="1.1"/>
</svg>`;

function renderWinnerDecorations(node, codeText, isFullTier) {
  const key = `${codeText}:${isFullTier ? 1 : 0}`;
  if (node.dataset.winnerKey === key) return;
  node.dataset.winnerKey = key;
  const sparkleCount = isFullTier ? 4 : 2;
  let html = `<span class="winner-code-label">${codeText}</span>`;
  html += `<span class="heartbeat-ring" aria-hidden="true"></span>`;
  html += `<span class="heartbeat-wave" aria-hidden="true"></span>`;
  if (isFullTier) {
    html += `<span class="sunburst-rays" aria-hidden="true"></span>`;
    html += CROWN_SVG;
  }
  for (let i = 1; i <= sparkleCount; i++) {
    html += `<span class="winner-sparkle sp-${i}" aria-hidden="true"></span>`;
  }
  node.innerHTML = html;
}

export function createUIRenderer({ el, spriteProcessor, fxEngine, getState, getUiFlags }) {
  let renderedSignature = "";

  function updateSpriteUI() {
    const sprite = spriteProcessor.getStatus();
    if (sprite.ready) {
      const isDefault = sprite.sourceLabel === "./bubble_splash.webp";
      el.btnSpriteBadge.className = "sprite-status-btn ready";
      el.btnSpriteBadge.textContent = isDefault
        ? `✅ ${sprite.frames.length}F Default`
        : `✅ ${sprite.frames.length}F Custom`;
      el.btnClearSprite.style.display = isDefault ? "none" : "inline-flex";
      el.btnClearSprite.textContent = "✕ Reset Default";
      const bgTag = sprite.whiteKeyed ? " • White BG keyed" : " • Transparent";
      el.spriteMetaLine.innerHTML =
        `<strong>Ready:</strong> ${sprite.sourceLabel} — <strong>${sprite.frames.length} frames</strong> via <em>${sprite.sliceMethod}</em>${bgTag} • Cell: ${sprite.cellSize}×${sprite.cellSize}px`;
      el.spriteStripPreview.classList.remove("hidden-panel");
      el.spriteStripPreview.style.gridTemplateColumns = `repeat(${Math.max(1, sprite.frames.length)}, minmax(0, 1fr))`;
      el.spriteStripPreview.innerHTML = "";
      sprite.frames.forEach((fc, idx) => {
        const cell = document.createElement("div");
        cell.className = "sprite-frame-cell";
        const thumb = document.createElement("canvas");
        thumb.width = fc.width;
        thumb.height = fc.height;
        thumb.getContext("2d").drawImage(fc, 0, 0);
        const tag = document.createElement("span");
        tag.textContent = `F${idx + 1}`;
        cell.appendChild(thumb);
        cell.appendChild(tag);
        el.spriteStripPreview.appendChild(cell);
      });
    } else {
      el.btnSpriteBadge.className = "sprite-status-btn missing";
      el.btnSpriteBadge.textContent = "Fallback: Canvas 2D";
      el.btnClearSprite.style.display = "none";
      el.spriteMetaLine.innerHTML =
        `Status: No sprite sheet loaded (using <strong>procedural Canvas 2D fallback</strong>). Place <code>bubble_splash.webp</code> next to this HTML or click <strong>Import PNG/WebP</strong>.`;
      el.spriteStripPreview.classList.add("hidden-panel");
      el.spriteStripPreview.innerHTML = "";
    }
  }

  function applyBubbleNodeState(div, code, { state, aliveSet, recentSet, endedAtKOrBelow, isFullTier, lastSearchCode }) {
    const codeText = formatCode(state.pool, code);
    if (aliveSet.has(code)) {
      const p = getPaletteFor(state, code);
      div.className = "bubble alive" + (endedAtKOrBelow ? ` winner-glow ${isFullTier ? "winner-tier-full" : "winner-tier-compact"}` : "");
      div.style.setProperty("--b-hi", p.hi);
      div.style.setProperty("--b-mid", p.mid);
      div.style.setProperty("--b-deep", p.deep);
      div.style.setProperty("--b-rim", p.rim);
      div.style.setProperty("--b-ink", p.ink);
      div.title = `#${code} — Alive (${p.name})`;
      if (endedAtKOrBelow) {
        renderWinnerDecorations(div, codeText, isFullTier);
      } else if (div.dataset.winnerKey || div.firstElementChild || div.textContent !== codeText) {
        delete div.dataset.winnerKey;
        div.textContent = codeText;
      }
    } else {
      div.className = "bubble popped" + (recentSet.has(code) ? " recent" : "");
      const lastRound = state.history[state.history.length - 1] || null;
      div.title = recentSet.has(code) && lastRound
        ? `#${code} — Popped in Round ${lastRound.round}`
        : `#${code} — Popped`;
      if (div.dataset.winnerKey || div.firstElementChild || div.textContent !== codeText) {
        delete div.dataset.winnerKey;
        div.textContent = codeText;
      }
    }
    if (lastSearchCode === code) div.classList.add("search-hit");
  }

  // Optimization #4: Update existing DOM bubble classes in-place when pool & focus mode are unchanged
  function renderGrid({ forceRebuild = false } = {}) {
    const state = getState();
    const { lastSearchCode } = getUiFlags();
    const aliveSet = new Set(state.aliveList);
    const lastRound = state.history[state.history.length - 1] || null;
    const recentSet = new Set(lastRound ? lastRound.newlyRemoved : []);
    const isFocus = state.settings.focusSurvivors;
    const items = isFocus ? state.pool.filter((c) => aliveSet.has(c)) : state.pool;
    const cols = computeGridColumns(items.length);
    const endedAtKOrBelow = state.aliveList.length <= state.targetK;
    const isFullTier = isFocus || state.aliveList.length === 1;
    const { size: bubbleSize, colGap, rowGap, padTop, padX, padBottom } = computeBubbleSizeAndGap(
      items.length,
      cols,
      el.gridStageWrap,
      endedAtKOrBelow,
      isFullTier
    );

    el.bubblesGrid.style.gridTemplateColumns = `repeat(${cols}, auto)`;
    el.bubblesGrid.style.gap = `${rowGap}px ${colGap}px`;
    el.bubblesGrid.style.padding = `${padTop}px ${padX}px ${padBottom}px`;
    el.bubblesGrid.style.setProperty("--bubble-size", `${bubbleSize}px`);
    el.bubblesGrid.classList.toggle("focus-mode", isFocus);
    el.bubblesGrid.classList.toggle("compact-grid", items.length > 64);
    el.bubblesGrid.classList.toggle("has-winners", endedAtKOrBelow);

    const nextSignature = `${state.seed}:${isFocus ? "focus" : "full"}:${items.length}`;
    const canPatchInPlace =
      !forceRebuild &&
      !isFocus &&
      renderedSignature === nextSignature &&
      el.bubblesGrid.children.length === items.length;

    if (canPatchInPlace) {
      const children = el.bubblesGrid.children;
      for (let i = 0; i < items.length; i++) {
        const code = items[i];
        const div = children[i];
        applyBubbleNodeState(div, code, {
          state,
          aliveSet,
          recentSet,
          endedAtKOrBelow,
          isFullTier,
          lastSearchCode,
        });
      }
    } else {
      const frag = document.createDocumentFragment();
      for (const code of items) {
        const div = document.createElement("div");
        div.dataset.code = String(code);
        applyBubbleNodeState(div, code, {
          state,
          aliveSet,
          recentSet,
          endedAtKOrBelow,
          isFullTier,
          lastSearchCode,
        });
        frag.appendChild(div);
      }
      el.bubblesGrid.innerHTML = "";
      el.bubblesGrid.appendChild(frag);
      renderedSignature = nextSignature;
      if (isFocus) el.bubblesGrid.scrollTop = 0;
    }

    fxEngine.resizeFxCanvas();
  }

  function renderHeaderAndStats() {
    const state = getState();
    const { autoActive } = getUiFlags();
    const total = state.pool.length;
    const alive = state.aliveList.length;
    const safeCut = Math.max(0, alive - state.targetK);
    const maxCut = Math.max(0, alive - 1);

    const excludedCount = Array.isArray(state.excludedList) ? state.excludedList.length : 0;
    el.badgePool.textContent = state.poolMode === "range"
      ? (excludedCount > 0 ? `${state.min}–${state.max} (-${excludedCount})` : `${state.min}–${state.max}`)
      : `${total} codes`;
    el.badgeTarget.textContent = `TARGET K: ${state.targetK}`;

    if (alive < state.targetK) {
      el.badgeActual.textContent = `ACTUAL: ${alive} (-${state.targetK - alive})`;
      el.badgeActual.classList.remove("hidden-panel");
    } else {
      el.badgeActual.classList.add("hidden-panel");
    }

    el.pillAlive.textContent = `ALIVE: ${alive} / ${total}`;
    el.pillSafe.textContent = `SAFE CUT: ${safeCut}`;
    el.pillMax.textContent = `⏱ MAX CUT: ${maxCut}`;
    el.pillRound.textContent = `ROUND ${state.history.length}`;

    el.seedDisplay.textContent = state.seed;
    el.btnSound.textContent = state.settings.soundOn ? "🔊" : "🔇";
    el.btnShuffleColors.style.display = state.settings.rainbow ? "inline-flex" : "none";
    el.toggleFocus.checked = state.settings.focusSurvivors;
    document.body.classList.toggle("low-fx", Boolean(state.settings.lowFx));
    updateSpriteUI();

    el.btnAuto.classList.toggle("active-auto", Boolean(autoActive));
    el.btnAuto.textContent = autoActive ? "⏸ Stop Auto" : "▶ Auto";
    el.btnAuto.disabled = safeCut <= 0 && !autoActive;

    if (el.btnViewWinners) {
      el.btnViewWinners.classList.toggle("hidden-panel", alive > state.targetK);
    }
  }

  function updateCustomPreview(raw) {
    const state = getState();
    const { isAnimating } = getUiFlags();
    const previewEl = el.mobPreviewLine;
    const cutBtn = el.btnMobConfirmCut;
    const alive = state.aliveList.length;
    const maxCut = Math.max(0, alive - 1);

    cutBtn.classList.remove("is-exact", "is-over");
    previewEl.classList.remove("exact", "over", "error");

    if (maxCut <= 0) {
      cutBtn.disabled = true;
      cutBtn.textContent = "Ended";
      previewEl.textContent = "Final survivor reached — cannot pop further.";
      return;
    }

    if (String(raw ?? "").trim() === "") {
      cutBtn.disabled = true;
      cutBtn.textContent = "Confirm Cut";
      previewEl.textContent = `Positive integers only (1–${maxCut}). Safe cut: ${Math.max(0, alive - state.targetK)}.`;
      return;
    }

    const check = validateCustomX(raw, alive, state.targetK);
    if (!check.ok) {
      cutBtn.disabled = true;
      cutBtn.textContent = "Invalid";
      previewEl.classList.add("error");
      previewEl.textContent = `✕ ${check.reason}`;
      return;
    }

    cutBtn.disabled = isAnimating;
    if (check.hitsExactK) {
      cutBtn.classList.add("is-exact");
      cutBtn.textContent = `Confirm Cut ${check.x}`;
      previewEl.classList.add("exact");
      previewEl.textContent = `Pop ${check.x} → ${check.remaining} left (Target K=${state.targetK})`;
    } else {
      cutBtn.textContent = `Confirm Cut ${check.x}`;
      previewEl.textContent = `Preview: Pop ${check.x} → ${check.remaining} left • Max: ${check.maxCut}`;
    }
  }

  function renderControls() {
    const state = getState();
    const { isAnimating } = getUiFlags();
    const alive = state.aliveList.length;
    const safeCut = Math.max(0, alive - state.targetK);
    const maxCut = Math.max(0, alive - 1);
    const locked = isAnimating;

    const range = getBatchRange(state, alive, state.targetK);
    el.btnBatch.disabled = locked || safeCut <= 0;
    el.subBatch.textContent = range
      ? (range.minX === range.maxX ? `Pop X = ${range.minX}` : `Random X (${range.minX}–${range.maxX})`)
      : `Target K reached`;

    const canSingle = state.settings.allowSingleOver ? alive > 1 : safeCut > 0;
    el.btnSingle.disabled = locked || !canSingle;
    el.btnSingle.classList.toggle("over-enabled", state.settings.allowSingleOver && safeCut <= 0 && alive > 1);
    el.subSingle.textContent = safeCut <= 0 && state.settings.allowSingleOver && alive > 1 ? `Over-Cut X = 1` : `Cut X = 1`;

    el.subCustomBtn.textContent = maxCut > 0 ? `Max: ${maxCut}` : "Ended";
    el.btnOpenCustomModal.disabled = locked || maxCut <= 0;

    document.querySelectorAll("[data-mob-quick]").forEach((btn) => {
      btn.disabled = locked || Number(btn.dataset.mobQuick) > maxCut;
    });

    el.btnMobQuickToK.textContent = `To K: ${safeCut}`;
    el.btnMobQuickToK.disabled = locked || safeCut <= 0;

    el.mobCustomStats.textContent = `Alive: ${alive} • Safe Cut: ${safeCut} • Max Cut: ${maxCut}`;

    updateCustomPreview(el.mobCustomInput.value);
  }

  function renderHistory() {
    const state = getState();
    el.histCount.textContent = String(state.history.length);
    if (state.history.length === 0) {
      el.historyList.innerHTML = `<div style="font-size:0.8rem;font-weight:700;color:var(--ink-muted);padding:10px 0;text-align:center;">No rounds popped yet.</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    const reversed = [...state.history].reverse();
    for (const r of reversed) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history-row" + (r.cutsIntoK ? " is-over" : "");
      btn.dataset.round = String(r.round);
      const short = r.action === "batch" ? "B" : r.action === "single" ? "S" : "C";
      const overBadge = r.cutsIntoK ? `<span class="h-tag h-tag-OVER">OVER</span>` : "";
      btn.innerHTML = `
        <span>R${r.round} <span class="h-tag h-tag-${short}">[${short}]</span>${overBadge}</span>
        <span style="color:${r.cutsIntoK ? "#c2410c" : "var(--ink-soft)"};">-${r.cutCount} (${r.remainingCount} left)</span>
      `;
      frag.appendChild(btn);
    }
    el.historyList.innerHTML = "";
    el.historyList.appendChild(frag);
  }

  function renderPoppedList(onShowAllClick) {
    const state = getState();
    const { showAllPopped } = getUiFlags();
    const lastRound = state.history[state.history.length - 1] || null;
    const recentSet = new Set(lastRound ? lastRound.newlyRemoved : []);
    const allPopped = state.deck.slice(0, state.cursor);
    el.poppedCount.textContent = String(allPopped.length);

    if (allPopped.length === 0) {
      el.poppedTags.innerHTML = `<div style="font-size:0.8rem;font-weight:700;color:var(--ink-muted);padding:8px 0;width:100%;text-align:center;">All bubbles intact.</div>`;
      el.btnToggleShowAll.classList.add("hidden-panel");
      return;
    }

    const limit = 18;
    const sorted = [...allPopped].sort((a, b) => a - b);
    const visible = showAllPopped ? sorted : sorted.slice(0, limit);
    el.btnToggleShowAll.classList.toggle("hidden-panel", sorted.length <= limit);
    el.btnToggleShowAll.textContent = showAllPopped ? "Compact" : `Show all (${sorted.length})`;

    const frag = document.createDocumentFragment();
    for (const code of visible) {
      const pill = document.createElement("span");
      pill.className = "popped-pill" + (recentSet.has(code) ? " recent" : "");
      const p = getPaletteFor(state, code);
      const dot = document.createElement("span");
      dot.className = "mini-dot";
      dot.style.background = p.dot;
      pill.appendChild(dot);
      pill.appendChild(document.createTextNode(`#${formatCode(state.pool, code)}`));
      frag.appendChild(pill);
    }
    if (!showAllPopped && sorted.length > limit) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "popped-pill";
      more.style.cursor = "pointer";
      more.textContent = `+${sorted.length - limit} more`;
      if (onShowAllClick) more.addEventListener("click", onShowAllClick);
      frag.appendChild(more);
    }

    el.poppedTags.innerHTML = "";
    el.poppedTags.appendChild(frag);
  }

  function openRoundDetailModal(rec) {
    if (!rec) return;
    const state = getState();
    const actionName = rec.action === "batch" ? "BATCH DROP" : rec.action === "single" ? "SINGLE CUT" : "CUSTOM CUT";
    el.roundDetailTitle.textContent = rec.cutsIntoK
      ? `🌊 Round ${rec.round} • OVER-CUT TWIST (-${rec.cutCount})`
      : `🫧 Round ${rec.round} • ${actionName} (-${rec.cutCount})`;
    el.roundDetailSub.textContent = `${rec.remainingCount} surviving bubble${rec.remainingCount > 1 ? "s" : ""} left • Safe cut after round: ${Math.max(0, rec.remainingCount - state.targetK)}`;

    const makeChips = (codes, isOver = false) => {
      const wrap = document.createElement("div");
      wrap.className = "detail-pills";
      codes.forEach((c, idx) => {
        const chip = document.createElement("span");
        chip.className = "detail-bubble-chip";
        const p = getPaletteFor(state, c);
        chip.style.background = isOver
          ? "linear-gradient(145deg, #fed7aa, #fb923c)"
          : `radial-gradient(circle at 30% 25%, #fff, ${p.mid} 60%, ${p.deep})`;
        chip.style.color = isOver ? "#431407" : p.ink;
        chip.style.animationDelay = `${Math.min(idx * 18, 360)}ms`;
        chip.textContent = formatCode(state.pool, c);
        wrap.appendChild(chip);
      });
      return wrap;
    };

    el.roundDetailBody.innerHTML = "";
    if (rec.cutsIntoK && rec.stage1Removed.length > 0 && rec.stage2Removed.length > 0) {
      const l1 = document.createElement("div");
      l1.className = "detail-group-label";
      l1.textContent = `Stage 1 — To Target K (${rec.stage1Removed.length})`;
      el.roundDetailBody.appendChild(l1);
      el.roundDetailBody.appendChild(makeChips(rec.stage1Removed, false));

      const l2 = document.createElement("div");
      l2.className = "detail-group-label danger";
      l2.style.marginTop = "8px";
      l2.textContent = `Stage 2 — Surprise Over-Cut into K (${rec.stage2Removed.length})`;
      el.roundDetailBody.appendChild(l2);
      el.roundDetailBody.appendChild(makeChips(rec.stage2Removed, true));
    } else {
      el.roundDetailBody.appendChild(makeChips(rec.newlyRemoved, rec.cutsIntoK));
    }
    el.roundDetailModal.classList.add("open");
  }

  function openWinnersModal() {
    const state = getState();
    const alive = state.aliveList;
    el.winnersModalTitle.textContent = alive.length === 1
      ? `👑 Ultimate Survivor (#${formatCode(state.pool, alive[0])})`
      : alive.length < state.targetK
        ? `🏆 ${alive.length} Final Winners (< K=${state.targetK})`
        : `🏆 ${alive.length} Surviving Winners`;
    el.winnersModalSub.textContent = `Seed: ${state.seed} • Target K=${state.targetK} • Actual: ${alive.length}`;

    const frag = document.createDocumentFragment();
    [...alive].sort((a, b) => a - b).forEach((code) => {
      const chip = document.createElement("span");
      chip.className = "detail-bubble-chip winner-glow winner-tier-full";
      const p = getPaletteFor(state, code);
      chip.style.width = "54px";
      chip.style.height = "54px";
      chip.style.fontSize = "0.98rem";
      chip.style.background = `radial-gradient(circle at 30% 25%, #fff, ${p.mid} 60%, ${p.deep})`;
      chip.style.color = p.ink;
      renderWinnerDecorations(chip, formatCode(state.pool, code), true);
      frag.appendChild(chip);
    });
    el.winnersListContainer.innerHTML = "";
    el.winnersListContainer.appendChild(frag);
    el.winnersModal.classList.add("open");
  }

  function renderAll({ forceRebuildGrid = false, onShowAllClick } = {}) {
    renderHeaderAndStats();
    renderGrid({ forceRebuild: forceRebuildGrid });
    renderControls();
    renderHistory();
    renderPoppedList(onShowAllClick);
  }

  return {
    updateSpriteUI,
    renderGrid,
    renderHeaderAndStats,
    updateCustomPreview,
    renderControls,
    renderHistory,
    renderPoppedList,
    openRoundDetailModal,
    openWinnersModal,
    renderAll,
  };
}
