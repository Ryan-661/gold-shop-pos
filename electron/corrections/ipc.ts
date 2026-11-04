import { ownerSessionRequest } from "../sessionRequest.js";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { CorrectionError } from "../../src/core/operations/ownerCorrections.js";
import { bookFields, BookError } from "../../src/core/operations/dailyBooks.js";
import type { CorrectionResult } from "../../src/services/ownerCorrections.js";
import type { OwnerCorrectionsStore } from "./store.js";
export async function correctionApiResult<T>(
  work: () => T | Promise<T>,
): Promise<CorrectionResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : e instanceof CorrectionError
            ? e.code
            : e instanceof BookError
              ? "invalid_correction"
              : "correction_storage_unavailable",
    };
  }
}
export function attachCorrectionIpc(
  window: BrowserWindow,
  store: OwnerCorrectionsStore,
  development: boolean,
) {
  const handle = (
    name: string,
    keys: readonly string[],
    work: (d: Record<string, unknown>) => unknown,
  ) =>
    ipcMain.handle(
      `pos-corrections:${name}`,
      (event: IpcMainInvokeEvent, input: unknown) =>
        correctionApiResult(() => {
          if (!isLocalMainFrameSender(event, window, development))
            throw new AuthorizationDeniedError();
          return ownerSessionRequest(
            store.owner,
            window,
            "pos-corrections:" + name,
            input,
            (captured) => work(bookFields(captured, keys)),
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
    for (const n of ["read", "prepare", "commit", "recover", "abandon"])
      ipcMain.removeHandler(`pos-corrections:${n}`);
  };
}
