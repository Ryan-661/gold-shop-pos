import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachSaleIpc, saleApiResult } from "./ipc";
import { JewelrySaleStore } from "./store";
import { SaleError } from "../../src/core/gold/jewelryCheckout";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization";
describe("sale sender, credential and error boundary", () => {
  it("rejects forged frames before touching payloads, storage or printing", async () => {
    const frame = { url: "pos://app/checkout" },
      contents = { mainFrame: frame };
    const window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
    const store = Object.create(JewelrySaleStore.prototype) as JewelrySaleStore;
    const operations = [
        vi.spyOn(store, "review"),
        vi.spyOn(store, "protect"),
        vi.spyOn(store, "finalize"),
        vi.spyOn(store, "recover"),
        vi.spyOn(store, "history"),
        vi.spyOn(store, "detail"),
      ],
      printer = vi.fn(async () => false);
    const detach = attachSaleIpc(window, store, false, printer),
      handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-8),
      hook = vi.fn(() => {
        throw new Error("synthetic-private-customer-credential");
      });
    expect(handlers.map(([name]) => name)).toEqual([
      "pos-sale:enabled",
      "pos-sale:review",
      "pos-sale:protect",
      "pos-sale:finalize",
      "pos-sale:recover",
      "pos-sale:history",
      "pos-sale:detail",
      "pos-sale:print",
    ]);
    const forged = {
      sender: contents,
      senderFrame: { url: frame.url },
    } as unknown as IpcMainInvokeEvent;
    for (const [name, handler] of handlers) {
      const request = Object.defineProperty({}, "request", { get: hook });
      if (name === "pos-sale:enabled")
        expect(() => handler(forged, request)).toThrow("authorization_denied");
      else
        expect(await handler(forged, request)).toEqual({
          ok: false,
          error: "authorization_denied",
        });
    }
    expect(hook).not.toHaveBeenCalled();
    for (const op of operations) expect(op).not.toHaveBeenCalled();
    expect(printer).not.toHaveBeenCalled();
    detach();
    expect(ipcMain.removeHandler).toHaveBeenCalledWith("pos-sale:print");
  });
  it("returns stable redacted errors without credentials or customer details", async () => {
    for (const [error, expected] of [
      [
        new Error("synthetic-private-customer-credential"),
        "sale_storage_unavailable",
      ],
      [new AuthorizationDeniedError(), "authorization_denied"],
      [new SaleError("sale_rate_changed"), "sale_rate_changed"],
    ] as const) {
      expect(
        await saleApiResult(() => {
          throw error;
        }),
      ).toEqual({ ok: false, error: expected });
    }
  });
});
