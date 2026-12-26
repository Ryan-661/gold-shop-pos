/**
 * Pure TypeScript ISO/IEC 18004 QR Code SVG generator (Versions 1..4, EC-M, Byte/Alphanumeric).
 * Zero external dependencies; covers short gold-shop tags (1..32 chars) and full `ITEM-<uuid>` (41 chars)
 * cleanly for 9.5×9.5 mm thermal rat-tail labels and A4 sticker sheets.
 */

const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

// Version specs for Error Correction Level M (1 block for V1–V2, 2 blocks for V3–V4)
interface QrVersionSpec {
  readonly version: number;
  readonly size: number;
  readonly dataCodewords: number;
  readonly ecPerBlock: number;
  readonly blocks: number;
  readonly alignments: readonly number[];
}

const VERSIONS: readonly QrVersionSpec[] = [
  {
    version: 1,
    size: 21,
    dataCodewords: 16,
    ecPerBlock: 10,
    blocks: 1,
    alignments: [],
  },
  {
    version: 2,
    size: 25,
    dataCodewords: 28,
    ecPerBlock: 16,
    blocks: 1,
    alignments: [6, 18],
  },
  {
    version: 3,
    size: 29,
    dataCodewords: 44,
    ecPerBlock: 26,
    blocks: 1,
    alignments: [6, 22],
  },
  {
    version: 4,
    size: 33,
    dataCodewords: 64,
    ecPerBlock: 18,
    blocks: 2,
    alignments: [6, 26],
  },
];

// Precompute GF(256) log/exp tables for primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGenerator(degree: number): Uint8Array {
  let poly: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1]!;
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1]!, factor);
    }
  }
  return rem;
}

function appendBits(bits: number[], value: number, count: number): void {
  for (let i = count - 1; i >= 0; i--) {
    bits.push((value >>> i) & 1);
  }
}

function encodeData(text: string): {
  spec: QrVersionSpec;
  codewords: Uint8Array;
} {
  if (!text || text.length > 64) throw new Error("invalid_qr_input");
  const isAlnum = [...text].every((c) => ALNUM.includes(c));
  const bytes = new TextEncoder().encode(text);
  const bits: number[] = [];

  if (isAlnum) {
    appendBits(bits, 0b0010, 4); // Alphanumeric mode
    appendBits(bits, text.length, 9); // Version 1-9 count = 9 bits
    for (let i = 0; i < text.length; i += 2) {
      if (i + 1 < text.length) {
        const v = ALNUM.indexOf(text[i]!) * 45 + ALNUM.indexOf(text[i + 1]!);
        appendBits(bits, v, 11);
      } else {
        appendBits(bits, ALNUM.indexOf(text[i]!), 6);
      }
    }
  } else {
    appendBits(bits, 0b0100, 4); // Byte mode
    appendBits(bits, bytes.length, 8);
    for (const b of bytes) appendBits(bits, b, 8);
  }

  const spec = VERSIONS.find((v) => bits.length <= v.dataCodewords * 8);
  if (!spec) throw new Error("qr_data_too_long");

  const capacityBits = spec.dataCodewords * 8;
  const term = Math.min(4, capacityBits - bits.length);
  appendBits(bits, 0, term);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j]!;
    data[i] = b;
  }
  const pads = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < spec.dataCodewords; i++, p ^= 1) {
    data[i] = pads[p]!;
  }

  // Split into blocks, compute RS ECC, interleave
  const blockLen = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.subarray(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }
  const total = spec.dataCodewords + spec.blocks * spec.ecPerBlock;
  const codewords = new Uint8Array(total);
  let out = 0;
  for (let i = 0; i < blockLen; i++) {
    for (let b = 0; b < spec.blocks; b++) codewords[out++] = dataBlocks[b]![i]!;
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) codewords[out++] = ecBlocks[b]![i]!;
  }
  return { spec, codewords };
}

function formatBits(mask: number): number {
  // Error Correction Level M = 00
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if (rem & (1 << i)) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function placeFinder(
  modules: Uint8Array,
  isFunc: Uint8Array,
  size: number,
  row: number,
  col: number,
): void {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr,
        c = col + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const idx = r * size + c;
      const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      modules[idx] = dist !== 2 && dist !== 4 ? 1 : 0;
      isFunc[idx] = 1;
    }
  }
}

