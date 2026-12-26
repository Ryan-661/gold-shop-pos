import {
  dialog,
  ipcMain,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from "electron";
import { basename } from "node:path";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  inventoryData,
  inventoryFields,
  InventoryInputError,
  inventoryMeasurementNames,
  inventoryTraditionalComponents,
} from "../../src/core/gold/inventoryRegistration.js";
import { inventoryImportTemplateCsv } from "../../src/core/gold/inventoryCsvImport.js";
import type {
  JewelryTagLayout,
  JewelryTagPrintItem,
  JewelryTagSymbology,
} from "../../src/core/gold/jewelryTagPrint.js";
import type {
  InventoryListRequest,
  InventoryRegisterRequest,
  InventoryResult,
} from "../../src/services/inventory.js";
import { isUnsafeExportPath, writeFileAtomically } from "../exports/service.js";
import type { PrinterRoutingStore } from "../printers/store.js";
import type { ShopProfileStore } from "../shopProfile/store.js";
import { printJewelryTags } from "./printing.js";
import { InventoryError, type InventoryStore } from "./store.js";

export async function inventoryApiResult<T>(
  operation: () => T | Promise<T>,
): Promise<InventoryResult<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError)
      return { ok: false, error: "authorization_denied" };
    if (error instanceof InventoryError)
      return { ok: false, error: error.code };
    if (error instanceof InventoryInputError) {
      const field = [
        "title",
        "source",
        "purityId",
        "gross",
        "stone",
        "netGold",
        "measurements",
        "location",
        "supplierNote",
        "note",
        "workshopCostMmk",
        "makingYway",
        "profitYway",
        "search",
        "tagCode",
      ].includes(error.field)
        ? error.field
        : "record";
      const component =
        inventoryMeasurementNames.some((name) => name === field) &&
        inventoryTraditionalComponents.some((name) => name === error.component)
          ? error.component
          : undefined;
      return {
        ok: false,
        error: "invalid_inventory_input",
        field,
        ...(component === undefined ? {} : { component }),
      };
    }
    return { ok: false, error: "inventory_storage_unavailable" };
  }
}
export function attachInventoryIpc(
  window: BrowserWindow,
  store: InventoryStore,
  development: boolean,
  profileDir?: string,
  shopProfile?: ShopProfileStore,
  routing?: PrinterRoutingStore,
): () => void {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  ipcMain.handle("pos-inventory:list", (event, input: unknown) =>
    inventoryApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:list",
        input,
        (captured) => store.list(captured as InventoryListRequest),
      );
    }),
  );
  ipcMain.handle("pos-inventory:detail", (event, input: unknown) =>
    inventoryApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:detail",
        input,
        (captured) => store.detail(captured as string),
      );
    }),
  );
  ipcMain.handle("pos-inventory:resolve", (event, input: unknown) =>
    inventoryApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:resolve",
        input,
        (captured) => store.resolveByCode(captured),
      );
    }),
  );
  ipcMain.handle("pos-inventory:register", (event, input: unknown) =>
    inventoryApiResult(() => {
      guard(event);
      const data = inventoryFields(inventoryData(input), [
        "request",
        "passphrase",
      ]);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:register",
        data,
        (captured) => {
          const d = inventoryFields(captured, ["request", "passphrase"]);
          return store.register(
            d.request as InventoryRegisterRequest,
            d.passphrase as string,
          );
        },
      );
    }),
  );
  ipcMain.handle("pos-inventory:register-bulk", (event, input: unknown) =>
    inventoryApiResult(() => {
      guard(event);
      const data = inventoryFields(inventoryData(input), [
        "request",
        "passphrase",
      ]);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:register-bulk",
        data,
        (captured) => {
          const d = inventoryFields(captured, ["request", "passphrase"]);
          return store.registerBulk(d.request, d.passphrase as string);
        },
      );
    }),
  );
  ipcMain.handle("pos-inventory:save-template", (event) =>
    inventoryApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:save-template",
        undefined,
        async () => {
          const result = await dialog.showSaveDialog(window, {
            title: "Save Opening Stock CSV Template",
            defaultPath: "goldshop-opening-stock-template.csv",
            filters: [{ name: "CSV (UTF-8)", extensions: ["csv"] }],
          });
          if (result.canceled || !result.filePath) {
            return { status: "cancelled" as const, fileName: null };
          }
          if (profileDir && isUnsafeExportPath(result.filePath, profileDir)) {
            throw new InventoryError("inventory_storage_unavailable");
          }
          writeFileAtomically(result.filePath, inventoryImportTemplateCsv());
          return {
            status: "saved" as const,
            fileName: basename(result.filePath),
          };
        },
      );
    }),
  );
  ipcMain.handle("pos-inventory:print-tags", (event, input: unknown) =>
    inventoryApiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-inventory:print-tags",
        input,
        async (captured) => {
          const raw = inventoryData(captured);
          if (typeof raw !== "object" || raw === null || Array.isArray(raw))
            throw new InventoryInputError("record");
          const obj = raw as Record<string, unknown>;
          const allowed = new Set([
            "itemIdsCsv",
            "layout",
            "symbology",
            "language",
            "startOffset",
          ]);
          for (const key of Object.keys(obj)) {
            if (!allowed.has(key)) throw new InventoryInputError("record");
          }
          if (typeof obj.itemIdsCsv !== "string")
            throw new InventoryInputError("record");
          const itemIds = obj.itemIdsCsv
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          if (itemIds.length === 0 || itemIds.length > 60)
            throw new InventoryInputError("record");
          if (obj.layout !== "thermal_rattail" && obj.layout !== "a4_sheet")
            throw new InventoryInputError("record");
          if (obj.symbology !== "qr" && obj.symbology !== "code128")
            throw new InventoryInputError("record");
          if (obj.language !== "en" && obj.language !== "my")
            throw new InventoryInputError("record");
          let startOffset = 0;
          if (obj.startOffset !== undefined) {
            if (
              typeof obj.startOffset !== "number" ||
              !Number.isInteger(obj.startOffset) ||
              obj.startOffset < 0 ||
              obj.startOffset > 29
            )
              throw new InventoryInputError("record");
            startOffset = obj.startOffset;
          }
          const entries: JewelryTagPrintItem[] = itemIds.map((itemId) => {
            const detail = store.detail(itemId);
            return {
              item: detail.item,
              tagCode: detail.tag?.tagCode ?? detail.item.lookupCode,
            };
          });
          const printed = await printJewelryTags(
            entries,
            {
              layout: obj.layout as JewelryTagLayout,
              symbology: obj.symbology as JewelryTagSymbology,
              language: obj.language,
              startOffset,
              shopProfile: shopProfile?.read() ?? null,
            },
            store.owner.sessions,
            routing,
          );
          return { printed };
        },
      );
    }),
  );
  return () => {
    for (const name of [
      "list",
      "detail",
      "resolve",
      "register",
      "register-bulk",
      "save-template",
      "print-tags",
    ])
      ipcMain.removeHandler(`pos-inventory:${name}`);
  };
}
