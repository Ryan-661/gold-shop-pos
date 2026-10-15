import { describe, expect, it, vi } from "vitest";
import {
  AuthorizationDeniedError,
  TrustedAuthorizationService,
} from "./trustedAuthorization";
import {
  ShopRateOwnerAuthorizationService,
  type ShopRateOwnerOperation,
  type ShopRateOwnerRequest,
  type TrustedShopRateOwnerSource,
} from "./shopRateOwnerAuthorization";
import type { AuthenticatedContext } from "./ports";

// Synthetic identities/credentials and durations only, never production defaults.
const credential = "synthetic-owner-session-secret";
const sensitive = "synthetic-sensitive-owner-source-detail";
function fixture(
  operation: ShopRateOwnerOperation = "publish_shop_rate",
  branchId = "branch-1",
) {
  const request: ShopRateOwnerRequest = {
    operation,
    sessionReference: credential,
    branchId,
    deviceId: "device-1",
  };
  const records = {
    now: "2026-10-15T00:30:00Z",
    session: {
      reference: credential,
      sessionId: "session-1",
      staffId: "staff-1",
      branchId,
      deviceId: "device-1",
      active: true,
      revoked: false,
      issuedAtUtc: "2026-10-15T00:00:00Z",
      expiresAtUtc: "2026-10-15T01:00:00Z",
    } as unknown,
    staff: { staffId: "staff-1", active: true } as unknown,
    device: { deviceId: "device-1", branchId, active: true } as unknown,
    membership: { staffId: "staff-1", branchId, active: true } as unknown,
    owner: { staffId: "staff-1", branchId, active: true } as unknown,
    grants: [
      {
        staffId: "staff-1",
        branchId,
        permission: "goldRate.update",
        active: true,
      },
    ],
  };
  const sources = {
    findSession: vi.fn(async () => records.session),
    findStaff: vi.fn(async () => records.staff),
    findDevice: vi.fn(async () => records.device),
    findMembership: vi.fn(async () => records.membership),
    loadGrants: vi.fn(async () => records.grants),
  };
  const owners = {
    findOwnerBinding: vi.fn(async (): Promise<unknown> => records.owner),
  };
  const clock = vi.fn(() => records.now);
  const sessions = new TrustedAuthorizationService(sources, clock);
  const service = new ShopRateOwnerAuthorizationService(sessions, owners);
  return { request, records, sources, owners, clock, sessions, service };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
function change(value: unknown, key: string, replacement: unknown) {
  return { ...(value as Record<string, unknown>), [key]: replacement };
}
async function denied(operation: Promise<unknown>) {
  try {
    await operation;
    throw new Error("unexpected_allow");
  } catch (error) {
    expect(error).toBeInstanceOf(AuthorizationDeniedError);
    expect(error).toMatchObject({
      code: "authorization_denied",
      message: "authorization_denied",
    });
    expect(error).not.toHaveProperty("cause");
    expect(error).not.toHaveProperty("sessionReference");
    expect(error).not.toHaveProperty("records");
    for (const text of [String(error), JSON.stringify(error)]) {
      expect(text).not.toContain(credential);
      expect(text).not.toContain(sensitive);
    }
  }
}
function requestAs(value: unknown): ShopRateOwnerRequest {
  return value as ShopRateOwnerRequest;
}

describe.each(["publish_shop_rate", "reconfirm_shop_rate"] as const)(
  "%s owner boundary",
  (operation) => {
    it.each(["branch-1", "branch-2"])(
      "accepts active owner binding in %s for a valid session, with no permission-grant requirement",
      async (branchId) => {
        const f = fixture(operation, branchId),
          before = structuredClone(f.records);
        f.sources.loadGrants.mockRejectedValue(
          new Error("grants must not establish ownership"),
        );
        expect(await f.service.assertOwner(f.request)).toEqual({
          scope: "shop_rate_owner_binding_only",
          operation,
          staffId: "staff-1",
          sessionId: "session-1",
          branchId,
          deviceId: "device-1",
        });
        expect(f.sources.findSession).toHaveBeenCalledTimes(2);
        expect(f.sources.findStaff).toHaveBeenCalledTimes(2);
        expect(f.sources.findDevice).toHaveBeenCalledTimes(2);
        expect(f.sources.findMembership).toHaveBeenCalledTimes(2);
        expect(f.owners.findOwnerBinding).toHaveBeenCalledOnce();
        expect(f.owners.findOwnerBinding).toHaveBeenCalledWith(branchId);
        expect(f.sources.loadGrants).not.toHaveBeenCalled();
        expect(f.records).toEqual(before);
      },
    );

    it("denies a non-owner even with an explicit goldRate.update grant and proposed owner staff label", async () => {
      const f = fixture(operation);
      f.records.owner = change(f.records.owner, "staffId", "actual-owner");
      f.records.staff = { staffId: "staff-1", active: true, role: "owner" };
      expect(
        await f.sessions.assertPermission(
          {
            sessionReference: credential,
            branchId: "branch-1",
            deviceId: "device-1",
          },
          "goldRate.update",
        ),
      ).toMatchObject({ staffId: "staff-1" });
      await denied(f.service.assertOwner(f.request));
      // The generic grant helper remains compatible; it is not ownership evidence.
      expect(f.sources.loadGrants).toHaveBeenCalledOnce();
    });

    it.each([
      undefined,
      null,
      {},
      [],
      "owner",
      true,
      { staffId: "staff-1", branchId: "branch-1", active: false },
      { staffId: "staff-1", branchId: "branch-1", active: "true" },
      { staffId: "other", branchId: "branch-1", active: true },
      { staffId: "staff-1", branchId: "other", active: true },
      { staffId: "staff-1", branchId: "branch-1", active: true, role: "owner" },
      { owner: true, branchId: "branch-1", active: true },
    ])(
      "denies missing/inactive/mismatched/malformed owner evidence %j",
      async (owner) => {
        const f = fixture(operation);
        f.records.owner = owner;
        await denied(f.service.assertOwner(f.request));
        expect(f.sources.findSession).toHaveBeenCalledOnce();
      },
    );

    it.each([
      ["session", "active", false],
      ["session", "revoked", true],
      ["session", "expiresAtUtc", "2026-10-15T00:30:00Z"],
      ["session", "issuedAtUtc", "2026-10-15T00:30:00.001Z"],
      ["session", "reference", "other"],
      ["session", "expiresAtUtc", "not-a-time"],
      ["session", "branchId", "other"],
      ["session", "deviceId", "other"],
      ["staff", "active", false],
      ["device", "active", false],
      ["membership", "active", false],
      ["staff", "staffId", "other"],
      ["device", "branchId", "other"],
      ["membership", "staffId", "other"],
    ])(
      "preserves trusted-session denial for %s.%s",
      async (source, key, value) => {
        const f = fixture(operation),
          name = source as "session" | "staff" | "device" | "membership";
        f.records[name] = change(f.records[name], key, value);
        await denied(f.service.assertOwner(f.request));
        expect(f.owners.findOwnerBinding).not.toHaveBeenCalled();
      },
    );

    it.each([undefined, null, {}, [], "session"])(
      "denies invalid session %j",
      async (session) => {
        const f = fixture(operation);
        f.records.session = session;
        await denied(f.service.assertOwner(f.request));
        expect(f.owners.findOwnerBinding).not.toHaveBeenCalled();
      },
    );

    it.each([
      "expiry",
      "revocation",
      "session identity",
      "staff identity",
      "branch",
      "device",
      "inactive staff",
      "inactive device",
      "inactive membership",
    ])("denies %s observed while owner lookup is pending", async (caseName) => {
      const f = fixture(operation),
        ownerRead = deferred<unknown>(),
        entered = deferred<void>();
      f.owners.findOwnerBinding.mockImplementation(async () => {
        entered.resolve();
        return ownerRead.promise;
      });
      const pending = f.service.assertOwner(f.request);
      await entered.promise;
      switch (caseName) {
        case "expiry":
          f.records.now = "2026-10-15T01:00:00Z";
          break;
        case "revocation":
          f.records.session = change(f.records.session, "revoked", true);
          break;
        case "session identity":
          f.records.session = change(
            f.records.session,
            "sessionId",
            "session-2",
          );
          break;
        case "staff identity":
          f.records.session = change(f.records.session, "staffId", "staff-2");
          f.records.staff = { staffId: "staff-2", active: true };
          f.records.membership = change(
            f.records.membership,
            "staffId",
            "staff-2",
          );
          break;
        case "branch":
          f.records.session = change(f.records.session, "branchId", "other");
          break;
        case "device":
          f.records.session = change(f.records.session, "deviceId", "other");
          break;
        case "inactive staff":
          f.records.staff = change(f.records.staff, "active", false);
          break;
        case "inactive device":
          f.records.device = change(f.records.device, "active", false);
          break;
        case "inactive membership":
          f.records.membership = change(f.records.membership, "active", false);
          break;
      }
      ownerRead.resolve(f.records.owner);
      await denied(pending);
      expect(f.sources.findSession).toHaveBeenCalledTimes(2);
    });

    it("reloads ownership and both session checks on every repeated attempt, and sees later ownership changes", async () => {
      const f = fixture(operation),
        first = await f.service.assertOwner(f.request),
        second = await f.service.assertOwner(f.request);
      expect(second).toEqual(first);
      expect(second).not.toBe(first);
      expect(f.sources.findSession).toHaveBeenCalledTimes(4);
      expect(f.owners.findOwnerBinding).toHaveBeenCalledTimes(2);
      f.records.owner = change(f.records.owner, "staffId", "new-owner");
      await denied(f.service.assertOwner(f.request));
      f.records.owner = {
        staffId: "staff-1",
        branchId: "branch-1",
        active: true,
      };
      expect(await f.service.assertOwner(f.request)).toEqual(first);
      f.records.owner = change(f.records.owner, "active", false);
      await denied(f.service.assertOwner(f.request));
      expect(f.owners.findOwnerBinding).toHaveBeenCalledTimes(5);
      // Previously returned evidence is not accepted as a credential/request.
      await denied(f.service.assertOwner(requestAs(first)));
    });

    it("repeated attempts observe expiry/revocation instead of using returned context as permission", async () => {
      const f = fixture(operation);
      await f.service.assertOwner(f.request);
      f.records.session = change(f.records.session, "revoked", true);
      await denied(f.service.assertOwner(f.request));
      f.records.session = change(f.records.session, "revoked", false);
      f.records.now = "2026-10-15T01:00:00Z";
      await denied(f.service.assertOwner(f.request));
    });
  },
);

describe("runtime data, asynchronous snapshots and redaction", () => {
  it.each([
    undefined,
    null,
    {},
    [],
    "request",
    new Date(),
    new String("request"),
  ])("denies malformed request %j before source reads", async (request) => {
    const f = fixture();
    await denied(f.service.assertOwner(requestAs(request)));
    expect(f.sources.findSession).not.toHaveBeenCalled();
    expect(f.owners.findOwnerBinding).not.toHaveBeenCalled();
  });
  it.each([
    "owner",
    "goldRate.update",
    "publish_reference_rate",
    "withdraw_shop_rate",
    "approve_earlier_quote",
    "",
    1,
    undefined,
    null,
  ])(
    "denies unsupported/malformed operation %j before source reads",
    async (operation) => {
      const f = fixture();
      await denied(
        f.service.assertOwner(requestAs({ ...f.request, operation })),
      );
      expect(f.sources.findSession).not.toHaveBeenCalled();
    },
  );
  it.each([
    "staffId",
    "actorId",
    "sessionId",
    "context",
    "authenticatedContext",
    "role",
    "roles",
    "grants",
    "owner",
    "approval",
    "retryId",
    "quote",
  ])("rejects caller %s claims as unsupported", async (key) => {
    const f = fixture();
    await denied(
      f.service.assertOwner(
        requestAs({ ...f.request, [key]: key === "owner" ? true : "owner" }),
      ),
    );
    expect(f.sources.findSession).not.toHaveBeenCalled();
    expect(f.owners.findOwnerBinding).not.toHaveBeenCalled();
  });
  it.each(["operation", "sessionReference", "branchId", "deviceId"])(
    "requires own request field %s",
    async (key) => {
      const f = fixture(),
        request = { ...f.request } as Record<string, unknown>;
      delete request[key];
      await denied(f.service.assertOwner(requestAs(request)));
      expect(f.sources.findSession).not.toHaveBeenCalled();
    },
  );
  it.each(["sessionReference", "branchId", "deviceId"])(
    "rejects nonprimitive and malformed request identity %s without coercion",
    async (key) => {
      const f = fixture();
      for (const value of [
        undefined,
        null,
        "",
        " space ",
        "bad\0id",
        1,
        1n,
        [],
        new String("id"),
        true,
      ])
        await denied(
          f.service.assertOwner(requestAs({ ...f.request, [key]: value })),
        );
      const hook = vi.fn(() => "id");
      await denied(
        f.service.assertOwner(
          requestAs({
            ...f.request,
            [key]: {
              toString: hook,
              valueOf: hook,
              [Symbol.toPrimitive]: hook,
            },
          }),
        ),
      );
      expect(hook).not.toHaveBeenCalled();
      expect(f.sources.findSession).not.toHaveBeenCalled();
    },
  );
  it.each(["staffId", "branchId", "active"])(
    "rejects accessor/inherited/invalid owner field %s without getters or coercion",
    async (key) => {
      const f = fixture(),
        getter = vi.fn(() => (key === "active" ? true : "staff-1"));
      const accessor = Object.defineProperty(
        { ...(f.records.owner as object) },
        key,
        { get: getter },
      );
      f.records.owner = accessor;
      await denied(f.service.assertOwner(f.request));
      const inherited = Object.create({
        [key]: key === "active" ? true : "staff-1",
      });
      Object.assign(inherited, {
        staffId: "staff-1",
        branchId: "branch-1",
        active: true,
      });
      delete inherited[key];
      f.records.owner = inherited;
      await denied(f.service.assertOwner(f.request));
      const hook = vi.fn(() => (key === "active" ? true : "staff-1"));
      f.records.owner = {
        staffId: "staff-1",
        branchId: "branch-1",
        active: true,
        [key]: { toString: hook, [Symbol.toPrimitive]: hook },
      };
      await denied(f.service.assertOwner(f.request));
      expect(getter).not.toHaveBeenCalled();
      expect(hook).not.toHaveBeenCalled();
    },
  );
  it("rejects accessor/coercible operation and unknown accessor fields before first await", async () => {
    const f = fixture(),
      getter = vi.fn(() => "publish_shop_rate"),
      hook = vi.fn(() => "publish_shop_rate");
    for (const request of [
      Object.defineProperty({ ...f.request }, "operation", { get: getter }),
      Object.defineProperty({ ...f.request }, "extra", { get: getter }),
      Object.create(f.request),
      {
        ...f.request,
        operation: { toString: hook, [Symbol.toPrimitive]: hook },
      },
      { ...f.request, [Symbol("hidden")]: true },
    ])
      await denied(f.service.assertOwner(requestAs(request)));
    expect(getter).not.toHaveBeenCalled();
    expect(hook).not.toHaveBeenCalled();
    expect(f.sources.findSession).not.toHaveBeenCalled();
  });
  it("rejects hidden unsupported properties and symbols instead of silently dropping them", async () => {
    const f = fixture();
    await denied(
      f.service.assertOwner(
        requestAs(
          Object.defineProperty({ ...f.request }, "owner", {
            value: true,
            enumerable: false,
          }),
        ),
      ),
    );
    f.records.owner = Object.defineProperty(
      { staffId: "staff-1", branchId: "branch-1", active: true },
      "secret",
      { value: sensitive, enumerable: false },
    );
    await denied(f.service.assertOwner(f.request));
    f.records.owner = {
      staffId: "staff-1",
      branchId: "branch-1",
      active: true,
      [Symbol("owner")]: true,
    };
    await denied(f.service.assertOwner(f.request));
  });
  it("cannot use a polluted descriptor prototype to treat an accessor as active owner data", async () => {
    const f = fixture(),
      getter = vi.fn(() => true);
    f.records.owner = Object.defineProperty(
      { staffId: "staff-1", branchId: "branch-1" },
      "active",
      { get: getter },
    );
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, "value");
    let result!: Promise<unknown>;
    try {
      Object.defineProperty(Object.prototype, "value", {
        value: true,
        configurable: true,
      });
      result = f.service.assertOwner(f.request);
      await result.catch(() => undefined);
    } finally {
      Reflect.deleteProperty(Object.prototype, "value");
      if (previous) Object.defineProperty(Object.prototype, "value", previous);
    }
    await denied(result);
    expect(getter).not.toHaveBeenCalled();
  });
  it.each([
    "findSession",
    "findStaff",
    "findDevice",
    "findMembership",
    "owner",
  ])("redacts %s source failures", async (source) => {
    const f = fixture(),
      error = Object.assign(new Error(`${credential} ${sensitive}`), {
        credentials: credential,
        records: f.records,
      });
    if (source === "owner") f.owners.findOwnerBinding.mockRejectedValue(error);
    else
      f.sources[
        source as "findSession" | "findStaff" | "findDevice" | "findMembership"
      ].mockRejectedValue(error);
    await denied(f.service.assertOwner(f.request));
  });
  it("redacts errors on the second session resolution and clock failures", async () => {
    const f = fixture();
    f.sources.findSession
      .mockResolvedValueOnce(f.records.session)
      .mockRejectedValueOnce(new Error(`${credential} ${sensitive}`));
    await denied(f.service.assertOwner(f.request));
    f.clock.mockImplementation(() => {
      throw new Error(sensitive);
    });
    await denied(f.service.assertOwner(f.request));
  });
  it("accepts valid own plain and null-prototype data", async () => {
    const f = fixture();
    const expected = await f.service.assertOwner(f.request);
    for (const key of [
      "session",
      "staff",
      "device",
      "membership",
      "owner",
    ] as const)
      f.records[key] = Object.assign(Object.create(null), f.records[key]);
    expect(
      await f.service.assertOwner(
        Object.assign(Object.create(null), f.request),
      ),
    ).toEqual(expected);
  });
  it("captures request and operation before async reads, without sharing or freezing caller records", async () => {
    const f = fixture(),
      lookup = deferred<unknown>(),
      entered = deferred<void>();
    f.sources.findSession.mockImplementationOnce(async () => {
      entered.resolve();
      return lookup.promise;
    });
    const pending = f.service.assertOwner(f.request);
    await entered.promise;
    Object.assign(f.request, {
      operation: "reconfirm_shop_rate",
      sessionReference: "changed-credential",
      branchId: "other",
      deviceId: "other",
    });
    lookup.resolve(f.records.session);
    expect(await pending).toMatchObject({
      scope: "shop_rate_owner_binding_only",
      operation: "publish_shop_rate",
      branchId: "branch-1",
      deviceId: "device-1",
    });
    expect(f.sources.findSession).toHaveBeenNthCalledWith(1, credential);
    expect(f.sources.findSession).toHaveBeenNthCalledWith(2, credential);
    expect(f.owners.findOwnerBinding).toHaveBeenCalledWith("branch-1");
    expect(Object.isFrozen(f.request)).toBe(false);
  });
  it("copies owner evidence before second async resolution; later source mutation cannot rewrite its captured identity or output", async () => {
    const f = fixture(),
      lookup = deferred<unknown>(),
      entered = deferred<void>();
    f.sources.findSession
      .mockResolvedValueOnce(f.records.session)
      .mockImplementationOnce(async () => {
        entered.resolve();
        return lookup.promise;
      });
    const pending = f.service.assertOwner(f.request);
    await entered.promise;
    const sourceOwner = f.records.owner as Record<string, unknown>;
    Object.assign(sourceOwner, { staffId: "other", branchId: "other" });
    lookup.resolve(f.records.session);
    const result = await pending;
    expect(result).toMatchObject({ staffId: "staff-1", branchId: "branch-1" });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(sourceOwner)).toBe(false);
    expect(result).not.toBe(sourceOwner);
    expect(result).not.toHaveProperty("sessionReference");
    expect(result).not.toHaveProperty("owner");
    const before = structuredClone(result);
    Object.assign(f.records.session as object, { staffId: "later-change" });
    expect(result).toEqual(before);
    expect(JSON.stringify(result)).not.toContain(credential);
    expect(() => Object.assign(result, { staffId: "forged" })).toThrow();
    // A later check refreshes ownership; the earlier output cannot close a revocation race.
    await denied(f.service.assertOwner(f.request));
  });
  it("denies mismatched ownership before requesting a second session resolution", async () => {
    const f = fixture();
    f.records.owner = {
      staffId: "non-owner",
      branchId: "branch-1",
      active: true,
    };
    await denied(f.service.assertOwner(f.request));
    expect(f.sources.findSession).toHaveBeenCalledOnce();
    expect(f.sources.findStaff).toHaveBeenCalledOnce();
  });
  it("captures trusted provider methods at construction, not replacement functions in caller containers", async () => {
    const f = fixture(),
      original = f.owners.findOwnerBinding;
    f.owners.findOwnerBinding = vi.fn(async () => {
      throw new Error("replacement must not run");
    });
    f.sessions.resolveSession = async () => {
      throw new Error("replacement must not run");
    };
    expect(await f.service.assertOwner(f.request)).toMatchObject({
      staffId: "staff-1",
    });
    expect(original).toHaveBeenCalledOnce();
    expect(f.owners.findOwnerBinding).not.toHaveBeenCalled();
  });
  it("validates resolved context shape and requested bindings defensively", async () => {
    for (const context of [
      {
        staffId: "staff-1",
        sessionId: "session-1",
        branchId: "other",
        deviceId: "device-1",
      },
      {
        staffId: "staff-1",
        sessionId: "session-1",
        branchId: "branch-1",
        deviceId: "other",
      },
      {
        staffId: "staff-1",
        sessionId: "session-1",
        branchId: "branch-1",
        deviceId: "device-1",
        owner: true,
      },
    ]) {
      const f = fixture();
      vi.spyOn(f.sessions, "resolveSession").mockResolvedValue(context);
      const service = new ShopRateOwnerAuthorizationService(
        f.sessions,
        f.owners,
      );
      await denied(service.assertOwner(f.request));
      expect(f.owners.findOwnerBinding).not.toHaveBeenCalled();
    }
    const f = fixture(),
      getter = vi.fn(() => "staff-1");
    const accessor = Object.defineProperty(
      { sessionId: "session-1", branchId: "branch-1", deviceId: "device-1" },
      "staffId",
      { get: getter },
    );
    vi.spyOn(f.sessions, "resolveSession").mockResolvedValue(
      accessor as AuthenticatedContext,
    );
    await denied(
      new ShopRateOwnerAuthorizationService(f.sessions, f.owners).assertOwner(
        f.request,
      ),
    );
    expect(getter).not.toHaveBeenCalled();
  });
  it("denies invalid dependency construction uniformly", () => {
    const f = fixture();
    expect(
      () =>
        new ShopRateOwnerAuthorizationService(
          f.sessions,
          {} as TrustedShopRateOwnerSource,
        ),
    ).toThrow(AuthorizationDeniedError);
  });
});
