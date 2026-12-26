/**
 * Pure UTF-8 BOM RFC 4180 CSV serializer with Excel formula-injection defense.
 * Produces Excel-safe Burmese Unicode CSV files (`\uFEFF` + CRLF).
 */

export type CsvDataset =
  | "inventory"
  | "sales"
  | "pawns"
  | "buybacks"
  | "exchanges"
  | "daily_books"
  | "customers"
  | "expenses";

export type CsvCell = string | { readonly numeric: string };

const SAFE_NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;
const FORMULA_PREFIX_RE = /^[\s\u00A0]*[=+\-@\t\r]/;

export function escapeCsvCell(cell: CsvCell): string {
  if (typeof cell !== "string") {
    const num = cell.numeric.trim();
    if (SAFE_NUMERIC_RE.test(num)) return num;
    return escapeCsvCell(num);
  }
  const safe = FORMULA_PREFIX_RE.test(cell) ? `'${cell}` : cell;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeCsv(
  headers: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): string {
  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];
  for (const row of rows) {
    lines.push(row.map((c) => escapeCsvCell(c)).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
