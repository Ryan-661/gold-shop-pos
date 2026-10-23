import { expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachCorrectionIpc, correctionApiResult } from "./ipc";
import { OwnerCorrectionsStore } from "./store";
it("guards every endpoint before payload access and preserves redacted errors", async () => {
  const frame = { url: "pos://app/corrections" },
    contents = { mainFrame: frame },
    window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
  const store = Object.create(
      OwnerCorrectionsStore.prototype,
    ) as OwnerCorrectionsStore,
    read = vi.spyOn(store, "read"),
    write = vi.spyOn(store, "commit"),
    getter = vi.fn();
  const detach = attachCorrectionIpc(window, store, false),
    handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-5);
  expect(handlers).toHaveLength(5);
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
  }
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(getter).not.toHaveBeenCalled();
  const handler = handlers[0]![1];
  expect(
    await handler(
      { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent,
      Object.defineProperty({ request: {} }, "passphrase", { get: getter }),
    ),
  ).toEqual({ ok: false, error: "invalid_correction" });
  expect(getter).not.toHaveBeenCalled();
  expect(
    await correctionApiResult(() => {
      throw new Error("synthetic-credential-detail");
    }),
  ).toEqual({ ok: false, error: "correction_storage_unavailable" });
  detach();
  expect(ipcMain.removeHandler).toHaveBeenCalledTimes(5);
});
