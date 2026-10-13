/** Device-local presentation only; never a business setting or financial record. */
export const gramsPreferenceKey = "gold-shop-pos:preview-physical-grams";

type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

export function browserPreferenceStorage(): PreferenceStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readGramsPreference(
  storage = browserPreferenceStorage(),
): boolean {
  try {
    // Only the explicit OFF value overrides the ordinary ON default.
    return storage?.getItem(gramsPreferenceKey) !== "off";
  } catch {
    return true;
  }
}

export function writeGramsPreference(
  enabled: boolean,
  storage = browserPreferenceStorage(),
): void {
  try {
    storage?.setItem(gramsPreferenceKey, enabled ? "on" : "off");
  } catch {
    // The shared in-memory preference remains usable when persistence fails.
  }
}
