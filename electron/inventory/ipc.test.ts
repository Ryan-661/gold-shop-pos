import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachInventoryIpc, inventoryApiResult } from "./ipc";
import { InventoryStore, InventoryError } from "./store";
import { InventoryInputError } from "../../src/core/gold/inventoryRegistration";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization";

describe("inventory narrow IPC", () => {
  it("guards every endpoint before reading payloads or reaching storage", async () => {
    const frame = { url: "pos://app/inventory" };
    const contents = { mainFrame: frame };
    const window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
    const store = Object.create(InventoryStore.prototype) as InventoryStore;
    const list = vi.spyOn(store, "list"),
      detail = vi.spyOn(store, "detail"),
      register = vi.spyOn(store, "register");
    const detach = attachInventoryIpc(window, store, false);
    const handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-7);
    expect(handlers.map(([name]) => name)).toEqual([
      "pos-inventory:list",
      "pos-inventory:detail",
      "pos-inventory:resolve",
      "pos-inventory:register",
      "pos-inventory:register-bulk",
      "pos-inventory:save-template",
      "pos-inventory:print-tags",
    ]);
    const hook = vi.fn(() => {
      throw new Error("synthetic-private");
    });
    for (const [, handler] of handlers) {
      expect(
        await handler(
          {
            sender: contents,
            senderFrame: { url: frame.url },
          } as unknown as IpcMainInvokeEvent,
          Object.defineProperty({}, "request", { get: hook }),
        ),
      ).toEqual({ ok: false, error: "authorization_denied" });
    }
    expect(hook).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    detach();
    expect(ipcMain.removeHandler).toHaveBeenCalledWith(
      "pos-inventory:register",
    );
  });
  it("redacts unexpected errors and fields", async () => {
    for (const [error, expected] of [
      [
        new Error("synthetic-secret"),
        { ok: false, error: "inventory_storage_unavailable" },
      ],
      [
        new AuthorizationDeniedError(),
        { ok: false, error: "authorization_denied" },
      ],
      [
        new InventoryError("inventory_conflict"),
        { ok: false, error: "inventory_conflict" },
      ],
      [
        new InventoryInputError("synthetic-secret"),
        { ok: false, error: "invalid_inventory_input", field: "record" },
      ],
      [
        new InventoryInputError("netGold"),
        { ok: false, error: "invalid_inventory_input", field: "netGold" },
      ],
    ] as const)
      expect(
        await inventoryApiResult(() => {
          throw error;
        }),
      ).toEqual(expected);
  });
  it("passes only allowlisted traditional components for measurement errors", async () => {
    for (const component of ["kyattha", "pae", "yway"] as const) {
      expect(
        await inventoryApiResult(() => {
          throw new InventoryInputError("netGold", component);
        }),
      ).toEqual({
        ok: false,
        error: "invalid_inventory_input",
        field: "netGold",
        component,
      });
    }
    for (const [field, component] of [
      ["title", "yway"],
      ["netGold", "synthetic-secret"],
    ] as const) {
      expect(
        await inventoryApiResult(() => {
          throw new InventoryInputError(field, component as never);
        }),
      ).toEqual({ ok: false, error: "invalid_inventory_input", field });
    }
  });
});
