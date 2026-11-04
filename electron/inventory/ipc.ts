import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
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
import type {
  InventoryListRequest,
  InventoryRegisterRequest,
  InventoryResult,
} from "../../src/services/inventory.js";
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
  return () => {
    for (const name of ["list", "detail", "register"])
      ipcMain.removeHandler(`pos-inventory:${name}`);
  };
}
