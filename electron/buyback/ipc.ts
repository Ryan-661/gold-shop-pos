import { ownerSessionRequest } from "../sessionRequest.js";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  BuybackError,
  buybackFail,
} from "../../src/core/gold/customerBuyback.js";
import { saleFields, SaleError } from "../../src/core/gold/jewelryCheckout.js";
import type { BuybackResult } from "../../src/services/customerBuyback.js";
import type { CustomerBuybackStore } from "./store.js";
import { savedDocumentWindow, guardPrintSession } from "../sales/printing.js";
import { buybackVoucherHtml } from "../../src/core/gold/buybackVoucher.js";
export async function buybackApiResult<T>(
  work: () => T | Promise<T>,
): Promise<BuybackResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : e instanceof BuybackError
            ? e.code
            : e instanceof SaleError
              ? "invalid_buyback"
              : "buyback_storage_unavailable",
    };
  }
}
export async function printBuyback(
  store: CustomerBuybackStore,
  id: unknown,
  language: unknown,
  credential: string,
  printer?: (window: BrowserWindow) => Promise<boolean>,
) {
  if (language !== "en" && language !== "my") return buybackFail();
  const record = await store.detail(id, credential, true),
    live = store.owner.isLiveOperational(),
    window = await savedDocumentWindow("buyback-print-" + record.id, (font) =>
      buybackVoucherHtml(record, language, font, live),
    );
  let detach = () => {};
  try {
    detach = guardPrintSession(window, store.owner.sessions);
    const success = printer
      ? await printer(window)
      : await new Promise<boolean>((resolve) =>
          window.webContents.print(
            { silent: false, pageSize: "A5", printBackground: true },
            (success) => resolve(success),
          ),
        );
    return success ? ("printed" as const) : ("cancelled" as const);
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}
export function attachBuybackIpc(
  window: BrowserWindow,
  store: CustomerBuybackStore,
  development: boolean,
  printer?: (window: BrowserWindow) => Promise<boolean>,
) {
  const handle = (
    name: string,
    keys: readonly string[],
    work: (d: Record<string, unknown>) => unknown,
  ) =>
    ipcMain.handle(
      "pos-buyback:" + name,
      (event: IpcMainInvokeEvent, input: unknown) =>
        buybackApiResult(() => {
          if (!isLocalMainFrameSender(event, window, development))
            throw new AuthorizationDeniedError();
          return ownerSessionRequest(
            store.owner,
            window,
            "pos-buyback:" + name,
            input,
            (captured) => work(saleFields(captured, keys)),
          );
        }),
    );
  handle("review", ["entry"], (d) => store.review(d.entry));
  handle("read", ["request", "passphrase"], (d) =>
    store.read(d.request, d.passphrase as string),
  );
  handle("prepare", ["command", "passphrase"], (d) =>
    store.prepare(d.command, d.passphrase as string),
  );
  handle("commit", ["id", "reviewed", "passphrase"], (d) =>
    store.commit(d.id, d.reviewed, d.passphrase as string),
  );
  handle("recover", ["id", "passphrase"], (d) =>
    store.recover(d.id, d.passphrase as string),
  );
  handle("abandon", ["id", "passphrase"], (d) =>
    store.abandon(d.id, d.passphrase as string),
  );
  handle("print", ["id", "language", "passphrase"], (d) =>
    printBuyback(store, d.id, d.language, d.passphrase as string, printer),
  );
  return () => {
    for (const name of [
      "review",
      "read",
      "prepare",
      "commit",
      "recover",
      "abandon",
      "print",
    ])
      ipcMain.removeHandler("pos-buyback:" + name);
  };
}
