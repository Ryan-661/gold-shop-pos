import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { saleFields, SaleError } from "../../src/core/gold/jewelryCheckout.js";
import { ExpenseError } from "../../src/core/operations/shopExpenses.js";
import type { ExpenseResult } from "../../src/services/shopExpenses.js";
import type { ShopExpenseStore } from "./store.js";

export async function expenseApiResult<T>(
  work: () => T | Promise<T>,
): Promise<ExpenseResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : error instanceof ExpenseError
            ? error.code
            : error instanceof SaleError
              ? "invalid_expense_input"
              : "expense_storage_unavailable",
    };
  }
}

export function attachExpenseIpc(
  window: BrowserWindow,
  store: ShopExpenseStore,
  development: boolean,
): () => void {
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

  return () => {
    for (const name of ["read", "prepare", "commit", "recover", "abandon"])
      ipcMain.removeHandler("pos-expenses:" + name);
  };
}
