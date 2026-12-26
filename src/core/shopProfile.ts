import {
  freezeInventory,
  inventoryData,
  inventoryFields,
} from "./gold/inventoryRegistration";

export type ShopProfileErrorCode =
  | "invalid_shop_profile"
  | "authorization_denied"
  | "shop_profile_storage_unavailable";

export class ShopProfileError extends Error {
  constructor(readonly code: ShopProfileErrorCode = "invalid_shop_profile") {
    super(code);
  }
}

export interface ShopProfileDraft {
  readonly nameEn: string;
  readonly nameMy: string;
  readonly addressEn: string;
  readonly addressMy: string;
  readonly phone: string;
  readonly footerEn: string;
  readonly footerMy: string;
}

export interface SavedShopProfile extends ShopProfileDraft {
  readonly revision: number;
  readonly updatedAtUtc: string;
  readonly branchId: string;
}

export const EMPTY_SHOP_PROFILE: ShopProfileDraft = Object.freeze({
  nameEn: "",
  nameMy: "",
  addressEn: "",
  addressMy: "",
  phone: "",
  footerEn: "",
  footerMy: "",
});

function cleanText(
  value: unknown,
  maxLength: number,
  allowNewlines: boolean,
): string {
  if (typeof value !== "string") throw new ShopProfileError();
  const normalized = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (normalized.length > maxLength) throw new ShopProfileError();
  for (const ch of normalized) {
    const code = ch.codePointAt(0)!;
    if (code === 10 && allowNewlines) continue;
    if (code < 32 || code === 127) throw new ShopProfileError();
  }
  return normalized;
}

export function captureShopProfile(input: unknown): ShopProfileDraft {
  let raw: Record<string, unknown>;
  try {
    raw = inventoryFields(inventoryData(input), [
      "nameEn",
      "nameMy",
      "addressEn",
      "addressMy",
      "phone",
      "footerEn",
      "footerMy",
    ]);
  } catch {
    throw new ShopProfileError();
  }
  return freezeInventory({
    nameEn: cleanText(raw.nameEn, 120, false),
    nameMy: cleanText(raw.nameMy, 120, false),
    addressEn: cleanText(raw.addressEn, 300, true),
    addressMy: cleanText(raw.addressMy, 300, true),
    phone: cleanText(raw.phone, 80, false),
    footerEn: cleanText(raw.footerEn, 500, true),
    footerMy: cleanText(raw.footerMy, 500, true),
  });
}

export function hasShopProfileContent(
  profile: ShopProfileDraft | null | undefined,
): boolean {
  if (!profile) return false;
  return Boolean(
    profile.nameEn ||
    profile.nameMy ||
    profile.addressEn ||
    profile.addressMy ||
    profile.phone ||
    profile.footerEn ||
    profile.footerMy,
  );
}
