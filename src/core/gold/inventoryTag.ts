import { normalizeWeightDigits } from "./manualWeightInput";
import { InventoryInputError } from "./inventoryRegistration";

export type InventoryTagSource = "AUTO" | "CUSTOM" | "BACKFILL";

export interface InventoryTag {
  readonly tagCode: string;
  readonly source: InventoryTagSource;
  readonly assignedAtUtc: string;
}

const VALID_TAG_RE = /^[A-Z0-9._-]{1,32}$/;
const RESERVED_CUSTOM_PATTERNS = [
  /^G-[0-9]+$/,
  /^ITEM-/,
  /^SALE-/,
  /^PAWN-/,
  /^BUY-/,
  /^EXP-/,
];

/** Normalizes Myanmar digits and whitespace into an uppercase lookup token. */
export function normalizeScannedCode(input: unknown): string {
  if (typeof input !== "string") return "";
  return normalizeWeightDigits(input).trim().toUpperCase();
}

/** Formats an automatic sequential tag counter (`1` -> `G-000001`). */
export function formatAutoTagCode(counter: string | bigint): string {
  const value = typeof counter === "bigint" ? counter : BigInt(counter);
  if (value <= 0n) throw new InventoryInputError("tagCode");
  const text = value.toString();
  return text.length < 6 ? `G-${text.padStart(6, "0")}` : `G-${text}`;
}

/**
 * Validates an optional owner-supplied custom SKU/barcode.
 * Returns `null` when empty/omitted (meaning auto-assign `G-NNNNNN`).
 * Rejects reserved system prefixes so custom SKUs never collide with sequences.
 */
export function captureCustomTagCode(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== "string") throw new InventoryInputError("tagCode");
  const normalized = normalizeScannedCode(input);
  if (!normalized) return null;
  if (!VALID_TAG_RE.test(normalized)) throw new InventoryInputError("tagCode");
  for (const pattern of RESERVED_CUSTOM_PATTERNS) {
    if (pattern.test(normalized)) throw new InventoryInputError("tagCode");
  }
  return normalized;
}
