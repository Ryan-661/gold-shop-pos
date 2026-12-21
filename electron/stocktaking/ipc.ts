import { ipcMain, type BrowserWindow } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  inventoryData,
  inventoryFields,
} from "../../src/core/gold/inventoryRegistration.js";
import { StocktakingError } from "../../src/core/stocktaking.js";
import type { StocktakingStore } from "./store.js";
import type { StockCount } from "../../src/core/stocktaking.js";
import { savedDocumentWindow, guardPrintSession } from "../sales/printing.js";
import { stocktakingHtml } from "../../src/core/stocktakingReport.js";
import type { OwnerSessions } from "../ownerSession.js";
export async function printStocktaking(
  count: StockCount,
  language: "en" | "my",
  sessions?: OwnerSessions,
  live = false,
) {
  const doc = await savedDocumentWindow(`stocktaking-${count.id}`, (font) =>
    stocktakingHtml(count, language, font, live),
  );
  let detach = () => {};
  try {
    detach = guardPrintSession(doc, sessions);
    return await new Promise<boolean>((resolve) => {
      doc.once("closed", () => resolve(false));
      doc.webContents.print(
        { silent: false, pageSize: "A5", printBackground: true },
        (ok) => resolve(ok),
      );
    });
  } finally {
    detach();
    if (!doc.isDestroyed()) doc.destroy();
  }
}
export function attachStocktakingIpc(
  window: BrowserWindow,
  store: StocktakingStore,
  development: boolean,
  printer = printStocktaking,
) {
  for (const name of ["list", "detail", "recover", "write", "print"] as const)
    ipcMain.handle(`pos-stocktaking:${name}`, async (event, input: unknown) => {
      try {
        if (!isLocalMainFrameSender(event, window, development))
          throw new AuthorizationDeniedError();
        const value = await ownerSessionRequest(
          store.owner,
          window,
          `pos-stocktaking:${name}`,
          input,
          async (captured) => {
            if (name === "list") {
              if (captured !== undefined) throw new StocktakingError();
              return store.list();
            }
            if (name === "detail") {
              if (typeof captured !== "string") throw new StocktakingError();
              return store.detail(captured);
            }
            if (name === "write") return store.write(captured);
            if (name === "recover") return store.recover(captured);
            const d = inventoryFields(inventoryData(captured), [
              "id",
              "language",
            ]);
            if (
              typeof d.id !== "string" ||
              (d.language !== "en" && d.language !== "my")
            )
              throw new StocktakingError();
            return printer(
              await store.detail(d.id),
              d.language,
              store.owner.sessions,
              store.owner.isLiveOperational(),
            );
          },
        );
        return { ok: true, value };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof AuthorizationDeniedError
              ? "authorization_denied"
              : error instanceof StocktakingError
                ? error.code
                : "stocktaking_unavailable",
        };
      }
    });
  return () => {
    for (const n of ["list", "detail", "recover", "write", "print"])
      ipcMain.removeHandler(`pos-stocktaking:${n}`);
  };
}
