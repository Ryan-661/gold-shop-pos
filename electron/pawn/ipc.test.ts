import { expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachPawnIpc, pawnApiResult } from "./ipc";
import { PawnStore } from "./store";
import { PawnError } from "../../src/core/pawn/desk";
it("guards every endpoint before reading payloads, rejecting foreign frames and accessors without touching trusted storage", async () => {
  const frame = { url: "pos://app/pawn" },
    contents = { mainFrame: frame },
    window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
  const store = Object.create(PawnStore.prototype) as PawnStore,
    read = vi.spyOn(store, "list"),
    write = vi.spyOn(store, "commit"),
    getter = vi.fn();
  const detach = attachPawnIpc(window, store, false);
  const handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-10);
  expect(handlers).toHaveLength(10);
  for (const [name, handler] of handlers) {
    const work = () =>
      handler(
        {
          sender: contents,
          senderFrame: { url: frame.url },
        } as unknown as IpcMainInvokeEvent,
        Object.defineProperty({}, "passphrase", { get: getter }),
      );
    if (name.endsWith(":status")) expect(work).toThrow("authorization_denied");
    else
      expect(await work()).toEqual({
        ok: false,
        error: "authorization_denied",
        field: "record",
      });
  }
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(getter).not.toHaveBeenCalled();
  detach();
  expect(ipcMain.removeHandler).toHaveBeenCalledTimes(10);
});
it("redacts unexpected details and only returns supported field metadata", async () => {
  expect(
    await pawnApiResult(() => {
      throw new Error("synthetic-private-value");
    }),
  ).toEqual({ ok: false, error: "pawn_storage_unavailable", field: "record" });
  expect(
    await pawnApiResult(() => {
      throw new PawnError("invalid_pawn_input", "netGold.yway");
    }),
  ).toEqual({ ok: false, error: "invalid_pawn_input", field: "netGold.yway" });
  expect(
    await pawnApiResult(() => {
      throw new PawnError("invalid_pawn_input", "synthetic-private-value");
    }),
  ).toEqual({ ok: false, error: "invalid_pawn_input", field: "record" });
});
