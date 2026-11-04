import { afterEach, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { ProtectedRecoveryService } from "./recovery/service";
import { OwnerSessions } from "./ownerSession";
const mocks = vi.hoisted(() => ({
  handle: vi.fn(),
  removeHandler: vi.fn(),
  restore: vi.fn(),
  activate: vi.fn(),
  quit: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { on: vi.fn(), removeListener: vi.fn(), quit: mocks.quit },
  dialog: {},
  ipcMain: mocks,
}));
vi.mock("./recovery/workerRunner", () => ({ restoreViaWorker: mocks.restore }));
vi.mock("./recovery/activation", () => ({
  activateRestoredProfile: mocks.activate,
}));
import { attachRecoveryIpc } from "./recovery/ipc";
let detach = () => {};
afterEach(() => {
  detach();
  vi.resetAllMocks();
});
function fixture() {
  const sessions = new OwnerSessions("synthetic-replacement", 1, {
    enrolled: () => false,
    validate: () => {},
    authenticate: async () => {
      throw Error("no-enrollment");
    },
  });
  const frame = { url: "pos://app/settings" },
    contents = { mainFrame: frame, on: vi.fn(), removeListener: vi.fn() },
    window = { id: 1, isDestroyed: () => false, webContents: contents };
  const service = {
    profile: "synthetic-profile",
    rates: { owner: { sessions, identity: () => undefined } },
  } as unknown as ProtectedRecoveryService;
  detach = attachRecoveryIpc(
    window as unknown as BrowserWindow,
    service,
    false,
    true,
    {
      backup: async () => null,
      restore: async () => ({
        archive: "synthetic-archive",
        parent: "synthetic-targets",
      }),
    },
    undefined,
    () => {},
    true,
  );
  const event = {
    sender: contents,
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent;
  return {
    sessions,
    invoke: (name: string, input?: unknown) =>
      mocks.handle.mock.calls.find(
        ([key]) => key === "pos-recovery:" + name,
      )![1](event, input),
  };
}
const input = {
  passphrase: "synthetic-original-owner",
  recoveryKey: "synthetic-backup-passphrase",
  ownerFingerprint: Array(8).fill("12345678").join("-"),
};
it("fresh replacement bootstrap can hand over only before its window generation changes", async () => {
  const f = fixture();
  mocks.restore.mockResolvedValue({ locked: true });
  expect((await f.invoke("restore", input)).ok).toBe(true);
  f.sessions.lock("suspend");
  expect(await f.invoke("open")).toEqual({
    ok: false,
    error: "authorization_denied",
  });
  expect(mocks.activate).not.toHaveBeenCalled();
  expect(mocks.quit).not.toHaveBeenCalled();
});
it("cannot activate a restore whose worker completed after lock", async () => {
  const f = fixture();
  let finish!: (value: unknown) => void;
  mocks.restore.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const attempt = f.invoke("restore", input);
  await vi.waitFor(() => expect(mocks.restore).toHaveBeenCalled());
  f.sessions.lock();
  finish({ locked: true });
  expect((await attempt).ok).toBe(false);
  expect((await f.invoke("open")).ok).toBe(false);
  expect(mocks.activate).not.toHaveBeenCalled();
});
it("retains successful supervised handover without a remembered session", async () => {
  const f = fixture();
  mocks.restore.mockResolvedValue({ locked: true });
  expect((await f.invoke("restore", input)).ok).toBe(true);
  expect((await f.invoke("open")).ok).toBe(true);
  expect(mocks.activate).toHaveBeenCalledTimes(1);
  expect(f.sessions.status().active).toBe(false);
});
