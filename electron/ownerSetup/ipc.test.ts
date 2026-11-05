import { afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { PackagedOwnerSetup } from "./model";
const electron = vi.hoisted(() => ({
  handle: vi.fn(),
  removeHandler: vi.fn(),
}));
vi.mock("electron", () => ({ ipcMain: electron }));
import { attachOwnerSetupIpc } from "./ipc";
afterEach(() => vi.clearAllMocks());
function fixture() {
  const frame = { url: "pos://app/" },
    contents = { mainFrame: frame, isDestroyed: () => false },
    window = Object.assign(new EventEmitter(), {
      webContents: contents,
      isDestroyed: () => false,
    }),
    service = {
      busy: false,
      info: vi.fn(() => ({ code: "ready" })),
      enroll: vi.fn(async () => ({ code: "setup_success" })),
    };
  const dispose = attachOwnerSetupIpc(
    window as unknown as BrowserWindow,
    service as unknown as PackagedOwnerSetup,
  );
  const event = {
    sender: contents,
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent;
  const call = (name: string, e = event) =>
    electron.handle.mock.calls.find(
      ([key]) => key === "pos-owner-setup:" + name,
    )![1](e, {});
  return { frame, contents, window, service, dispose, event, call };
}
it("accepts only the dedicated local main frame", async () => {
  const f = fixture();
  expect(f.call("inspect")).toEqual({ code: "ready" });
  expect(await f.call("enroll")).toEqual({ code: "setup_success" });
  f.dispose();
});
it.each(["foreign window", "subframe", "foreign origin"])(
  "rejects %s before enrollment or inspection",
  async (kind) => {
    const f = fixture();
    const event = { ...f.event };
    if (kind === "foreign window") Object.assign(event, { sender: {} });
    if (kind === "subframe")
      Object.assign(event, { senderFrame: { url: "pos://app/" } });
    if (kind === "foreign origin") f.frame.url = "https://example.invalid/";
    expect(() => f.call("inspect", event)).toThrow("setup_denied");
    expect(await f.call("enroll", event)).toEqual({
      code: "setup_input_invalid",
    });
    expect(f.service.info).not.toHaveBeenCalled();
    expect(f.service.enroll).not.toHaveBeenCalled();
    f.dispose();
  },
);
it("prevents closing during enrollment and detaches remaining handlers/listeners on close", () => {
  const f = fixture(),
    preventDefault = vi.fn();
  f.window.emit("close", { preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
  f.service.busy = true;
  f.window.emit("close", { preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  f.window.emit("closed");
  expect(f.window.listenerCount("close")).toBe(0);
  expect(f.window.listenerCount("closed")).toBe(0);
  expect(electron.removeHandler.mock.calls.flat()).toEqual([
    "pos-owner-setup:inspect",
    "pos-owner-setup:enroll",
  ]);
  expect(() => f.dispose()).not.toThrow();
});
