/**
 * Pure TypeScript ISO/IEC 15417 Code-128 SVG barcode generator (zero dependencies).
 * Supports printable ASCII (32..126) with automatic Code-B / Code-C numeric-pair compression
 * so short gold shop tags like `G-000001` fit cleanly on narrow 44.5 mm thermal rat-tail labels.
 */

// 107 Code-128 symbol patterns (values 0..106), each 6 alternating bar/space widths (Stop = 7).
const PATTERNS: readonly string[] = [
  "212222",
  "222122",
  "222221",
  "121223",
  "121322",
  "131222",
  "122213",
  "122312",
  "132212",
  "221213",
  "221312",
  "231212",
  "112232",
  "122132",
  "122231",
  "113222",
  "123122",
  "123221",
  "223211",
  "221132",
  "221231",
  "213212",
  "223112",
  "312131",
  "311222",
  "321122",
  "321221",
  "312212",
  "322112",
  "322211",
  "212123",
  "212321",
  "232121",
  "111323",
  "131123",
  "131321",
  "112313",
  "132113",
  "132311",
  "211313",
  "231113",
  "231311",
  "112133",
  "112331",
  "132131",
  "113123",
  "113321",
  "133121",
  "313121",
  "211331",
  "231131",
  "213113",
  "213311",
  "213131",
  "311123",
  "311321",
  "331121",
  "312113",
  "312311",
  "332111",
  "314111",
  "221411",
  "431111",
  "111224",
  "111422",
  "121124",
  "121421",
  "141122",
  "141221",
  "112214",
  "112412",
  "122114",
  "122411",
  "142112",
  "142211",
  "241211",
  "221114",
  "413111",
  "241112",
  "134111",
  "111242",
  "121142",
  "121241",
  "114212",
  "124112",
  "124211",
  "411212",
  "421112",
  "421211",
  "212141",
  "214121",
  "412121",
  "111143",
  "111341",
  "131141",
  "114113",
  "114311",
  "411113",
  "411311",
  "113141",
  "114131",
  "311141",
  "411131",
  "211412",
  "211214",
  "211232",
  "2331112",
];

const CODE_C = 99;
const CODE_B = 100;
const START_B = 104;
const START_C = 105;
const STOP = 106;

function digitRunLength(text: string, index: number): number {
  let count = 0;
  while (index + count < text.length) {
    const code = text.charCodeAt(index + count);
    if (code < 48 || code > 57) break;
    count++;
  }
  return count;
}

export function encodeCode128Values(text: string): number[] {
  if (!text || text.length > 64) throw new Error("invalid_code128_input");
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) throw new Error("invalid_code128_char");
  }
  const values: number[] = [];
  let i = 0;
  let mode: "B" | "C";
  const initialDigits = digitRunLength(text, 0);
  if (
    initialDigits >= 4 ||
    (initialDigits === text.length &&
      initialDigits >= 2 &&
      initialDigits % 2 === 0)
  ) {
    mode = "C";
    values.push(START_C);
  } else {
    mode = "B";
    values.push(START_B);
  }

  while (i < text.length) {
    if (mode === "C") {
      if (digitRunLength(text, i) >= 2) {
        values.push(Number(text.slice(i, i + 2)));
        i += 2;
      } else {
        values.push(CODE_B);
        mode = "B";
      }
    } else {
      const digits = digitRunLength(text, i);
      const useC =
        digits >= 4 &&
        (digits % 2 === 0 || i + digits === text.length
          ? digits >= 4
          : digits >= 6);
      if (useC) {
        if (digits % 2 === 1) {
          values.push(text.charCodeAt(i) - 32);
          i++;
        }
        values.push(CODE_C);
        mode = "C";
      } else {
        values.push(text.charCodeAt(i) - 32);
        i++;
      }
    }
  }

  let checksum = values[0]!;
  for (let idx = 1; idx < values.length; idx++) {
    checksum += values[idx]! * idx;
  }
  values.push(checksum % 103);
  values.push(STOP);
  return values;
}

export function code128Svg(
  text: string,
  options: {
    readonly height?: number;
    readonly quietModules?: number;
    readonly className?: string;
  } = {},
): string {
  const height = options.height ?? 40;
  const quiet = options.quietModules ?? 10;
  const values = encodeCode128Values(text);
  let x = quiet;
  const paths: string[] = [];
  for (const value of values) {
    const pattern = PATTERNS[value]!;
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        paths.push(`M${x},0h${width}v${height}h-${width}z`);
      }
      x += width;
    }
  }
  const totalWidth = x + quiet;
  const cls = options.className ? ` class="${options.className}"` : "";
  return `<svg${cls} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="${text.replace(/"/g, "&quot;")}"><rect width="${totalWidth}" height="${height}" fill="#fff"/><path d="${paths.join("")}" fill="#000"/></svg>`;
}
