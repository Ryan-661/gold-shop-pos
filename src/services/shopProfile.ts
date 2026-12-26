import type {
  SavedShopProfile,
  ShopProfileDraft,
  ShopProfileErrorCode,
} from "../core/shopProfile";

export type ShopProfileResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ShopProfileErrorCode };

export interface ShopProfileApi {
  read(): Promise<ShopProfileResult<SavedShopProfile | null>>;
  save(
    draft: ShopProfileDraft,
    passphrase: string,
  ): Promise<ShopProfileResult<SavedShopProfile>>;
}

declare global {
  interface Window {
    readonly shopProfile?: ShopProfileApi;
  }
}
