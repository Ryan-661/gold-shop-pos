import { afterEach, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { StocktakingStore } from "./store";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization";
const handlers = vi.hoisted(
  () =>
    new Map<string, (e: IpcMainInvokeEvent, v?: unknown) => Promise<unknown>>(),
);
vi.mock("electron", () => ({
  ipcMain: {
    handle: (
      key: string,
      f: (e: IpcMainInvokeEvent, v?: unknown) => Promise<unknown>,
    ) => handlers.set(key, f),
    removeHandler: (key: string) => handlers.delete(key),
  },
  BrowserWindow: vi.fn(),
}));
import { attachStocktakingIpc } from "./ipc";
afterEach(() => {
  handlers.clear();
});
it("rejects other origins/frames before access, uses owner request binding, and detaches every fixed handler", async () => {
  const frame = { url: "pos://app/" },
    contents = { mainFrame: frame },
    window = {
      isDestroyed: () => false,
      webContents: contents,
      id: 41,
    } as unknown as BrowserWindow;
  const list = vi.fn(async () => []),
    request = vi.fn(
      async (
        _id: number,
        _channel: string,
        input: unknown,
        work: (v: unknown) => unknown,
      ) => work(input),
    );
  const store = {
    list,
    owner: { sessions: { request } },
    detail: vi.fn(),
    recover: vi.fn(),
    write: vi.fn(),
  } as unknown as StocktakingStore;
  const detach = attachStocktakingIpc(window, store, false),
    event = {
      sender: contents,
      senderFrame: frame,
    } as unknown as IpcMainInvokeEvent;
  expect(
    await handlers.get("pos-stocktaking:list")!({
      ...event,
      senderFrame: { url: "https://example.invalid" },
    } as IpcMainInvokeEvent),
  ).toEqual({ ok: false, error: "authorization_denied" });
  expect(list).not.toHaveBeenCalled();
  expect(await handlers.get("pos-stocktaking:list")!(event)).toEqual({
    ok: true,
    value: [],
  });
  expect(request.mock.calls[0]!.slice(0, 2)).toEqual([
    41,
    "pos-stocktaking:list",
  ]);
  list.mockRejectedValue(new AuthorizationDeniedError());
  expect(await handlers.get("pos-stocktaking:list")!(event)).toEqual({
    ok: false,
    error: "authorization_denied",
  });
  detach();
  expect(handlers.size).toBe(0);
  detach();
});
