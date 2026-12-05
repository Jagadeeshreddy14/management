/**
 * Standards-compliant ISO/IEC 18004 QR Code Byte-mode encoder (Versions 1..10, ECC-L).
 * Zero external dependencies — generates scannable QR matrices for UPI payment URIs and invoice links.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coeff = res[i];
    if (coeff !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coeff);
      }
    }
  }
  return res.slice(data.length);
}

interface VersionSpec {
  version: number;
  size: number;
  dataBytes: number;
  ecPerBlock: number;
  blocks: Array<[number, number]>; // [count, dataCodewordsPerBlock]
  alignCenters: number[];
}

// ECC Level L (recovers ~7% damage, spacious capacity for long UPI links up to v10)
const VERSION_SPECS: VersionSpec[] = [
  { version: 1, size: 21, dataBytes: 19, ecPerBlock: 7, blocks: [[1, 19]], alignCenters: [] },
  { version: 2, size: 25, dataBytes: 34, ecPerBlock: 10, blocks: [[1, 34]], alignCenters: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecPerBlock: 15, blocks: [[1, 55]], alignCenters: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecPerBlock: 20, blocks: [[1, 80]], alignCenters: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecPerBlock: 26, blocks: [[1, 108]], alignCenters: [6, 30] },
  { version: 6, size: 41, dataBytes: 136, ecPerBlock: 18, blocks: [[2, 68]], alignCenters: [6, 34] },
  { version: 7, size: 45, dataBytes: 156, ecPerBlock: 20, blocks: [[2, 78]], alignCenters: [6, 22, 38] },
  { version: 8, size: 49, dataBytes: 194, ecPerBlock: 24, blocks: [[2, 97]], alignCenters: [6, 24, 42] },
  { version: 9, size: 53, dataBytes: 232, ecPerBlock: 30, blocks: [[2, 116]], alignCenters: [6, 26, 46] },
  {
    version: 10,
    size: 57,
    dataBytes: 274,
    ecPerBlock: 18,
    blocks: [
      [2, 68],
      [2, 69],
    ],
    alignCenters: [6, 28, 50],
  },
];

function encodeCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + character count indicator (8 bits for v1..9, 16 bits for v10+)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxBits = spec.dataBytes * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataBytes);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    data[idx++] = val;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (idx < spec.dataBytes) {
    data[idx++] = padBytes[padIdx++ % 2];
  }

  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const [count, blockLen] of spec.blocks) {
    for (let b = 0; b < count; b++) {
      const slice = data.slice(offset, offset + blockLen);
      offset += blockLen;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    }
  }

  const totalLen =
    spec.dataBytes + dataBlocks.length * spec.ecPerBlock;
  const interleaved = new Uint8Array(totalLen);
  let out = 0;
  const maxDataBlockLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataBlockLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved[out++] = blk[i];
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      interleaved[out++] = ec[i];
    }
  }
  return interleaved;
}

function drawFinder(grid: number[][], reserved: boolean[][], row: number, col: number) {
  const size = grid.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      reserved[r][c] = true;
      if (dr === -1 || dr === 7 || dc === -1 || dc === 7) {
        grid[r][c] = 0;
      } else if (
        dr === 0 ||
        dr === 6 ||
        dc === 0 ||
        dc === 6 ||
        (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
      ) {
        grid[r][c] = 1;
      } else {
        grid[r][c] = 0;
      }
    }
  }
}

function drawAlignment(grid: number[][], reserved: boolean[][], row: number, col: number) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = row + dr;
      const c = col + dc;
      reserved[r][c] = true;
      grid[r][c] =
        Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0) ? 1 : 0;
    }
  }
}

function formatBits(mask: number): number {
  // ECC-L (01) + 3-bit mask -> 5 bits -> BCH(15,5) with 0x537, XOR 0x5412
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >>> bit) & 1) {
      rem ^= 0x537 << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  let rem = version << 12;
  for (let bit = 17; bit >= 12; bit--) {
    if ((rem >>> bit) & 1) {
      rem ^= 0x1f25 << (bit - 12);
    }
  }
  return (version << 12) | rem;
}

function computePenalty(grid: number[][]): number {
  const n = grid.length;
  let score = 0;

  // Rule 1: horizontal & vertical runs >= 5
  for (let r = 0; r < n; r++) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 same color blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (grid[r][c + 1] === v && grid[r + 1][c] === v && grid[r + 1][c + 1] === v) {
        score += 3;
      }
    }
  }

  return score;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSION_SPECS.find(
    (s) => bytes.length + (s.version >= 10 ? 3 : 2) <= s.dataBytes
  );
  if (!spec) {
    throw new Error("Input exceeds QR code capacity");
  }

  const size = spec.size;
  const baseGrid = Array.from({ length: size }, () => Array<number>(size).fill(0));
  const reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  drawFinder(baseGrid, reserved, 0, 0);
  drawFinder(baseGrid, reserved, 0, size - 7);
  drawFinder(baseGrid, reserved, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    baseGrid[6][i] = bit;
    reserved[6][i] = true;
    baseGrid[i][6] = bit;
    reserved[i][6] = true;
  }

  // Alignment patterns
  for (const r of spec.alignCenters) {
    for (const c of spec.alignCenters) {
      if (reserved[r][c]) continue;
      drawAlignment(baseGrid, reserved, r, c);
    }
  }

  // Dark module
  baseGrid[size - 8][8] = 1;
  reserved[size - 8][8] = true;

  // Reserve format info areas
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = size - 8; i < size; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }

  // Version info areas (version >= 7)
  if (spec.version >= 7) {
    const vBits = versionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      baseGrid[r][c] = bit;
      reserved[r][c] = true;
      baseGrid[c][r] = bit;
      reserved[c][r] = true;
    }
  }

  const codewords = encodeCodewords(bytes, spec);
  const dataBits: number[] = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) dataBits.push((cw >>> i) & 1);
  }

  const maskFns: Array<(r: number, c: number) => boolean> = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  let bestGrid: number[][] | null = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const grid = baseGrid.map((row) => [...row]);
    let bitIdx = 0;
    let upward = true;

    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (reserved[r][c]) continue;
          const raw = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
          grid[r][c] = maskFns[mask](r, c) ? raw ^ 1 : raw;
        }
      }
      upward = !upward;
    }

    const fmt = formatBits(mask);
    for (let i = 0; i < 15; i++) {
      const bit = (fmt >>> i) & 1;
      // Vertical strip + top-left horizontal strip
      if (i < 6) grid[i][8] = bit;
      else if (i < 8) grid[i + 1][8] = bit;
      else grid[size - 15 + i][8] = bit;

      if (i < 8) grid[8][size - 1 - i] = bit;
      else if (i < 9) grid[8][15 - i] = bit;
      else grid[8][14 - i] = bit;
    }

    const score = computePenalty(grid);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = grid;
    }
  }

  return (bestGrid || baseGrid).map((row) => row.map((v) => v === 1));
}
