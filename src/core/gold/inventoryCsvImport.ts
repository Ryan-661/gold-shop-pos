import {
  InventoryInputError,
  normalizeInventoryDraft,
  type InventoryDraft,
  type ManualInventoryMeasurement,
  type InventoryTraditionalComponent,
} from "./inventoryRegistration";
import { captureCustomTagCode } from "./inventoryTag";

export const INVENTORY_CSV_MAX_BYTES = 150_000;
export const INVENTORY_CSV_MAX_ROWS = 500;

export const INVENTORY_CSV_HEADERS = [
  "source",
  "title",
  "purity_id",
  "tag_code",
  "gross_gram",
  "gross_kyattha",
  "gross_pae",
  "gross_yway",
  "stone_gram",
  "stone_kyattha",
  "stone_pae",
  "stone_yway",
  "net_gold_gram",
  "net_gold_kyattha",
  "net_gold_pae",
  "net_gold_yway",
  "location",
  "supplier_note",
  "workshop_cost_mmk",
  "making_yway",
  "profit_yway",
  "note",
] as const;

export interface ParsedInventoryCsvRow {
  readonly rowNumber: number;
  readonly draft: InventoryDraft | null;
  readonly customTagCode: string | null;
  readonly titlePreview: string;
  readonly purityPreview: string;
  readonly errorCode: string | null;
  readonly errorField: string | null;
  readonly errorComponent?: InventoryTraditionalComponent;
}

export interface ParsedInventoryCsvResult {
  readonly rows: readonly ParsedInventoryCsvRow[];
  readonly validCount: number;
  readonly errorCount: number;
  readonly fatalError:
    | null
    | "empty_csv"
    | "csv_too_large"
    | "too_many_rows"
    | "invalid_csv_format"
    | "missing_required_headers";
}

export function inventoryImportTemplateCsv(): string {
  const sample1 = [
    "EXISTING_STOCK",
    "16P Classic Gold Ring / ၁၆ပဲ လက်စွပ်",
    "16-pae",
    "",
    "",
    "0",
    "4",
    "2",
    "",
    "0",
    "0",
    "0",
    "",
    "0",
    "4",
    "2",
    "Showcase-A1",
    "",
    "",
    "1",
    "0.5",
    "Opening stock",
  ];
  const sample2 = [
    "EXISTING_STOCK",
    "15P Necklace / ၁၅ပဲ ဆွဲကြိုး",
    "15-pae",
    "NECK-01",
    "8.165",
    "",
    "",
    "",
    "0",
    "",
    "",
    "",
    "8.165",
    "",
    "",
    "",
    "Showcase-B2",
    "",
    "",
    "",
    "",
    "Gram scale entry",
  ];
  const escape = (v: string) =>
    /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  return (
    "\uFEFF" +
    [
      INVENTORY_CSV_HEADERS.join(","),
      sample1.map(escape).join(","),
      sample2.map(escape).join(","),
    ].join("\r\n") +
    "\r\n"
  );
}

/** Strict RFC 4180 CSV parser (handles quoted fields, escaped quotes, CRLF/LF). */
export function parseRfc4180Csv(text: string): string[][] | null {
  if (text.includes("\0")) return null;
  const cleaned = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else if (ch === '"') {
      if (field.length > 0) return null;
      inQuotes = true;
      i++;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      i++;
    } else if (ch === "\r" || ch === "\n") {
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      if (ch === "\r" && cleaned[i + 1] === "\n") i += 2;
      else i++;
    } else {
      field += ch;
      i++;
    }
  }
  if (inQuotes) return null;
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

function parseMeasurement(
  gram: string,
  k: string,
  p: string,
  y: string,
  field: string,
): ManualInventoryMeasurement | null {
  const hasGram = gram.trim() !== "";
  const hasTrad = k.trim() !== "" || p.trim() !== "" || y.trim() !== "";
  if (hasGram && hasTrad) {
    throw new InventoryInputError(field);
  }
  if (!hasGram && !hasTrad) return null;
  if (hasGram) return { unit: "gram", enteredText: gram.trim() };
  return {
    unit: "traditional",
    components: {
      kyattha: k.trim() || "0",
      pae: p.trim() || "0",
      yway: y.trim() || "0",
    },
  };
}

