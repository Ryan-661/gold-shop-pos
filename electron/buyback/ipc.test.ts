import { expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
vi.mock("../sales/printing", () => ({ savedDocumentWindow: vi.fn() }));
import { ipcMain } from "electron";
import { attachBuybackIpc, buybackApiResult } from "./ipc";
import { CustomerBuybackStore } from "./store";
it("guards every fixed buyback endpoint before payload access and rejects accessors/unknown authority", async () => {
  const frame = { url: "pos://app/buy-gold" },
    contents = { mainFrame: frame },
    window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
  const store = Object.create(
      CustomerBuybackStore.prototype,
    ) as CustomerBuybackStore,
    getter = vi.fn();
  const methods = [
    vi.spyOn(store, "review"),
    vi.spyOn(store, "read"),
    vi.spyOn(store, "prepare"),
    vi.spyOn(store, "commit"),
    vi.spyOn(store, "recover"),
    vi.spyOn(store, "abandon"),
    vi.spyOn(store, "detail"),
  ];
  const detach = attachBuybackIpc(window, store, false),
    handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-7);
  expect(handlers.map(([name]) => name)).toEqual(
    ["review", "read", "prepare", "commit", "recover", "abandon", "print"].map(
      (name) => "pos-buyback:" + name,
    ),
  );
  for (const [, handler] of handlers) {
    expect(
      await handler(
        {
          sender: contents,
          senderFrame: { url: frame.url },
        } as unknown as IpcMainInvokeEvent,
        Object.defineProperty({}, "passphrase", { get: getter }),
      ),
    ).toEqual({ ok: false, error: "authorization_denied" });
    expect(
      await handler(
        {
          sender: contents,
          senderFrame: frame,
        } as unknown as IpcMainInvokeEvent,
        Object.defineProperty({}, "passphrase", { get: getter }),
      ),
    ).toEqual({ ok: false, error: "invalid_buyback" });
  }
  expect(getter).not.toHaveBeenCalled();
  for (const method of methods) expect(method).not.toHaveBeenCalled();
  expect(
    await handlers[0]![1](
      { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent,
      { entry: {}, owner: true },
    ),
  ).toEqual({ ok: false, error: "invalid_buyback" });
  expect(
    await buybackApiResult(() => {
      throw Error("synthetic_secret_credential_and_sql");
    }),
  ).toEqual({ ok: false, error: "buyback_storage_unavailable" });
  detach();
  for (const [name] of handlers)
    expect(ipcMain.removeHandler).toHaveBeenCalledWith(name);
});
