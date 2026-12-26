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
import { savedDocumentWindow } from "../sales/printing.js";
import { stocktakingHtml } from "../../src/core/stocktakingReport.js";
import type { ShopProfileDraft } from "../../src/core/shopProfile.js";
import type { OwnerSessions } from "../ownerSession.js";
import { printA5Window } from "../printers/print.js";
import type { ShopProfileStore } from "../shopProfile/store.js";
import type { PrinterRoutingStore } from "../printers/store.js";
export async function printStocktaking(
  count: StockCount,
  language: "en" | "my",
  sessions?: OwnerSessions,
  live = false,
  shopProfile?: ShopProfileDraft | null,
  routing?: PrinterRoutingStore,
) {
  const doc = await savedDocumentWindow(`stocktaking-${count.id}`, (font) =>
    stocktakingHtml(count, language, font, live, shopProfile),
  );
  return printA5Window(doc, sessions, routing);
}
export function attachStocktakingIpc(
  window: BrowserWindow,
  store: StocktakingStore,
  development: boolean,
  printer = printStocktaking,
  shopProfile?: ShopProfileStore,
  routing?: PrinterRoutingStore,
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
              shopProfile?.read() ?? null,
              routing,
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
