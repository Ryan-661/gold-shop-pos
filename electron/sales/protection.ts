import { safeStorage } from "electron";
import { saleFail } from "../../src/core/gold/jewelryCheckout.js";
import type { SaleEvidenceProtection } from "./store.js";

/** Pinned Windows Electron DPAPI. No plaintext fallback or generic renderer crypto API. */
export const windowsSaleProtection: SaleEvidenceProtection = {
  seal(text) {
    if (process.platform !== "win32" || !safeStorage.isEncryptionAvailable())
      return saleFail("sale_storage_unavailable");
    return safeStorage.encryptString(text);
  },
  open(bytes) {
    if (process.platform !== "win32" || !safeStorage.isEncryptionAvailable())
      return saleFail("sale_storage_unavailable");
    return safeStorage.decryptString(Buffer.from(bytes));
  },
};
