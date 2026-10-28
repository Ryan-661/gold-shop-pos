import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachPostingIpc, postingResult } from "./ipc";
import type { OperationalPostingStore } from "./store";

describe("fixed operational-posting IPC", () => {
  it("rejects wrong frames and origins before reading any credential or action getter", async () => {
    const frame = { url: "pos://app/settings" },
      contents = { mainFrame: frame, executeJavaScript: vi.fn() };
    const window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
    const service = {
      setBrowserPending: vi.fn(),
    } as unknown as OperationalPostingStore;
    const detach = attachPostingIpc(window, service, false),
      calls = vi.mocked(ipcMain.handle).mock.calls.slice(-6);
    const getter = vi.fn(() => {
      throw new Error("synthetic-private-credential");
    });
    const bad = Object.defineProperty({}, "passphrase", { get: getter });
    for (const [, handler] of calls) {
      expect(
        await handler(
          {
            sender: contents,
            senderFrame: { url: frame.url },
          } as unknown as IpcMainInvokeEvent,
          bad,
        ),
      ).toEqual({ ok: false, error: "authorization_denied" });
      frame.url = "https://untrusted.invalid/settings";
      expect(
        await handler(
          {
            sender: contents,
            senderFrame: frame,
          } as unknown as IpcMainInvokeEvent,
          bad,
        ),
      ).toEqual({ ok: false, error: "authorization_denied" });
      frame.url = "pos://app/settings";
    }
    expect(getter).not.toHaveBeenCalled();
    detach();
    expect(vi.mocked(ipcMain.removeHandler).mock.calls.slice(-6)).toHaveLength(
      6,
    );
  });
  it("rejects accessors and extra enable/path/role fields on valid frames", async () => {
    const frame = { url: "pos://app/settings" },
      contents = { mainFrame: frame, executeJavaScript: vi.fn() };
    const window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
    const service = {
      setBrowserPending: vi.fn(),
      commit: vi.fn(),
    } as unknown as OperationalPostingStore;
    const detach = attachPostingIpc(window, service, false);
    const handler = vi
      .mocked(ipcMain.handle)
      .mock.calls.slice()
      .reverse()
      .find(([name]) => name === "pos-posting:commit")![1];
    const event = {
      sender: contents,
      senderFrame: frame,
    } as unknown as IpcMainInvokeEvent;
    const getter = vi.fn(() => "synthetic credential");
    for (const extra of [
      { enabled: true },
      { path: "C:\\not-allowed" },
      { role: "owner" },
    ])
      expect(
        await handler(event, {
          requestId: "x",
          passphrase: "synthetic credential",
          ...extra,
        }),
      ).toEqual({ ok: false, error: "posting_invalid" });
    expect(
      await handler(
        event,
        Object.defineProperty({ requestId: "x" }, "passphrase", {
          get: getter,
          enumerable: true,
        }),
      ),
    ).toEqual({ ok: false, error: "posting_invalid" });
    expect(getter).not.toHaveBeenCalled();
    expect(service.commit).not.toHaveBeenCalled();
    detach();
  });
  it("redacts unexpected exceptions", async () => {
    expect(
      await postingResult(() => {
        throw new Error("synthetic-secret-path-customer");
      }),
    ).toEqual({ ok: false, error: "posting_storage" });
  });
});
