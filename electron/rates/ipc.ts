import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender as isRateSender } from "../ipcSender.js";
export { isLocalMainFrameSender as isRateSender } from "../ipcSender.js";
import { copyData, record } from "../../src/core/gold/shopRateEvidence.js";
import { keys } from "../../src/core/gold/shopRatePlanEvidence.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type {
  RateApiResult,
  RateSlot,
  RateWriteRequest,
} from "../../src/services/goldRateManagement.js";
import { GoldRateStore, RateError } from "./store.js";

export async function rateApiResult<T>(
  operation: () => T | Promise<T>,
): Promise<RateApiResult<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError)
      return { ok: false, error: "authorization_denied" };
    if (error instanceof RateError) return { ok: false, error: error.code };
    return { ok: false, error: "rate_storage_unavailable" };
  }
}
/** Registers only for the host's own main frame, never a generic renderer endpoint. */
export function attachRateIpc(
  window: BrowserWindow,
  store: GoldRateStore,
  development: boolean,
): () => void {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isRateSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  ipcMain.handle("pos-rates:read", (event) =>
    rateApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-rates:read",
        undefined,
        () => store.read(),
      );
    }),
  );
  ipcMain.handle("pos-rates:history", (event, input: unknown) =>
    rateApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-rates:history",
        input,
        (captured) => store.history(captured as RateSlot),
      );
    }),
  );
  ipcMain.handle("pos-rates:write", (event, input: unknown) =>
    rateApiResult(async () => {
      guard(event);
      let data: Record<string, unknown>;
      try {
        data = record(copyData(input));
        keys(data, ["request", "passphrase"]);
      } catch {
        throw new RateError("invalid_rate_request");
      }
      const result = await ownerSessionRequest(
        store.owner,
        window,
        "pos-rates:write",
        data,
        (captured) => {
          const d = record(captured);
          return store.write(
            d.request as RateWriteRequest,
            d.passphrase as string,
          );
        },
      );
      if (!result.replayed && !window.isDestroyed())
        window.webContents.send("pos-rates:changed");
      return result;
    }),
  );
  return () => {
    for (const channel of [
      "pos-rates:read",
      "pos-rates:history",
      "pos-rates:write",
    ])
      ipcMain.removeHandler(channel);
  };
}
