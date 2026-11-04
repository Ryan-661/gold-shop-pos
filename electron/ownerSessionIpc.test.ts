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
  vi.clearAllMocks();
});
async function fixture() {
  let clock = 0,
    focused = true;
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
      isDestroyed: () => false,
      send: vi.fn(),
    }),
    window = Object.assign(new EventEmitter(), {
      id: 42,
      isDestroyed: () => false,
      isFocused: () => focused,
      isMinimized: () => false,
      isVisible: () => true,
      webContents: contents,
    });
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
