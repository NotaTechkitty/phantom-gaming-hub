// Pure positive integer validation & setup payload validation

export function parsePositiveInt(
  raw,
  { min = 1, max = Number.MAX_SAFE_INTEGER, allowLeadingZeros = true, label = "Value" } = {}
) {
  const str = String(raw ?? "").trim();
  if (str === "") return { ok: false, reason: `${label} is required.` };
  const pattern = allowLeadingZeros ? /^\d+$/ : /^[1-9]\d*$/;
  if (!pattern.test(str)) {
    return { ok: false, reason: `${label} must be a positive whole number (digits 0–9 only).` };
  }
  const value = Number(str);
  if (!Number.isSafeInteger(value) || value < 1) {
    return { ok: false, reason: `${label} must be a positive integer (≥ 1).` };
  }
  if (value < min) return { ok: false, reason: `${label} must be at least ${min}.` };
  if (value > max) return { ok: false, reason: `${label} cannot exceed ${max}.` };
  return { ok: true, value };
}

export function attachPositiveIntInput(inputEl, onBadInput) {
  const allowed = new Set([
    "Backspace", "Delete", "Tab", "Escape", "Enter",
    "ArrowLeft", "ArrowRight", "Home", "End",
  ]);

  inputEl.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || allowed.has(e.key)) return;
    if (e.key.length === 1 && !/^\d$/.test(e.key)) {
      e.preventDefault();
      if (onBadInput) onBadInput("Only positive whole numbers (digits 0–9) are allowed.");
    }
  });

  inputEl.addEventListener("paste", (e) => {
    const text = (e.clipboardData?.getData("text") ?? "").trim();
    if (!/^\d+$/.test(text)) {
      e.preventDefault();
      if (onBadInput) onBadInput("Paste blocked: digits 0–9 only (no -, +, ., e).");
      return;
    }
    e.preventDefault();
    const start = inputEl.selectionStart ?? inputEl.value.length;
    const end = inputEl.selectionEnd ?? inputEl.value.length;
    inputEl.setRangeText(text, start, end, "end");
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
  });

  inputEl.addEventListener("input", (e) => {
    if (e.isComposing) return;
    const clean = inputEl.value.replace(/\D+/g, "");
    if (clean !== inputEl.value) inputEl.value = clean;
  });
}

export function attachPositiveIntListInput(inputEl, onBadInput) {
  const allowed = new Set([
    "Backspace", "Delete", "Tab", "Escape", "Enter",
    "ArrowLeft", "ArrowRight", "Home", "End",
    " ", ",", ";",
  ]);

  inputEl.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || allowed.has(e.key)) return;
    if (e.key.length === 1 && !/^[\d\s,;]$/.test(e.key)) {
      e.preventDefault();
      if (onBadInput) onBadInput("Only positive integers and separators (space, comma) are allowed.");
    }
  });

  inputEl.addEventListener("paste", (e) => {
    const text = (e.clipboardData?.getData("text") ?? "").trim();
    if (text && !/^[\d\s,;]+$/.test(text)) {
      e.preventDefault();
      if (onBadInput) onBadInput("Paste blocked: digits 0–9 and separators only.");
    }
  });
}

export function parseExcludeList(raw) {
  const str = String(raw ?? "").trim();
  if (!str) return { ok: true, set: new Set() };
  const tokens = str
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const bad = [];
  const set = new Set();
  for (const tok of tokens) {
    const p = parsePositiveInt(tok, { label: `Exclude "${tok}"` });
    if (!p.ok) bad.push(tok);
    else set.add(p.value);
  }
  if (bad.length > 0) {
    return {
      ok: false,
      reason: `Invalid excluded entries (positive integers only): ${bad.slice(0, 6).join(", ")}`,
    };
  }
  return { ok: true, set };
}

export function validateCustomX(rawInput, aliveCount, targetK) {
  if (aliveCount <= 1) {
    return { ok: false, reason: "Only 1 bubble left. Cannot pop further." };
  }
  const safeCut = Math.max(0, aliveCount - targetK);
  const maxCut = aliveCount - 1;
  const parsed = parsePositiveInt(rawInput, { min: 1, max: maxCut, label: "Custom X" });
  if (!parsed.ok) return parsed;

  const x = parsed.value;
  const remaining = aliveCount - x;
  const cutsIntoK = remaining < targetK;
  return {
    ok: true,
    x,
    safeCut,
    maxCut,
    remaining,
    hitsExactK: remaining === targetK,
    cutsIntoK,
    overCutBy: cutsIntoK ? targetK - remaining : 0,
    stage1Count: cutsIntoK ? safeCut : x,
    stage2Count: cutsIntoK ? x - safeCut : 0,
  };
}

