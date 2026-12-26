/**
 * Minimal zero-dependency QR Code encoder (ISO/IEC 18004)
 * Byte mode, ECC Level M, Versions 1..10 (up to 213 UTF-8 bytes)
 * Produces exact scannable SVG and Canvas output offline.
 */
(function (global) {
  'use strict';

  // GF(256) with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function polyMul(p, q) {
    const res = new Uint8Array(p.length + q.length - 1);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        res[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return res;
  }

  function rsGeneratorPoly(degree) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      g = polyMul(g, new Uint8Array([1, EXP[i]]));
    }
    return g;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const buf = new Uint8Array(data.length + ecLen);
    buf.set(data, 0);
    for (let i = 0; i < data.length; i++) {
      const factor = buf[i];
      if (factor !== 0) {
        for (let j = 0; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], factor);
        }
      }
    }
    return buf.slice(data.length);
  }

  // Version specs for ECC Level M: [totalDataCodewords, ecPerBlock, blocksSpec([count, dataLen], ...), alignCoords]
  const VERSION_M = {
    1: { data: 16, ec: 10, blocks: [[1, 16]], align: [] },
    2: { data: 28, ec: 16, blocks: [[1, 28]], align: [6, 18] },
    3: { data: 44, ec: 26, blocks: [[1, 44]], align: [6, 22] },
    4: { data: 64, ec: 18, blocks: [[2, 32]], align: [6, 26] },
    5: { data: 86, ec: 24, blocks: [[2, 43]], align: [6, 30] },
    6: { data: 108, ec: 16, blocks: [[4, 27]], align: [6, 34] },
    7: { data: 124, ec: 18, blocks: [[4, 31]], align: [6, 22, 38] },
    8: { data: 154, ec: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
    9: { data: 182, ec: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
    10: { data: 216, ec: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
  };

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const ccBits = v <= 9 ? 8 : 16;
      const capBits = VERSION_M[v].data * 8;
      if (4 + ccBits + byteLen * 8 <= capBits) return v;
    }
    return 10;
  }

  function encodeDataBytes(bytes, version) {
    const spec = VERSION_M[version];
    const ccBits = version <= 9 ? 8 : 16;
    const maxDataLen = Math.floor((spec.data * 8 - 4 - ccBits) / 8);
    const payload = bytes.length > maxDataLen ? bytes.slice(0, maxDataLen) : bytes;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Byte mode indicator: 0100
    pushBits(0b0100, 4);
    pushBits(payload.length, ccBits);
    for (const b of payload) pushBits(b, 8);

    // Terminator (up to 4 zeros)
    const capBits = spec.data * 8;
    const termLen = Math.min(4, capBits - bits.length);
    pushBits(0, termLen);

    // Byte align
    while (bits.length % 8 !== 0) bits.push(0);

    // Convert to codewords
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      codewords.push(v);
    }

    // Pad alternating 0xEC, 0x11
    const pads = [0xec, 0x11];
    let pIdx = 0;
    while (codewords.length < spec.data) {
      codewords.push(pads[pIdx % 2]);
      pIdx++;
    }

    // Split into blocks & compute RS EC
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, len] of spec.blocks) {
      for (let i = 0; i < count; i++) {
        const blk = Uint8Array.from(codewords.slice(offset, offset + len));
        offset += len;
        dataBlocks.push(blk);
        ecBlocks.push(rsEncode(blk, spec.ec));
      }
    }

    // Interleave data codewords
    const finalBytes = [];
    const maxBlk = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxBlk; i++) {
      for (const b of dataBlocks) {
        if (i < b.length) finalBytes.push(b[i]);
      }
    }
    // Interleave EC codewords
    for (let i = 0; i < spec.ec; i++) {
      for (const e of ecBlocks) finalBytes.push(e[i]);
    }
    return finalBytes;
  }

  function formatBits(mask) {
    // ECC Level M = 00
    const data = (0b00 << 3) | mask;
    let rem = data << 10;
    const gen = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= gen << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionBits(version) {
    let rem = version << 12;
    const gen = 0x1f25;
    for (let i = 17; i >= 12; i--) {
      if ((rem >> i) & 1) rem ^= gen << (i - 12);
    }
    return (version << 12) | rem;
  }

  function buildBaseMatrix(version) {
    const size = version * 4 + 17;
    const mat = Array.from({ length: size }, () => new Array(size).fill(null));
    const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

    const setFunc = (r, c, val) => {
      if (r >= 0 && c >= 0 && r < size && c < size) {
        mat[r][c] = val;
        isFunc[r][c] = true;
      }
    };

    // Finder patterns + separators
    const placeFinder = (tr, tc) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = tr + dr;
          const c = tc + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          if (!inOuter) {
            setFunc(r, c, false);
          } else {
            const dark =
              dr === 0 ||
              dr === 6 ||
              dc === 0 ||
              dc === 6 ||
              (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
            setFunc(r, c, dark);
          }
        }
      }
    };
    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    // Alignment patterns
    const coords = VERSION_M[version].align;
    for (const r of coords) {
      for (const c of coords) {
        const overlapsFinder =
          (r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8);
        if (overlapsFinder) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(r + dr, c + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module
    setFunc(4 * version + 9, 8, true);

    // Reserve format info areas
    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
    }
    for (let i = 0; i < 7; i++) {
      if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
    }

    // Reserve & place version info for v >= 7
    if (version >= 7) {
      const vb = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = ((vb >> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = (i % 3) + size - 11;
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    return { mat, isFunc, size };
  }

  function applyFormat(mat, size, mask) {
    const fb = formatBits(mask);
    const bit = (i) => ((fb >> i) & 1) === 1;
    // First copy (around top-left finder) — ISO/IEC 18004 Figure 19
    // Bit 0 (LSB) at (row=0, col=8) down to bit 14 (MSB) at (row=8, col=0)
    for (let i = 0; i <= 5; i++) mat[i][8] = bit(i);
    mat[7][8] = bit(6);
    mat[8][8] = bit(7);
    mat[8][7] = bit(8);
    for (let i = 9; i < 15; i++) mat[8][14 - i] = bit(i);
    // Second copy (top-right horizontal + bottom-left vertical)
    for (let i = 0; i < 8; i++) mat[8][size - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) mat[size - 15 + i][8] = bit(i);
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
    return false;
  }

  function penaltyScore(mat, size) {
    let score = 0;
    // Rule 1: adjacent runs >= 5
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (mat[r][c] === mat[r][c - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (mat[r][c] === mat[r - 1][c]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
      }
    }
    // Rule 3: finder-like patterns
    const pat1 = [true, false, true, true, true, false, true, false, false, false, false];
    const pat2 = [false, false, false, false, true, false, true, true, true, false, true];
    const matchSeq = (arr, start, pat) => {
      for (let i = 0; i < 11; i++) if (arr[start + i] !== pat[i]) return false;
      return true;
    };
    for (let r = 0; r < size; r++) {
      for (let c = 0; c <= size - 11; c++) {
        if (matchSeq(mat[r], c, pat1) || matchSeq(mat[r], c, pat2)) score += 40;
      }
    }
    for (let c = 0; c < size; c++) {
      const col = new Array(size);
      for (let r = 0; r < size; r++) col[r] = mat[r][c];
      for (let r = 0; r <= size - 11; r++) {
        if (matchSeq(col, r, pat1) || matchSeq(col, r, pat2)) score += 40;
      }
    }
    // Rule 4: dark ratio
    let dark = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (mat[r][c]) dark++;
    const pct = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function generateMatrix(text) {
    const bytes = utf8Bytes(String(text || ''));
    const version = pickVersion(bytes.length);
    const data = encodeDataBytes(bytes, version);
    const base = buildBaseMatrix(version);
    const size = base.size;

    // Place data bits in zigzag order
    let bitIdx = 0;
    const totalBits = data.length * 8;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--; // skip timing column
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!base.isFunc[r][c]) {
            let bit = false;
            if (bitIdx < totalBits) {
              const byte = data[bitIdx >> 3];
              bit = ((byte >> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            base.mat[r][c] = bit;
          }
        }
      }
      upward = !upward;
    }

    // Try all 8 masks and choose lowest penalty
    let bestMat = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const mat = base.mat.map((row) => row.slice());
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!base.isFunc[r][c] && maskFn(m, r, c)) mat[r][c] = !mat[r][c];
        }
      }
      applyFormat(mat, size, m);
      const s = penaltyScore(mat, size);
      if (s < bestScore) {
        bestScore = s;
        bestMat = mat;
      }
    }
    return bestMat;
  }

  function toSVG(text, opts) {
    const o = Object.assign({ fg: '#1E1915', bg: '#FFFFFF', quiet: 3, size: 220 }, opts);
    const mat = generateMatrix(text);
    const n = mat.length;
    const total = n + o.quiet * 2;
    let paths = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c]) {
          paths += `M${c + o.quiet},${r + o.quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${o.size}" height="${o.size}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${total}" height="${total}" fill="${o.bg}"/><path d="${paths}" fill="${o.fg}"/></svg>`;
  }

  function drawToCanvas(canvas, text, opts) {
    const o = Object.assign({ fg: '#1E1915', bg: '#FFFFFF', quiet: 3, size: 240 }, opts);
    const mat = generateMatrix(text);
    const n = mat.length;
    const total = n + o.quiet * 2;
    canvas.width = o.size;
    canvas.height = o.size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, o.size, o.size);
    const cell = o.size / total;
    ctx.fillStyle = o.fg;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c]) {
          const x = Math.floor((c + o.quiet) * cell);
          const y = Math.floor((r + o.quiet) * cell);
          const w = Math.ceil((c + o.quiet + 1) * cell) - x;
          const h = Math.ceil((r + o.quiet + 1) * cell) - y;
          ctx.fillRect(x, y, w, h);
        }
      }
    }
  }

  global.QRKit = { generateMatrix, toSVG, drawToCanvas };
})(typeof window !== 'undefined' ? window : globalThis);