function placeAlignment(
  modules: Uint8Array,
  isFunc: Uint8Array,
  size: number,
  row: number,
  col: number,
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const idx = (row + dr) * size + (col + dc);
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[idx] = dist !== 1 ? 1 : 0;
      isFunc[idx] = 1;
    }
  }
}

function writeFormat(
  modules: Uint8Array,
  isFunc: Uint8Array,
  size: number,
  mask: number,
): void {
  const bits = formatBits(mask);
  const set = (r: number, c: number, bit: number) => {
    const idx = r * size + c;
    modules[idx] = bit;
    isFunc[idx] = 1;
  };
  for (let i = 0; i <= 5; i++) set(8, i, (bits >>> (14 - i)) & 1);
  set(8, 7, (bits >>> 8) & 1);
  set(8, 8, (bits >>> 7) & 1);
  set(7, 8, (bits >>> 6) & 1);
  for (let i = 9; i < 15; i++) set(14 - i, 8, (bits >>> (14 - i)) & 1);

  for (let i = 0; i < 8; i++) set(8, size - 1 - i, (bits >>> i) & 1);
  for (let i = 8; i < 15; i++) set(size - 15 + i, 8, (bits >>> i) & 1);
  set(size - 8, 8, 1); // Dark module
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penalty(modules: Uint8Array, size: number): number {
  let score = 0;
  // Rule 1: adjacent runs >= 5
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size]!,
      runLen = 1;
    for (let c = 1; c < size; c++) {
      const m = modules[r * size + c]!;
      if (m === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = m;
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c]!,
      runLen = 1;
    for (let r = 1; r < size; r++) {
      const m = modules[r * size + c]!;
      if (m === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = m;
        runLen = 1;
      }
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const m = modules[r * size + c]!;
      if (
        m === modules[r * size + c + 1] &&
        m === modules[(r + 1) * size + c] &&
        m === modules[(r + 1) * size + c + 1]
      ) {
        score += 3;
      }
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) if (modules[i]) dark++;
  const pct = (dark * 100) / modules.length;
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text: string): {
  readonly size: number;
  readonly modules: Uint8Array;
} {
  const { spec, codewords } = encodeData(text);
  const { size } = spec;
  const base = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  placeFinder(base, isFunc, size, 0, 0);
  placeFinder(base, isFunc, size, 0, size - 7);
  placeFinder(base, isFunc, size, size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    base[6 * size + i] = i % 2 === 0 ? 1 : 0;
    isFunc[6 * size + i] = 1;
    base[i * size + 6] = i % 2 === 0 ? 1 : 0;
    isFunc[i * size + 6] = 1;
  }

  for (const r of spec.alignments) {
    for (const c of spec.alignments) {
      if (isFunc[r * size + c]) continue;
      placeAlignment(base, isFunc, size, r, c);
    }
  }
  writeFormat(base, isFunc, size, 0); // Reserve format areas

  // Place data bits in zigzag columns right-to-left
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const idx = r * size + c;
        if (isFunc[idx]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        base[idx] = bit;
      }
    }
  }

  // Pick lowest-penalty mask 0..7
  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = base;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.slice();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!isFunc[idx] && maskCondition(mask, r, c)) {
          candidate[idx] = (candidate[idx] ?? 0) ^ 1;
        }
      }
    }
    writeFormat(candidate, isFunc, size, mask);
    const sc = penalty(candidate, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestModules = candidate;
    }
  }
  void bestMask;
  return { size, modules: bestModules };
}

export function qrCodeSvg(
  text: string,
  options: { readonly quietModules?: number; readonly className?: string } = {},
): string {
  const quiet = options.quietModules ?? 2;
  const { size, modules } = generateQrMatrix(text);
  const total = size + quiet * 2;
  const paths: string[] = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r * size + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && modules[r * size + c]) c++;
      paths.push(
        `M${start + quiet},${r + quiet}h${c - start}v1h-${c - start}z`,
      );
    }
  }
  const cls = options.className ? ` class="${options.className}"` : "";
  return `<svg${cls} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="${text.replace(/"/g, "&quot;")}"><rect width="${total}" height="${total}" fill="#fff"/><path d="${paths.join("")}" fill="#000"/></svg>`;
}
