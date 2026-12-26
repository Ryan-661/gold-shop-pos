import { ownerSessionRequest } from "../sessionRequest.js";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  ExchangeError,
  exchangeFail,
} from "../../src/core/gold/goldExchange.js";
import { saleFields, SaleError } from "../../src/core/gold/jewelryCheckout.js";
import type { ExchangeResult } from "../../src/services/goldExchange.js";
import type { GoldExchangeStore } from "./store.js";
import { savedDocumentWindow, guardPrintSession } from "../sales/printing.js";
import { exchangeStatementHtml } from "../../src/core/gold/exchangeStatement.js";
import { printA5Window } from "../printers/print.js";
import type { ShopProfileStore } from "../shopProfile/store.js";
import type { PrinterRoutingStore } from "../printers/store.js";
export async function exchangeApiResult<T>(
  work: () => T | Promise<T>,
): Promise<ExchangeResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : e instanceof ExchangeError
            ? e.code
            : e instanceof SaleError
              ? "invalid_exchange"
              : "exchange_storage_unavailable",
    };
  }
}
export async function printExchange(
  store: GoldExchangeStore,
  id: unknown,
  language: unknown,
  credential: string,
  printer?: (w: BrowserWindow) => Promise<boolean>,
  shopProfile?: ShopProfileStore,
  routing?: PrinterRoutingStore,
) {
  if (language !== "en" && language !== "my") return exchangeFail();
  const record = await store.detail(id, credential, true),
    live = store.owner.isLiveOperational(),
    profile = shopProfile?.read() ?? null,
    window = await savedDocumentWindow("exchange-print-" + record.id, (font) =>
      exchangeStatementHtml(record, language, font, live, profile),
    );
  if (!printer) {
    const ok = await printA5Window(window, store.owner.sessions, routing);
    return ok ? ("printed" as const) : ("cancelled" as const);
  }
  let detach = () => {};
  try {
    detach = guardPrintSession(window, store.owner.sessions);
    const ok = await printer(window);
    return ok ? ("printed" as const) : ("cancelled" as const);
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}
export function attachExchangeIpc(
  window: BrowserWindow,
  store: GoldExchangeStore,
  development: boolean,
  printer?: (w: BrowserWindow) => Promise<boolean>,
  shopProfile?: ShopProfileStore,
  routing?: PrinterRoutingStore,
) {
  const handle = (
    name: string,
    keys: readonly string[],
    work: (d: Record<string, unknown>) => unknown,
  ) =>
    ipcMain.handle(
      "pos-exchange:" + name,
      (event: IpcMainInvokeEvent, input: unknown) =>
        exchangeApiResult(() => {
          if (!isLocalMainFrameSender(event, window, development))
            throw new AuthorizationDeniedError();
          return ownerSessionRequest(
            store.owner,
            window,
            "pos-exchange:" + name,
            input,
            (captured) => work(saleFields(captured, keys)),
          );
        }),
    );
  handle("review", ["request"], (d) => store.review(d.request));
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
    printExchange(
      store,
      d.id,
      d.language,
      d.passphrase as string,
      printer,
      shopProfile,
      routing,
    ),
  );
  return () => {
    for (const n of [
      "review",
      "read",
      "prepare",
      "commit",
      "recover",
      "abandon",
      "print",
    ])
      ipcMain.removeHandler("pos-exchange:" + n);
  };
}
