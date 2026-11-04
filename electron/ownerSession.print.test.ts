import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { expect, it, vi } from "vitest";
vi.mock("electron", () => ({ BrowserWindow: vi.fn() }));
import { guardPrintSession } from "./sales/printing";
import { OwnerSessions, type OwnerProof } from "./ownerSession";
const proof: OwnerProof = {
  before: {},
  session: {
    reference: "test",
    sessionId: "test",
    staffId: "owner",
    branchId: "branch",
    deviceId: "device",
    active: true,
    revoked: false,
    issuedAtUtc: "2026-01-01T00:00:00Z",
    expiresAtUtc: "2026-01-02T00:00:00Z",
  },
};
it.each(["manual", "idle", "suspend"] as const)(
  "closes an application-owned print document on %s invalidation",
  async (reason) => {
    const sessions = new OwnerSessions("test-profile", 1, {
      authenticate: async () => proof,
      validate: () => {},
      enrolled: () => true,
    });
    const doc = Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      destroy: vi.fn(),
    });
    await sessions.signIn("synthetic");
    await sessions.request(1, "pos-sale:print", {}, () => {
      guardPrintSession(doc as unknown as BrowserWindow, sessions);
    });
    sessions.lock(reason);
    expect(doc.destroy).toHaveBeenCalledTimes(1);
  },
);
it("refuses printing outside its authenticated request scope", async () => {
  const sessions = new OwnerSessions("test-profile", 1, {
    authenticate: async () => proof,
    validate: () => {},
    enrolled: () => true,
  });
  await sessions.signIn("synthetic");
  expect(() => guardPrintSession({} as BrowserWindow, sessions)).toThrow(
    "authorization_denied",
  );
});
