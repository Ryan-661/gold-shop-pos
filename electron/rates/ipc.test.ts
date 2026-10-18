import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { isRateSender, rateApiResult } from "./ipc";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization";
import { RateError } from "./store";

describe("rate IPC boundary", () => {
  function fixture(url = "pos://app/rates") {
    const frame = { url };
    const contents = { mainFrame: frame };
    return {
      window: {
        isDestroyed: () => false,
        webContents: contents,
      } as unknown as BrowserWindow,
      event: {
        sender: contents,
        senderFrame: frame,
      } as unknown as IpcMainInvokeEvent,
    };
  }
  it("accepts only the bound live window's exact main frame and origin", () => {
    const { window, event } = fixture();
    expect(isRateSender(event, window, false)).toBe(true);
    expect(
      isRateSender(
        { ...event, sender: {} } as IpcMainInvokeEvent,
        window,
        false,
      ),
    ).toBe(false);
    expect(
      isRateSender(
        {
          ...event,
          senderFrame: { url: "pos://app/rates" },
        } as IpcMainInvokeEvent,
        window,
        false,
      ),
    ).toBe(false);
    expect(isRateSender({ ...event, senderFrame: null }, window, false)).toBe(
      false,
    );
    expect(
      isRateSender(
        event,
        { ...window, isDestroyed: () => true } as BrowserWindow,
        false,
      ),
    ).toBe(false);
    for (const url of [
      "https://evil.invalid/",
      "file:///rates",
      "pos://other/rates",
      "http://127.0.0.1:5174/rates",
    ]) {
      const f = fixture(url);
      expect(isRateSender(f.event, f.window, false)).toBe(false);
    }
    const f = fixture("http://127.0.0.1:5174/rates");
    expect(isRateSender(f.event, f.window, true)).toBe(true);
  });
  it("returns only stable errors without credentials, source messages or causes", async () => {
    for (const [error, code] of [
      [new Error("synthetic-secret-verifier-path"), "rate_storage_unavailable"],
      [new AuthorizationDeniedError(), "authorization_denied"],
      [new RateError("rate_conflict"), "rate_conflict"],
    ] as const) {
      const result = await rateApiResult(() => {
        throw error;
      });
      expect(result).toEqual({ ok: false, error: code });
      expect(JSON.stringify(result)).not.toContain("synthetic-secret");
    }
  });
});
