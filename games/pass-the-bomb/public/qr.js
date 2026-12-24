// Compact pure-JS QR Code SVG generator (Byte mode, ECC-L, Versions 1-4)
// Supports URLs up to 78 bytes cleanly without external CDN dependencies.
(function (global) {
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // ECC-L single-block parameters for versions 1..4
  const VERSIONS = [
    null,
    { size: 21, dataCw: 19, ecCw: 7, maxBytes: 17, align: [] },
    { size: 25, dataCw: 34, ecCw: 10, maxBytes: 32, align: [6, 18] },
    { size: 29, dataCw: 55, ecCw: 15, maxBytes: 53, align: [6, 22] },
    { size: 33, dataCw: 80, ecCw: 20, maxBytes: 78, align: [6, 26] },
  ];

  // Precomputed format info strings (ECC-L = 01, mask 0..7)
  const FORMAT_L = [
    0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
  ];

  function encodeData(text) {
    const bytes = new TextEncoder().encode(text);
    let ver = 1;
    while (ver <= 4 && bytes.length > VERSIONS[ver].maxBytes) ver++;
    if (ver > 4) {
      throw new Error("URL too long for compact QR encoder");
    }
    const spec = VERSIONS[ver];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxDataBits = spec.dataCw * 8;
    const term = Math.min(4, maxDataBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }
    const pads = [0xec, 0x11];
    let p = 0;
    while (codewords.length < spec.dataCw) {
      codewords.push(pads[p & 1]);
      p++;
    }
    const ec = rsRemainder(codewords, spec.ecCw);
    return { spec, all: codewords.concat(Array.from(ec)) };
  }

  function buildMatrix(spec, allBytes) {
    const n = spec.size;
    const mat = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
    const func = Array.from({ length: n }, () => new Uint8Array(n));

    const setFunc = (r, c, v) => {
      if (r >= 0 && r < n && c >= 0 && c < n) {
        mat[r][c] = v ? 1 : 0;
        func[r][c] = 1;
      }
    };

    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= n || c < 0 || c >= n) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (onBorder || inInner));
        }
      }
    };

    finder(0, 0);
    finder(0, n - 7);
    finder(n - 7, 0);

    // Alignment pattern for versions 2..4 (only bottom-right intersection needed)
    if (spec.align.length >= 2) {
      const ar = spec.align[1];
      const ac = spec.align[1];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const v = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(ar + dr, ac + dc, v);
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < n - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info
    setFunc(n - 8, 8, 1);
    for (let i = 0; i < 9; i++) {
      if (!func[8][i]) setFunc(8, i, 0);
      if (!func[i][8]) setFunc(i, 8, 0);
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, n - 1 - i, 0);
      if (i < 7) setFunc(n - 1 - i, 8, 0);
    }

    // Data placement
    let bitIdx = 0;
    const totalBits = allBytes.length * 8;
    const nextBit = () => {
      if (bitIdx >= totalBits) return 0;
      const b = (allBytes[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
      bitIdx++;
      return b;
    };

    let up = true;
    for (let col = n - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5;
      for (let step = 0; step < n; step++) {
        const r = up ? n - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!func[r][c]) {
            const raw = nextBit();
            const mask = (r + c) % 2 === 0 ? 1 : 0; // mask 0
            mat[r][c] = raw ^ mask;
          }
        }
      }
      up = !up;
    }

    // Write format info for ECC-L, mask 0
    const fmt = FORMAT_L[0];
    const bit = (i) => (fmt >>> i) & 1;
    for (let i = 0; i <= 5; i++) mat[8][i] = bit(14 - i);
    mat[8][7] = bit(8);
    mat[8][8] = bit(7);
    mat[7][8] = bit(6);
    for (let i = 0; i <= 5; i++) mat[5 - i][8] = bit(5 - i);
    for (let i = 0; i <= 6; i++) mat[n - 1 - i][8] = bit(14 - i);
    for (let i = 0; i <= 7; i++) mat[8][n - 8 + i] = bit(7 - i);

    return mat;
  }

  function renderQrSvg(text) {
    try {
      const { spec, all } = encodeData(text);
      const mat = buildMatrix(spec, all);
      const n = spec.size;
      const q = 2;
      const total = n + q * 2;
      let d = "";
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (mat[r][c] === 1) {
            d += `M${c + q},${r + q}h1v1h-1z`;
          }
        }
      }
      return `<svg viewBox="0 0 ${total} ${total}" width="100%" height="100%" shape-rendering="crispEdges" role="img" aria-label="QR Join"><rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#1f242b"/></svg>`;
    } catch {
      return `<svg viewBox="0 0 33 33" width="100%" height="100%"><rect width="33" height="33" fill="#fff"/><text x="16.5" y="18" text-anchor="middle" font-size="6" font-weight="800" fill="#1f242b">QR</text></svg>`;
    }
  }

  global.renderQrSvg = renderQrSvg;
})(window);
