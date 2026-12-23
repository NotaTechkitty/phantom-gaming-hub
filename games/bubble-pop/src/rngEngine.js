import { BRIGHT_PALETTES } from "./config.js";

// Pure Crypto-Seeded PRNG & Fisher-Yates Shuffle (no DOM / localStorage access)

export function generateHexSeed() {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((n) => n.toString(16).toUpperCase().padStart(8, "0"))
    .join("");
}

export function cyrb128(str) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

export function createSeededUint32(seedStr) {
  let [a, b, c, d] = cyrb128(seedStr);
  return function nextUint32() {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
}

export function nextIntUnbiased(nextU32, min, max) {
  if (min >= max) return min;
  const range = max - min + 1;
  const limit = Math.floor(0x100000000 / range) * range;
  let val;
  do {
    val = nextU32();
  } while (val >= limit);
  return min + (val % range);
}

export function fisherYatesShuffle(arr, seedStr) {
  const copy = [...arr];
  const nextU32 = createSeededUint32(seedStr);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = nextIntUnbiased(nextU32, 0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function cryptoRandomInt(min, max) {
  if (min >= max) return min;
  const range = max - min + 1;
  const limit = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);
  let val;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return min + (val % range);
}

export function assignBrightColors(pool, colorSeed) {
  const map = {};
  const nextU32 = createSeededUint32(`color:${colorSeed}`);
  const n = BRIGHT_PALETTES.length;
  for (let i = 0; i < pool.length; i++) {
    let idx = nextIntUnbiased(nextU32, 0, n - 1);
    if (i > 0 && idx === map[pool[i - 1]]) {
      idx = (idx + 1 + nextIntUnbiased(nextU32, 0, n - 2)) % n;
    }
    map[pool[i]] = idx;
  }
  return map;
}
