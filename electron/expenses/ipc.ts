import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { SaleError, saleFields } from "../../src/core/gold/jewelryCheckout.js";
import { expenseVoucherHtml } from "../../src/core/operations/expenseVoucher.js";
import {
  ExpenseError,
  expenseFail,
} from "../../src/core/operations/shopExpenses.js";
import type { ExpenseResult } from "../../src/services/shopExpenses.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { guardPrintSession, savedDocumentWindow } from "../sales/printing.js";
import { ownerSessionRequest } from "../sessionRequest.js";
import type { ShopExpenseStore } from "./store.js";

export async function expenseApiResult<T>(
  work: () => T | Promise<T>,
): Promise<ExpenseResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : e instanceof ExpenseError
            ? e.code
            : e instanceof SaleError
              ? "invalid_expense"
              : "expense_storage_unavailable",
    };
  }
}

export async function printExpense(
  store: ShopExpenseStore,
  id: unknown,
  language: unknown,
  credential: string,
  printer?: (window: BrowserWindow) => Promise<boolean>,
) {
  if (language !== "en" && language !== "my") return expenseFail();
  const record = await store.detail(id, credential, true);
  const window = await savedDocumentWindow(
    "expense-print-" + record.id,
    (font) => expenseVoucherHtml(record, language, font),
  );
  let detach = () => {};
  try {
    detach = guardPrintSession(window, store.owner.sessions);
    const success = printer
      ? await printer(window)
      : await new Promise<boolean>((resolve) =>
          window.webContents.print(
            { silent: false, pageSize: "A5", printBackground: true },
            (ok) => resolve(ok),
          ),
        );
    return success ? ("printed" as const) : ("cancelled" as const);
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}

export function attachExpenseIpc(
  window: BrowserWindow,
  store: ShopExpenseStore,
  development: boolean,
  printer?: (window: BrowserWindow) => Promise<boolean>,
) {
  const handle = (
    name: string,
    keys: readonly string[],
    work: (d: Record<string, unknown>) => unknown,
  ) =>
    ipcMain.handle(
      "pos-expenses:" + name,
      (event: IpcMainInvokeEvent, input: unknown) =>
        expenseApiResult(() => {
          if (!isLocalMainFrameSender(event, window, development))
            throw new AuthorizationDeniedError();
          return ownerSessionRequest(
            store.owner,
            window,
            "pos-expenses:" + name,
            input,
            (captured) => work(saleFields(captured, keys)),
          );
        }),
    );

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
    printExpense(store, d.id, d.language, d.passphrase as string, printer),
  );

  return () => {
    for (const name of [
      "read",
      "prepare",
      "commit",
      "recover",
      "abandon",
      "print",
    ])
      ipcMain.removeHandler("pos-expenses:" + name);
  };
}
