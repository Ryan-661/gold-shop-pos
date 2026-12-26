import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type { LocalOwnerAuthority } from "../localOwner.js";
import type { PrinterRoutingResult } from "../../src/services/printerRouting.js";
import { PrinterRoutingError, type PrinterRoutingStore } from "./store.js";

async function apiResult<T>(
  work: () => T | Promise<T>,
): Promise<PrinterRoutingResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError)
      return { ok: false, error: "authorization_denied" };
    if (error instanceof PrinterRoutingError)
      return { ok: false, error: error.code };
    return { ok: false, error: "printer_routing_unavailable" };
  }
}

export function attachPrinterRoutingIpc(
  window: BrowserWindow,
  owner: LocalOwnerAuthority,
  store: PrinterRoutingStore,
  development: boolean,
): () => void {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };

  ipcMain.handle("pos-printers:read", (event) =>
    apiResult(() => {
      guard(event);
      return ownerSessionRequest(
        owner,
        window,
        "pos-printers:read",
        undefined,
        async () => ({
          config: store.read(),
          printers: await store.listPrinters(window),
        }),
      );
    }),
  );

  ipcMain.handle("pos-printers:save", (event, input: unknown) =>
    apiResult(() => {
      guard(event);
      return ownerSessionRequest(
        owner,
        window,
        "pos-printers:save",
        input,
        (captured) => store.write(captured),
      );
    }),
  );

  return () => {
    ipcMain.removeHandler("pos-printers:read");
    ipcMain.removeHandler("pos-printers:save");
  };
}