export function validateSetupPayload({
  gameStarted,
  poolMode,
  minRaw,
  maxRaw,
  listRaw,
  excludeRaw = "",
  targetKRaw,
  customSeedRaw,
  batchMode,
  minPctRaw,
  maxPctRaw,
  prevBatchMinPct = 20,
  prevBatchMaxPct = 50,
}) {
  let minPct = prevBatchMinPct;
  let maxPct = prevBatchMaxPct;
  if (batchMode === "smooth") {
    const r1 = parsePositiveInt(minPctRaw, { min: 1, max: 100, label: "Min %" });
    if (!r1.ok) return { ok: false, reason: r1.reason };
    const r2 = parsePositiveInt(maxPctRaw, { min: r1.value, max: 100, label: "Max %" });
    if (!r2.ok) return { ok: false, reason: r2.reason };
    minPct = r1.value;
    maxPct = r2.value;
  }

  if (gameStarted) {
    return {
      ok: true,
      value: {
        batchMode,
        minPct,
        maxPct,
      },
    };
  }

  let pool = [];
  let min = 1;
  let max = 100;

  if (poolMode === "range") {
    const minRes = parsePositiveInt(minRaw, { label: "Min number" });
    if (!minRes.ok) return { ok: false, reason: minRes.reason };
    const maxRes = parsePositiveInt(maxRaw, { label: "Max number" });
    if (!maxRes.ok) return { ok: false, reason: maxRes.reason };
    if (minRes.value >= maxRes.value) {
      return { ok: false, reason: "Min must be smaller than Max (need at least 2 numbers)." };
    }
    if (maxRes.value - minRes.value + 1 > 500) {
      return { ok: false, reason: "Max pool size supported smoothly is 500 bubbles." };
    }
    min = minRes.value;
    max = maxRes.value;
    pool = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  } else {
    const tokens = String(listRaw ?? "")
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) {
      return { ok: false, reason: "Enter at least 2 positive integers." };
    }
    const bad = [];
    const seen = new Set();
    for (const tok of tokens) {
      const p = parsePositiveInt(tok, { label: `Code "${tok}"` });
      if (!p.ok) bad.push(tok);
      else seen.add(p.value);
    }
    if (bad.length > 0) {
      return { ok: false, reason: `Invalid entries (positive integers only): ${bad.slice(0, 6).join(", ")}` };
    }
    pool = [...seen];
    if (pool.length < 2) {
      return { ok: false, reason: "Need at least 2 unique positive integers." };
    }
    if (pool.length > 500) {
      return { ok: false, reason: "Max pool size supported smoothly is 500 bubbles." };
    }
    min = Math.min(...pool);
    max = Math.max(...pool);
  }

  const excludeRes = parseExcludeList(excludeRaw);
  if (!excludeRes.ok) return { ok: false, reason: excludeRes.reason };

  const baseSet = new Set(pool);
  const excludedList = pool.filter((n) => excludeRes.set.has(n));
  const activePool = pool.filter((n) => !excludeRes.set.has(n));
  const notInPool = [...excludeRes.set].filter((n) => !baseSet.has(n));

  if (notInPool.length > 0) {
    return {
      ok: false,
      reason: `Excluded number(s) not in current pool: ${notInPool.slice(0, 6).join(", ")}`,
    };
  }
  if (activePool.length < 2) {
    return { ok: false, reason: "At least 2 participating numbers must remain after exclusions." };
  }

  const kRes = parsePositiveInt(targetKRaw, { min: 1, max: activePool.length - 1, label: "Target K" });
  if (!kRes.ok) return { ok: false, reason: kRes.reason };

  return {
    ok: true,
    value: {
      poolMode,
      min,
      max,
      pool: activePool,
      excludedList,
      targetK: kRes.value,
      customSeed: String(customSeedRaw ?? ""),
      batchMode,
      minPct,
      maxPct,
    },
  };
}
