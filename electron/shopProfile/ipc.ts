import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  inventoryData,
  inventoryFields,
} from "../../src/core/gold/inventoryRegistration.js";
import { ShopProfileError } from "../../src/core/shopProfile.js";
import type { ShopProfileResult } from "../../src/services/shopProfile.js";
import type { ShopProfileStore } from "./store.js";

async function apiResult<T>(
  work: () => T | Promise<T>,
): Promise<ShopProfileResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError)
      return { ok: false, error: "authorization_denied" };
    if (error instanceof ShopProfileError)
      return { ok: false, error: error.code };
    return { ok: false, error: "shop_profile_storage_unavailable" };
  }
}

export function attachShopProfileIpc(
  window: BrowserWindow,
  store: ShopProfileStore,
  development: boolean,
): () => void {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };

  ipcMain.handle("pos-shop-profile:read", (event) =>
    apiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-shop-profile:read",
        undefined,
        () => store.read(),
      );
    }),
  );

  ipcMain.handle("pos-shop-profile:save", (event, input: unknown) =>
    apiResult(() => {
      guard(event);
      const data = inventoryFields(inventoryData(input), [
        "draft",
        "passphrase",
      ]);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-shop-profile:save",
        data,
        (captured) => {
          const d = inventoryFields(captured, ["draft", "passphrase"]);
          return store.save(d.draft, d.passphrase as string);
        },
      );
    }),
  );

  return () => {
    ipcMain.removeHandler("pos-shop-profile:read");
    ipcMain.removeHandler("pos-shop-profile:save");
  };
}
