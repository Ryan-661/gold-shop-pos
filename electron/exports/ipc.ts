import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { saleFields } from "../../src/core/gold/jewelryCheckout.js";
import type { CsvExportResult } from "../../src/services/csvExport.js";
import { CsvExportError, type CsvExportService } from "./service.js";

async function apiResult<T>(
  work: () => T | Promise<T>,
): Promise<CsvExportResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError)
      return { ok: false, error: "authorization_denied" };
    if (error instanceof CsvExportError)
      return { ok: false, error: error.code };
    return { ok: false, error: "export_storage_unavailable" };
  }
}

export function attachCsvExportIpc(
  window: BrowserWindow,
  service: CsvExportService,
  development: boolean,
): () => void {
  ipcMain.handle(
    "pos-export:csv",
    (event: IpcMainInvokeEvent, input: unknown) =>
      apiResult(() => {
        if (!isLocalMainFrameSender(event, window, development))
          throw new AuthorizationDeniedError();
        return ownerSessionRequest(
          service.owner,
          window,
          "pos-export:csv",
          input,
          (captured) => {
            const d = saleFields(captured, ["request", "passphrase"]);
            return service.exportCsv(window, d.request, d.passphrase as string);
          },
        );
      }),
  );

  return () => {
    ipcMain.removeHandler("pos-export:csv");
  };
}
