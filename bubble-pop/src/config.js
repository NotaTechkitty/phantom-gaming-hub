export const STORAGE_KEY = "outnumber_bubble_pop_v1";

// 10 Bright Random Bubble Palettes
export const BRIGHT_PALETTES = [
  { name: "Sky",        hi: "#e0f2fe", mid: "#7dd3fc", deep: "#0ea5e9", rim: "#0284c7", ink: "#082f49", dot: "#0ea5e9" },
  { name: "Mint",       hi: "#ccfbf1", mid: "#5eead4", deep: "#14b8a6", rim: "#0f766e", ink: "#042f2e", dot: "#14b8a6" },
  { name: "Coral",      hi: "#ffedd5", mid: "#fdba74", deep: "#fb923c", rim: "#ea580c", ink: "#431407", dot: "#fb923c" },
  { name: "Sunny",      hi: "#fef9c3", mid: "#fef08a", deep: "#facc15", rim: "#ca8a04", ink: "#422006", dot: "#eab308" },
  { name: "Rose",       hi: "#fce7f3", mid: "#f9a8d4", deep: "#f472b6", rim: "#db2777", ink: "#500724", dot: "#ec4899" },
  { name: "Lavender",   hi: "#ede9fe", mid: "#c4b5fd", deep: "#a78bfa", rim: "#7c3aed", ink: "#2e1065", dot: "#8b5cf6" },
  { name: "Lime",       hi: "#dcfce7", mid: "#86efac", deep: "#4ade80", rim: "#16a34a", ink: "#052e16", dot: "#22c55e" },
  { name: "Aqua",       hi: "#cffafe", mid: "#67e8f9", deep: "#22d3ee", rim: "#0891b2", ink: "#083344", dot: "#06b6d4" },
  { name: "Peach",      hi: "#ffe4e6", mid: "#fda4af", deep: "#fb7185", rim: "#e11d48", ink: "#4c0519", dot: "#f43f5e" },
  { name: "Periwinkle", hi: "#e0e7ff", mid: "#a5b4fc", deep: "#818cf8", rim: "#4f46e5", ink: "#1e1b4b", dot: "#6366f1" },
];

export const CLASSIC_PALETTE = BRIGHT_PALETTES[0];

export function getDefaultSettings(prevSettings = null, prefersReducedMotion = false) {
  return {
    batchMode: prevSettings?.batchMode ?? "smooth",
    batchMinPct: prevSettings?.batchMinPct ?? 20,
    batchMaxPct: prevSettings?.batchMaxPct ?? 50,
    rainbow: prevSettings?.rainbow ?? true,
    twoStage: prevSettings?.twoStage ?? true,
    confirmOver: prevSettings?.confirmOver ?? false,
    allowSingleOver: prevSettings?.allowSingleOver ?? false,
    ambientBubble: prevSettings?.ambientBubble ?? true,
    fxMode: prevSettings?.fxMode ?? "hybrid",
    tintSprite: prevSettings?.tintSprite ?? true,
    lowFx: prevSettings?.lowFx ?? prefersReducedMotion,
    soundOn: prevSettings?.soundOn ?? true,
    focusSurvivors: prevSettings?.focusSurvivors ?? true,
  };
}
