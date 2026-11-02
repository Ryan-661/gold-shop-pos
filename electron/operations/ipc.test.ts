import { expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));

import { ipcMain } from "electron";
import { attachOperationsIpc, operationsApiResult } from "./ipc";
import { OperationsDeskStore } from "./store";

it("guards every operations IPC endpoint before payload access and redacts unexpected errors", async () => {
  const frame = { url: "pos://app/dashboard" },
    contents = { mainFrame: frame },
    window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;

  const store = Object.create(
      OperationsDeskStore.prototype,
    ) as OperationsDeskStore,
    readiness = vi.spyOn(store, "readiness"),
    inspect = vi.spyOn(store, "inspect"),
    getter = vi.fn();

  const detach = attachOperationsIpc(window, store, false),
    handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-2);

  expect(handlers.map(([channel]) => channel)).toEqual([
    "pos-operations:readiness",
    "pos-operations:inspect",
  ]);

  // Untrusted frame / non-mainFrame sender is denied before accessing payload properties.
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
  expect(readiness).not.toHaveBeenCalled();
  expect(inspect).not.toHaveBeenCalled();
  expect(getter).not.toHaveBeenCalled();

  // Trusted sender with accessor property on envelope is rejected without invoking accessor.
  const readinessHandler = handlers[0]![1];
  const inspectHandler = handlers[1]![1];

  expect(
    await readinessHandler(
      { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent,
      { unexpected: true },
    ),
  ).toEqual({ ok: false, error: "invalid_operations_input" });

  expect(
    await inspectHandler(
      { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent,
      Object.defineProperty({ request: {} }, "passphrase", { get: getter }),
    ),
  ).toEqual({ ok: false, error: "invalid_operations_input" });
  expect(getter).not.toHaveBeenCalled();

  expect(
    await inspectHandler(
      { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent,
      { request: {}, passphrase: 123 },
    ),
  ).toEqual({ ok: false, error: "authorization_denied" });

  // Unexpected internal messages never leak across IPC.
  expect(
    await operationsApiResult(() => {
      throw new Error("sensitive-internal-sqlite-detail");
    }),
  ).toEqual({ ok: false, error: "operations_storage_unavailable" });

  detach();
  expect(ipcMain.removeHandler).toHaveBeenCalledWith(
    "pos-operations:readiness",
  );
  expect(ipcMain.removeHandler).toHaveBeenCalledWith("pos-operations:inspect");
});
