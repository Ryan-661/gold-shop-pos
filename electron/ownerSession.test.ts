import { describe, expect, it, vi } from "vitest";
import { OwnerSessions, type OwnerProof } from "./ownerSession";
import { AuthorizationDeniedError } from "../src/services/trustedAuthorization";
const credential = "synthetic-session-test-credential";
function fixture() {
  let now = 0,
    revoked = false;
  const proof: OwnerProof = {
    before: { owner_id: "synthetic-owner" },
    session: {
      reference: "synthetic",
      sessionId: "synthetic",
      staffId: "synthetic-owner",
      branchId: "branch",
      deviceId: "device",
      active: true,
      revoked: false,
      issuedAtUtc: "2026-01-01T00:00:00Z",
      expiresAtUtc: "2026-01-02T00:00:00Z",
    },
  };
  const authenticate = vi.fn(async (value: string) => {
    if (value !== credential) throw new AuthorizationDeniedError();
    return proof;
  });
  const backend = {
    authenticate,
    validate: () => {
      if (revoked) throw new AuthorizationDeniedError();
    },
    enrolled: () => true,
  };
  const sessions = new OwnerSessions(
    "synthetic-profile",
    1,
    backend,
    () => now,
  );
  return {
    sessions,
    backend,
    authenticate,
    advance: (ms: number) => {
      now += ms;
    },
    revoke: () => {
      revoked = true;
    },
  };
}
describe("trusted owner sessions", () => {
  it.each([
    "pos-rates:read",
    "pos-rates:history",
    "pos-inventory:list",
    "pos-inventory:detail",
    "pos-sale:review",
    "pos-sale:protect",
    "pos-buyback:review",
    "pos-exchange:review",
  ])("%s requires trusted authority even without a write", async (channel) => {
    const { sessions } = fixture(),
      work = vi.fn(() => "protected");
    await expect(sessions.request(1, channel, {}, work)).rejects.toThrow(
      "authorization_denied",
    );
    expect(work).not.toHaveBeenCalled();
    await sessions.signIn(credential);
    await expect(sessions.request(1, channel, {}, work)).resolves.toBe(
      "protected",
    );
    sessions.lock();
    await expect(sessions.request(1, channel, {}, work)).rejects.toThrow();
    expect(work).toHaveBeenCalledTimes(1);
  });
  it("starts locked, rejects denial and never serializes a credential/proof", async () => {
    const { sessions } = fixture();
    expect(sessions.status().active).toBe(false);
    await expect(sessions.signIn("wrong")).rejects.toThrow(
      "authorization_denied",
    );
    await expect(
      sessions.request(1, "pos-books:read", {}, () => true),
    ).rejects.toThrow();
    await sessions.signIn(credential);
    expect(sessions.status().active).toBe(true);
    expect(JSON.stringify(sessions.status())).not.toContain(credential);
    expect(JSON.stringify(sessions)).not.toContain("synthetic-owner");
  });
  it("routine work shares authority but polling does not renew idle time", async () => {
    const { sessions, advance, authenticate } = fixture();
    await sessions.signIn(credential);
    await sessions.request(1, "pos-books:read", {}, () =>
      sessions.proof("read_books", ""),
    );
    expect(authenticate).toHaveBeenCalledTimes(1);
    advance(599999);
    expect(sessions.status().active).toBe(true);
    await sessions.request(1, "pos-books:read", {}, () =>
      sessions.proof("read_books", ""),
    );
    advance(1);
    expect(sessions.status()).toMatchObject({ active: false, reason: "idle" });
    sessions.activity();
    expect(sessions.status().active).toBe(false);
  });
  it("trusted activity renews idle but cannot extend eight-hour absolute expiry", async () => {
    const { sessions, advance } = fixture();
    await sessions.signIn(credential);
    for (let i = 0; i < 96; i++) {
      advance(300000);
      sessions.activity();
    }
    expect(sessions.status()).toMatchObject({
      active: false,
      reason: "absolute",
    });
  });
  it.each(["manual", "windows_lock", "suspend", "profile", "window"] as const)(
    "%s invalidates outstanding work and requires a new sign-in",
    async (reason) => {
      const { sessions } = fixture();
      await sessions.signIn(credential);
      let finish!: () => void;
      const pending = sessions.request(1, "pos-books:read", {}, async () => {
        await new Promise<void>((r) => {
          finish = r;
        });
        return "private";
      });
      sessions.lock(reason);
      finish();
      await expect(pending).rejects.toThrow("authorization_denied");
      expect(sessions.status().active).toBe(false);
      await sessions.signIn(credential);
      expect(sessions.status().active).toBe(true);
    },
  );
  it("rejects revocation, wrong windows, unknown channels, operations and direct calls", async () => {
    const f = fixture();
    await f.sessions.signIn(credential);
    await expect(f.sessions.proof("read_books", credential)).rejects.toThrow();
    await expect(
      f.sessions.request(2, "pos-books:read", {}, () => true),
    ).rejects.toThrow();
    await expect(
      f.sessions.request(1, "invented", {}, () => true),
    ).rejects.toThrow();
    await expect(
      f.sessions.request(1, "pos-books:read", {}, () =>
        f.sessions.proof("publish_shop_rate", credential),
      ),
    ).rejects.toThrow();
    f.revoke();
    expect(f.sessions.status()).toMatchObject({
      active: false,
      reason: "revoked",
    });
  });
  it.each([
    "publish_shop_rate",
    "backup_profile",
    "confirm_recovery_continuity",
    "prepare_posting",
    "change_posting",
  ] as const)(
    "%s requires a fresh proof bound to this request only",
    async (operation) => {
      const { sessions, authenticate } = fixture();
      await sessions.signIn(credential);
      const channel = {
        publish_shop_rate: "pos-rates:write",
        backup_profile: "pos-recovery:backup",
        confirm_recovery_continuity: "pos-recovery:confirm",
        prepare_posting: "pos-posting:prepare",
        change_posting: "pos-posting:commit",
      }[operation];
      await expect(
        sessions.request(1, channel, { operation }, () =>
          sessions.proof(operation, ""),
        ),
      ).rejects.toThrow();
      await sessions.request(1, channel, { operation }, () =>
        sessions.proof(operation, credential),
      );
      await expect(
        sessions.request(1, channel, { operation }, () =>
          sessions.proof(operation, ""),
        ),
      ).rejects.toThrow();
      expect(authenticate).toHaveBeenCalledTimes(2);
    },
  );
  it("expires fresh action approval and denies background work retained beyond its request", async () => {
    const { sessions, advance } = fixture();
    await sessions.signIn(credential);
    let retained!: () => Promise<OwnerProof>;
    await expect(
      sessions.request(1, "pos-rates:write", {}, async () => {
        await sessions.proof("publish_shop_rate", credential);
        advance(30000);
      }),
    ).rejects.toThrow();
    await sessions.request(1, "pos-books:read", {}, () => {
      retained = () => sessions.proof("read_books", "");
    });
    await expect(retained()).rejects.toThrow();
  });
  it("rejects sign-in completing after lock", async () => {
    const { sessions, authenticate } = fixture();
    let finish!: (p: OwnerProof) => void;
    const original = await authenticate(credential);
    authenticate.mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    );
    const pending = sessions.signIn(credential);
    sessions.lock();
    finish(original);
    await expect(pending).rejects.toThrow();
    expect(sessions.status().active).toBe(false);
  });
  it("captures supported request data without coercion or getters", async () => {
    const { sessions } = fixture();
    await sessions.signIn(credential);
    const hook = vi.fn(() => {
      throw new Error("never");
    });
    for (const input of [
      Object.create({ value: 1 }),
      {
        get value() {
          return hook();
        },
      },
      { toJSON: hook },
      new String("boxed"),
    ])
      await expect(
        sessions.request(1, "pos-books:read", input, () => true),
      ).rejects.toThrow();
    expect(hook).not.toHaveBeenCalled();
    const input = { date: "2026-01-01", nested: { amount: "123" } };
    await sessions.request(1, "pos-books:read", input, (copy) => {
      expect(copy).toEqual(input);
      expect(copy).not.toBe(input);
    });
  });
});
