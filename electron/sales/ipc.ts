import { ownerSessionRequest } from "../sessionRequest.js";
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
import type { ShopProfileStore } from "../shopProfile/store.js";
import type { PrinterRoutingStore } from "../printers/store.js";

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
  shopProfile?: ShopProfileStore,
  routing?: PrinterRoutingStore,
) {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  ipcMain.handle("pos-sale:enabled", (event) => {
    guard(event);
    return store.enabled;
  });
  const handle = (name: string, work: (input: unknown) => unknown) =>
    ipcMain.handle("pos-sale:" + name, (event, input: unknown) =>
      saleApiResult(() => {
        guard(event);
        return ownerSessionRequest(
          store.owner,
          window,
          "pos-sale:" + name,
          input,
          work,
        );
      }),
    );
  handle("review", (input) => store.review(input));
  handle("protect", (input) => store.protect(input));
  for (const action of ["finalize", "recover"] as const)
    handle(action, (input) => {
      const d = saleFields(input, ["envelope", "passphrase"]);
      return store[action](d.envelope, d.passphrase as string);
    });
  handle("history", (input) => {
    const d = saleFields(input, ["request", "passphrase"]);
    return store.history(d.request, d.passphrase as string);
  });
  handle("detail", (input) => {
    const d = saleFields(input, ["id", "passphrase"]);
    return store.detail(d.id, d.passphrase as string);
  });
  handle("print", async (input) => {
    const d = saleFields(input, ["request", "passphrase"]),
      request = saleFields(d.request, ["id", "language"]);
    if (request.language !== "en" && request.language !== "my")
      return saleFail();
    const saved = await store.detail(request.id, d.passphrase as string, true);
    try {
      return {
        printed: await printer(
          saved,
          request.language,
          store.owner.sessions,
          store.owner.isLiveOperational(),
          shopProfile?.read() ?? null,
          routing,
        ),
      };
    } catch {
      return saleFail("sale_print_failed");
    }
  });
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