export function parseInventoryImportCsv(
  csvText: string,
): ParsedInventoryCsvResult {
  if (typeof csvText !== "string") {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      fatalError: "invalid_csv_format",
    };
  }
  if (new TextEncoder().encode(csvText).length > INVENTORY_CSV_MAX_BYTES) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      fatalError: "csv_too_large",
    };
  }
  const matrix = parseRfc4180Csv(csvText);
  if (!matrix) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      fatalError: "invalid_csv_format",
    };
  }
  if (matrix.length < 2) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      fatalError: "empty_csv",
    };
  }

  const headerRow = matrix[0]!.map((h) => h.trim().toLowerCase());
  const index = new Map<string, number>();
  headerRow.forEach((h, i) => {
    if (h && !index.has(h)) index.set(h, i);
  });
  if (!index.has("title")) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      fatalError: "missing_required_headers",
    };
  }

  const dataRows = matrix.slice(1);
  if (dataRows.length > INVENTORY_CSV_MAX_ROWS) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      fatalError: "too_many_rows",
    };
  }

  const get = (cols: readonly string[], key: string) => {
    const idx = index.get(key);
    return idx === undefined ? "" : (cols[idx] ?? "").trim();
  };

  const rows: ParsedInventoryCsvRow[] = [];
  const seenCustomTags = new Set<string>();
  let validCount = 0;
  let errorCount = 0;

  dataRows.forEach((cols, idx) => {
    const rowNumber = idx + 2; // 1-based line number including header
    const titlePreview = get(cols, "title");
    const purityPreview = get(cols, "purity_id");
    try {
      const sourceRaw = get(cols, "source") || "EXISTING_STOCK";
      const customTagCode = captureCustomTagCode(get(cols, "tag_code") || null);
      if (customTagCode) {
        if (seenCustomTags.has(customTagCode)) {
          throw new InventoryInputError("tagCode");
        }
        seenCustomTags.add(customTagCode);
      }
      const gross = parseMeasurement(
        get(cols, "gross_gram"),
        get(cols, "gross_kyattha"),
        get(cols, "gross_pae"),
        get(cols, "gross_yway"),
        "gross",
      );
      const stone = parseMeasurement(
        get(cols, "stone_gram"),
        get(cols, "stone_kyattha"),
        get(cols, "stone_pae"),
        get(cols, "stone_yway"),
        "stone",
      );
      const netGold = parseMeasurement(
        get(cols, "net_gold_gram"),
        get(cols, "net_gold_kyattha"),
        get(cols, "net_gold_pae"),
        get(cols, "net_gold_yway"),
        "netGold",
      );
      const rawDraft = {
        source: sourceRaw,
        title: titlePreview,
        purityId: purityPreview || null,
        measurements: { gross, stone, netGold },
        location: get(cols, "location") || null,
        supplierNote: get(cols, "supplier_note") || null,
        workshopCostMmk: get(cols, "workshop_cost_mmk") || null,
        makingYway: get(cols, "making_yway") || null,
        profitYway: get(cols, "profit_yway") || null,
        note: get(cols, "note") || null,
      };
      const normalized = normalizeInventoryDraft(rawDraft);
      validCount++;
      rows.push({
        rowNumber,
        draft: normalized.draft,
        customTagCode,
        titlePreview: normalized.draft.title,
        purityPreview: normalized.draft.purityId ?? "",
        errorCode: null,
        errorField: null,
      });
    } catch (caught) {
      errorCount++;
      const field =
        caught instanceof InventoryInputError ? caught.field : "record";
      const component =
        caught instanceof InventoryInputError ? caught.component : undefined;
      rows.push({
        rowNumber,
        draft: null,
        customTagCode: null,
        titlePreview,
        purityPreview,
        errorCode:
          field === "tagCode" ? "invalid_tag_code" : "invalid_inventory_input",
        errorField: field,
        ...(component ? { errorComponent: component } : {}),
      });
    }
  });

  return { rows, validCount, errorCount, fatalError: null };
}
