import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  SaleError,
  saleFields,
  saleFail,
} from "../../src/core/gold/jewelryCheckout.js";
import type { SaleResult } from "../../src/services/jewelrySale.js";
import type { JewelrySaleStore } from "./store.js";
import { printSavedSale } from "./printing.js";

export async function saleApiResult<T>(
  operation: () => T | Promise<T>,
): Promise<SaleResult<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : error instanceof SaleError
            ? error.code
            : "sale_storage_unavailable",
    };
  }
}
export function attachSaleIpc(
  window: BrowserWindow,
  store: JewelrySaleStore,
  development: boolean,
  printer = printSavedSale,
) {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  ipcMain.handle("pos-sale:enabled", (event) => {
    guard(event);
    return store.developmentLab;
  });
  ipcMain.handle("pos-sale:review", (event, input: unknown) =>
    saleApiResult(() => {
      guard(event);
      return store.review(input);
    }),
  );
  ipcMain.handle("pos-sale:protect", (event, input: unknown) =>
    saleApiResult(() => {
      guard(event);
      return store.protect(input);
    }),
  );
  ipcMain.handle("pos-sale:finalize", (event, input: unknown) =>
    saleApiResult(() => {
      guard(event);
      const d = saleFields(input, ["envelope", "passphrase"]);
      return store.finalize(d.envelope, d.passphrase as string);
    }),
  );
  ipcMain.handle("pos-sale:recover", (event, input: unknown) =>
    saleApiResult(() => {
      guard(event);
      const d = saleFields(input, ["envelope", "passphrase"]);
      return store.recover(d.envelope, d.passphrase as string);
    }),
  );
  ipcMain.handle("pos-sale:history", (event, input: unknown) =>
    saleApiResult(() => {
      guard(event);
      const d = saleFields(input, ["request", "passphrase"]);
      return store.history(d.request, d.passphrase as string);
    }),
  );
  ipcMain.handle("pos-sale:detail", (event, input: unknown) =>
    saleApiResult(() => {
      guard(event);
      const d = saleFields(input, ["id", "passphrase"]);
      return store.detail(d.id, d.passphrase as string);
    }),
  );
  ipcMain.handle("pos-sale:print", (event, input: unknown) =>
    saleApiResult(async () => {
      guard(event);
      const d = saleFields(input, ["request", "passphrase"]),
        request = saleFields(d.request, ["id", "language"]);
      if (request.language !== "en" && request.language !== "my")
        return saleFail();
      const language = request.language;
      const saved = await store.detail(
        request.id,
        d.passphrase as string,
        true,
      );
      // Committed snapshot only, fresh authorization; print cancellation never repeats finalization.
      try {
        return { printed: await printer(saved, language) };
      } catch {
        return saleFail("sale_print_failed");
      }
    }),
  );
  return () => {
    for (const name of [
      "enabled",
      "review",
      "protect",
      "finalize",
      "recover",
      "history",
      "detail",
      "print",
    ])
      ipcMain.removeHandler(`pos-sale:${name}`);
  };
}
