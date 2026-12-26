import { normalizeWeightDigits } from "./manualWeightInput";

export type ScaleReadoutError =
  | "empty"
  | "unstable"
  | "overload"
  | "negative_or_zero"
  | "unsupported_unit"
  | "excess_precision"
  | "unrecognized";

export type ScaleReadoutResult =
  | { readonly ok: true; readonly gramsText: string; readonly raw: string }
  | {
      readonly ok: false;
      readonly error: ScaleReadoutError;
      readonly raw: string;
    };

const UNSTABLE_RE = /(?:^|[\s,])(?:US|SD|S\s+D|\?)(?:[\s,]|$)/i;
const OVERLOAD_RE = /(?:^|[\s,])(?:OL|UL|ERR|OVER|UNDER)(?:[\s,]|$)/i;
const UNSUPPORTED_UNIT_RE =
  /(?:\d|\.)\s*(?:ct|carat|oz|ozt|dwt|lb|lbs|mg|kg|tola|baht|tl)\b/i;

/**
 * Pure string-based parser for pasted or USB-HID keyboard-wedge digital gram scale frames.
 * Examples: "16.33 g", "+0016.329g", "ST,GS,+0016.329g", "S S   16.329 g", "၁၆.၃၂၉ g".
 * Never uses binary floating point and never invents non-gram unit conversions or silent rounding.
 */
export function parseScaleGramReadout(input: string): ScaleReadoutResult {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) return { ok: false, error: "empty", raw };

  const normalized = normalizeWeightDigits(raw);
  if (UNSTABLE_RE.test(normalized)) {
    return { ok: false, error: "unstable", raw };
  }
  if (OVERLOAD_RE.test(normalized)) {
    return { ok: false, error: "overload", raw };
  }
  if (UNSUPPORTED_UNIT_RE.test(normalized)) {
    return { ok: false, error: "unsupported_unit", raw };
  }

  // Extract signed decimal value with optional trailing `g` / `gm` / `grams`
  const match = normalized.match(
    /(?:^|[\s,:])([+-]?\s*\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram|grams)?(?:\s|$)/i,
  );
  if (!match) return { ok: false, error: "unrecognized", raw };

  const compact = match[1]!.replace(/\s+/g, "");
  if (compact.startsWith("-")) {
    return { ok: false, error: "negative_or_zero", raw };
  }
  const unsigned = compact.startsWith("+") ? compact.slice(1) : compact;
  const [intRaw, fracRaw = ""] = unsigned.split(".");
  if (fracRaw.length > 3) {
    // Reject silent truncation/rounding above 0.001 g precision
    const trimmedTrailing = fracRaw.replace(/0+$/, "");
    if (trimmedTrailing.length > 3) {
      return { ok: false, error: "excess_precision", raw };
    }
  }
  const intClean = (intRaw ?? "0").replace(/^0+(?=\d)/, "") || "0";
  const fracClean = fracRaw.replace(/0+$/, "");
  if (intClean === "0" && fracClean === "") {
    return { ok: false, error: "negative_or_zero", raw };
  }
  const gramsText = fracClean ? `${intClean}.${fracClean}` : intClean;
  return { ok: true, gramsText, raw };
}
