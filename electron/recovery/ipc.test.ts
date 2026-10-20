import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  app: { on: vi.fn(), removeListener: vi.fn() },
  dialog: {},
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachRecoveryIpc, recoveryResult } from "./ipc";
import { ProtectedRecoveryService } from "./service";
describe("recovery IPC boundary", () => {
  it("rejects wrong main frames before getters, dialogs, paths or credentials are accessed", async () => {
    const frame = { url: "pos://app/settings" },
      contents = { mainFrame: frame, on: vi.fn(), removeListener: vi.fn() };
    const window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
    const service = Object.create(
      ProtectedRecoveryService.prototype,
    ) as ProtectedRecoveryService;
    const detach = attachRecoveryIpc(window, service, false, false);
    const handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-5);
    expect(handlers).toHaveLength(5);
    const getter = vi.fn(() => {
      throw new Error("synthetic-private-credential");
    });
    for (const [, handler] of handlers)
      expect(
        await handler(
          {
            sender: contents,
            senderFrame: { url: frame.url },
          } as unknown as IpcMainInvokeEvent,
          Object.defineProperty({}, "passphrase", { get: getter }),
        ),
      ).toEqual({ ok: false, error: "authorization_denied" });
    expect(getter).not.toHaveBeenCalled();
    detach();
    expect(ipcMain.removeHandler).toHaveBeenCalledTimes(5);
  });
  it("redacts unexpected exceptions", async () => {
    expect(
      await recoveryResult(async () => {
        throw new Error("synthetic-secret-path-customer");
      }),
    ).toEqual({ ok: false, error: "recovery_failed" });
  });
});
