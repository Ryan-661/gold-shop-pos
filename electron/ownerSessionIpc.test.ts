import { afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { LocalOwnerAuthority } from "./localOwner";
import { OwnerSessions } from "./ownerSession";
const electron = vi.hoisted(() => ({
  handle: vi.fn(),
  removeHandler: vi.fn(),
}));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    ipcMain: electron,
    powerMonitor: Object.assign(new EventEmitter(), {
      getSystemIdleState: () => "active",
    }),
  };
});
import { powerMonitor } from "electron";
import { attachOwnerSessionIpc } from "./ownerSessionIpc";
const disposers: (() => void)[] = [];
afterEach(() => {
  disposers.splice(0).forEach((f) => f());
  vi.useRealTimers();
  vi.clearAllMocks();
});
async function fixture() {
  let clock = 0,
    focused = true,
    destroyed = false,
    contentsDestroyed = false;
  const sessions = new OwnerSessions(
    "test-profile",
    42,
    {
      enrolled: () => true,
      validate: () => {},
      authenticate: async () => ({
        before: {},
        session: {
          reference: "test",
          sessionId: "test",
          staffId: "owner",
          branchId: "b",
          deviceId: "d",
          active: true,
          revoked: false,
          issuedAtUtc: "2026-01-01T00:00:00Z",
          expiresAtUtc: "2026-01-02T00:00:00Z",
        },
      }),
    },
    () => clock,
  );
  const frame = { url: "pos://app/" },
    contents = Object.assign(new EventEmitter(), {
      mainFrame: frame,
      isDestroyed: () => contentsDestroyed,
      send: vi.fn(),
    }),
    window = Object.assign(new EventEmitter(), {
      id: 42,
      isDestroyed: () => destroyed,
      isFocused: () => focused,
      isMinimized: () => false,
      isVisible: () => true,
      webContents: contents,
    });
  const contentsAccess = vi.fn(() => {
    if (destroyed) throw new Error("Object has been destroyed");
    return contents;
  });
  Object.defineProperty(window, "webContents", { get: contentsAccess });
  disposers.push(
    attachOwnerSessionIpc(
      window as unknown as BrowserWindow,
      { enableSessions: () => sessions } as unknown as LocalOwnerAuthority,
      "test-profile",
      false,
    ),
  );
  const event = {
    sender: contents,
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent;
  const invoke = (name: string, input?: unknown) =>
    electron.handle.mock.calls.find(
      ([key]) => key === "pos-owner-session:" + name,
    )![1](event, input);
  await invoke("sign-in", { passphrase: "synthetic" });
  return {
    sessions,
    window,
    contents,
    contentsAccess,
    destroy: () => {
      destroyed = true;
      contentsDestroyed = true;
      contents.removeAllListeners(); // Electron destroys contents with its window.
      window.emit("closed");
    },
    invoke,
    event,
    advance: (ms: number) => {
      clock += ms;
    },
    blur: () => {
      focused = false;
    },
  };
}
function expectDetached(f: Awaited<ReturnType<typeof fixture>>) {
  expect(f.sessions.status().active).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(electron.removeHandler.mock.calls.map(([name]) => name)).toEqual(
    expect.arrayContaining([
      "pos-owner-session:status",
      "pos-owner-session:sign-in",
      "pos-owner-session:lock",
    ]),
  );
  for (const event of ["lock-screen", "unlock-screen", "suspend", "resume"])
    expect(powerMonitor.listenerCount(event)).toBe(0);
  expect(f.window.listenerCount("closed")).toBe(0);
  for (const event of [
    "before-input-event",
    "before-mouse-event",
    "did-start-navigation",
  ])
    expect(f.contents.listenerCount(event)).toBe(0);
  f.contents.send.mockClear();
  f.sessions.lock();
  expect(f.contents.send).not.toHaveBeenCalled(); // Session subscriber removed too.
}
it("cleans up a destroyed BrowserWindow without reading its throwing webContents getter", async () => {
  vi.useFakeTimers();
  const f = await fixture(),
    cleanup = disposers.pop()!;
  f.destroy();
  expect(() => f.window.webContents).toThrow("Object has been destroyed");
  f.contentsAccess.mockClear();
  expect(() => cleanup()).not.toThrow();
  expect(f.contentsAccess).not.toHaveBeenCalled();
  expectDetached(f);
});
it("cleans up a live window's timer, handlers and listeners and invalidates its session", async () => {
  vi.useFakeTimers();
  const f = await fixture(),
    cleanup = disposers.pop()!;
  expect(f.sessions.status().active).toBe(true);
  expect(vi.getTimerCount()).toBe(1);
  expect(() => cleanup()).not.toThrow();
  expectDetached(f);
});
it("allows repeated cleanup before and after window destruction", async () => {
  vi.useFakeTimers();
  const f = await fixture(),
    cleanup = disposers.pop()!;
  cleanup();
  expect(() => cleanup()).not.toThrow();
  expectDetached(f);
  f.destroy();
  f.contentsAccess.mockClear();
  expect(() => cleanup()).not.toThrow();
  expect(() => cleanup()).not.toThrow();
  expect(f.contentsAccess).not.toHaveBeenCalled();
  expectDetached(f);
});
it.each(["lock-screen", "suspend"])(
  "simulated %s locks and OS unlock/resume never signs in",
  async (event) => {
    const f = await fixture();
    powerMonitor.emit(event);
    expect(f.sessions.status().active).toBe(false);
    expect((await f.invoke("sign-in", { passphrase: "synthetic" })).ok).toBe(
      false,
    );
    powerMonitor.emit(event === "suspend" ? "resume" : "unlock-screen");
    expect(f.sessions.status().active).toBe(false);
    expect((await f.invoke("sign-in", { passphrase: "synthetic" })).ok).toBe(
      true,
    );
  },
);
it("counts trusted focused input only; status polling and unfocused events do not renew idle", async () => {
  const f = await fixture();
  f.advance(500000);
  f.contents.emit("before-input-event");
  f.advance(500000);
  expect(f.invoke("status").active).toBe(true);
  f.blur();
  f.contents.emit("before-mouse-event");
  f.advance(100000);
  expect(f.invoke("status")).toMatchObject({ active: false, reason: "idle" });
});
it("rejects other frames and locks on main navigation and close", async () => {
  const f = await fixture();
  const status = electron.handle.mock.calls.find(
    ([k]) => k === "pos-owner-session:status",
  )![1];
  expect(() =>
    status({ ...f.event, senderFrame: { url: "pos://app/" } }),
  ).toThrow("authorization_denied");
  f.contents.emit("did-start-navigation", {}, "pos://app/", false, true);
  expect(f.sessions.status().active).toBe(false);
  await f.invoke("sign-in", { passphrase: "synthetic" });
  f.window.emit("closed");
  expect(f.sessions.status().active).toBe(false);
});
