import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PERMISSION_KEYS,
  isPermissionKey,
  type PermissionKey,
} from "../core/security/authorization";
import {
  TrustedAuthorizationService,
  AuthorizationDeniedError,
  type SessionReferenceRequest,
  type TrustedAuthorizationSources,
} from "./trustedAuthorization";
import type { AuthenticatedContext } from "./ports";

// Synthetic credentials and records only; never production grants or durations.
const credential = "synthetic-secret-reference";
const request = {
  sessionReference: credential,
  branchId: "branch-1",
  deviceId: "device-1",
};
const validSession = () => ({
  reference: credential,
  sessionId: "session-1",
  staffId: "staff-1",
  branchId: "branch-1",
  deviceId: "device-1",
  active: true,
  revoked: false,
  issuedAtUtc: "2026-10-14T00:00:00Z",
  expiresAtUtc: "2026-10-14T01:00:00Z",
});
const validGrant = () => ({
  staffId: "staff-1",
  branchId: "branch-1",
  permission: "sale.create",
  active: true,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

describe("disconnected trusted authorization", () => {
  let now: string;
  let session: unknown;
  let staff: unknown;
  let device: unknown;
  let membership: unknown;
  let grants: unknown;
  let sources: TrustedAuthorizationSources;
  let service: TrustedAuthorizationService;

  beforeEach(() => {
    now = "2026-10-14T00:30:00Z";
    session = validSession();
    staff = { staffId: "staff-1", active: true };
    device = { deviceId: "device-1", branchId: "branch-1", active: true };
    membership = { staffId: "staff-1", branchId: "branch-1", active: true };
    grants = [validGrant()];
    sources = {
      findSession: vi.fn(async () => session),
      findStaff: vi.fn(async () => staff),
      findDevice: vi.fn(async () => device),
      findMembership: vi.fn(async () => membership),
      loadGrants: vi.fn(async () => grants),
    };
    service = new TrustedAuthorizationService(sources, () => now);
  });

  async function denied(operation: Promise<unknown>): Promise<void> {
    try {
      await operation;
      throw new Error("unexpected allow");
    } catch (error) {
      expect(error).toBeInstanceOf(AuthorizationDeniedError);
      expect(error).toMatchObject({
        code: "authorization_denied",
        message: "authorization_denied",
      });
      expect(String(error)).not.toContain(credential);
      expect(JSON.stringify(error)).not.toContain(credential);
      expect(error).not.toHaveProperty("cause");
    }
  }

  async function deniedWithPrototypeProperty(
    key: string,
    value: unknown,
  ): Promise<void> {
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, key);
    let operation!: Promise<AuthenticatedContext>;
    try {
      Object.defineProperty(Object.prototype, key, {
        value,
        configurable: true,
        writable: true,
      });
      operation = service.assertPermission(request, "sale.create");
      // Settle inside the polluted scope; run assertions after restoring it.
      await operation.catch(() => undefined);
    } finally {
      Reflect.deleteProperty(Object.prototype, key);
      if (previous) Object.defineProperty(Object.prototype, key, previous);
    }
    await denied(operation);
  }

  it("resolves current trusted identity, then permits a matching explicit grant", async () => {
    const context = await service.resolveSession(request);
    expect(context).toEqual({
      staffId: "staff-1",
      sessionId: "session-1",
      branchId: "branch-1",
      deviceId: "device-1",
    });
    expect(Object.isFrozen(context)).toBe(true);
    expect(context).not.toHaveProperty("sessionReference");
    expect(sources.loadGrants).not.toHaveBeenCalled();
    expect(await service.assertPermission(request, "sale.create")).toEqual(
      context,
    );
    expect(sources.findSession).toHaveBeenCalledTimes(2);
    expect(sources.findSession).toHaveBeenCalledWith(credential);
    expect(sources.findStaff).toHaveBeenCalledWith("staff-1");
    expect(sources.findDevice).toHaveBeenCalledWith("device-1");
    expect(sources.findMembership).toHaveBeenCalledWith("staff-1", "branch-1");
    expect(sources.loadGrants).toHaveBeenCalledWith("staff-1", "branch-1");
  });

  it.each(PERMISSION_KEYS)(
    "supports the existing explicit action %s without role defaults",
    async (permission) => {
      grants = [{ ...validGrant(), permission }];
      await expect(
        service.assertPermission(request, permission),
      ).resolves.toMatchObject({ staffId: "staff-1" });
      expect(isPermissionKey(permission)).toBe(true);
    },
  );

  it.each([
    undefined,
    null,
    {},
    [],
    "session",
    new Date(),
    { ...validSession(), active: false },
    { ...validSession(), revoked: true },
    { ...validSession(), active: "true" },
    { ...validSession(), revoked: undefined },
    { ...validSession(), expiresAtUtc: undefined },
    { ...validSession(), expiresAtUtc: "2026-10-14T00:30:00Z" },
    { ...validSession(), expiresAtUtc: "2026-10-14T00:29:59.999Z" },
    { ...validSession(), issuedAtUtc: "2026-10-14T00:30:00.001Z" },
    { ...validSession(), issuedAtUtc: "2026-10-14T01:00:00Z" },
    { ...validSession(), expiresAtUtc: "2026-02-30T01:00:00Z" },
    { ...validSession(), expiresAtUtc: "2026-10-14T01:00:00+00:00" },
    { ...validSession(), expiresAtUtc: "2026-10-14T01:00:00.0001Z" },
    { ...validSession(), reference: "another-reference" },
    { ...validSession(), branchId: "branch-2" },
    { ...validSession(), deviceId: "device-2" },
    { ...validSession(), staffId: " " },
    { ...validSession(), sessionId: "bad\0id" },
    Object.create(validSession()) as unknown,
  ])(
    "denies invalid session case %# with stable redacted errors",
    async (value) => {
      session = value;
      await denied(service.assertPermission(request, "sale.create"));
      expect(sources.loadGrants).not.toHaveBeenCalled();
    },
  );

  it("allows issue-time equality and denies the exact expiry boundary", async () => {
    now = "2026-10-14T00:00:00Z";
    await service.assertPermission(request, "sale.create");
    now = "2026-10-14T00:59:59.999Z";
    await service.assertPermission(request, "sale.create");
    now = "2026-10-14T01:00:00.000Z";
    await denied(service.assertPermission(request, "sale.create"));
  });

  it.each([
    ["staff", undefined],
    ["staff", { staffId: "staff-1", active: false }],
    ["staff", { staffId: "other", active: true }],
    ["staff", { staffId: "staff-1", active: 1 }],
    ["device", undefined],
    ["device", { deviceId: "device-1", branchId: "branch-1", active: false }],
    ["device", { deviceId: "other", branchId: "branch-1", active: true }],
    ["device", { deviceId: "device-1", branchId: "other", active: true }],
    ["membership", undefined],
    ["membership", { staffId: "staff-1", branchId: "branch-1", active: false }],
    ["membership", { staffId: "other", branchId: "branch-1", active: true }],
    ["membership", { staffId: "staff-1", branchId: "other", active: true }],
  ])("denies invalid %s record case %#", async (kind, value) => {
    if (kind === "staff") staff = value;
    if (kind === "device") device = value;
    if (kind === "membership") membership = value;
    await denied(service.assertPermission(request, "sale.create"));
  });

  it.each([
    undefined,
    null,
    {},
    [],
    [null],
    [undefined],
    Array(1),
    [{ ...validGrant(), active: false }],
    [{ ...validGrant(), active: "true" }],
    [{ ...validGrant(), staffId: "another-staff" }],
    [{ ...validGrant(), branchId: "another-branch" }],
    [{ ...validGrant(), permission: "users.manage" }],
    [{ ...validGrant(), permission: "unknown" }],
    [validGrant(), { ...validGrant(), permission: "unknown" }],
  ])(
    "denies absent, nonmatching or malformed grants case %#",
    async (value) => {
      grants = value;
      await denied(service.assertPermission(request, "sale.create"));
    },
  );

  it.each([
    undefined,
    null,
    {},
    credential,
    { ...request, branchId: "other" },
    { ...request, deviceId: "other" },
    { ...request, sessionReference: " " },
    { ...request, staffId: "owner" },
    { ...request, grants: [validGrant()] },
    { ...request, role: "owner" },
  ])("denies malformed/forged request case %#", async (value) => {
    await denied(
      service.assertPermission(value as SessionReferenceRequest, "sale.create"),
    );
  });

  it.each([undefined, null, {}, "unknown", "sale.create ", "toString"])(
    "denies unknown actions case %# before source access",
    async (action) => {
      await denied(service.assertPermission(request, action as PermissionKey));
      expect(sources.findSession).not.toHaveBeenCalled();
    },
  );

  it("does not accept a returned, forged or modified AuthenticatedContext as authority", async () => {
    const context: AuthenticatedContext = await service.resolveSession(request);
    await denied(
      service.assertPermission(
        context as unknown as SessionReferenceRequest,
        "sale.create",
      ),
    );
    await denied(
      service.assertPermission(
        {
          ...context,
          staffId: "owner",
          role: "owner",
          grants: [validGrant()],
        } as unknown as SessionReferenceRequest,
        "users.manage",
      ),
    );
    expect(() => {
      Object.assign(context, { staffId: "owner" });
    }).toThrow();
    session = undefined;
    await denied(service.assertPermission(request, "sale.create"));
  });

  it.each([
    "revocation",
    "expiry",
    "grant removal",
    "staff disabled",
    "device disabled",
    "membership removed",
  ])("revalidates %s on the next check", async (change) => {
    await service.assertPermission(request, "sale.create");
    if (change === "revocation") session = { ...validSession(), revoked: true };
    if (change === "expiry") now = "2026-10-14T01:00:00Z";
    if (change === "grant removal") grants = [];
    if (change === "staff disabled")
      staff = { staffId: "staff-1", active: false };
    if (change === "device disabled")
      device = { deviceId: "device-1", branchId: "branch-1", active: false };
    if (change === "membership removed") membership = undefined;
    await denied(service.assertPermission(request, "sale.create"));
    expect(sources.findSession).toHaveBeenCalledTimes(2);
  });

  it.each([
    "findSession",
    "findStaff",
    "findDevice",
    "findMembership",
    "loadGrants",
  ] as const)(
    "fails closed without exposing %s failure details",
    async (method) => {
      sources[method] = vi.fn(async () => {
        throw new Error(credential + " sensitive source details");
      });
      service = new TrustedAuthorizationService(sources, () => now);
      await denied(service.assertPermission(request, "sale.create"));
    },
  );

  it("captures caller inputs before awaiting and copies source identity before subsequent reads", async () => {
    const mutableRequest = { ...request };
    const mutableSession = validSession();
    session = mutableSession;
    const staffStarted = deferred<void>();
    const staffResult = deferred<unknown>();
    sources.findStaff = vi.fn(() => {
      staffStarted.resolve();
      return staffResult.promise;
    });
    service = new TrustedAuthorizationService(sources, () => now);
    const pending = service.assertPermission(mutableRequest, "sale.create");
    await staffStarted.promise;
    mutableRequest.sessionReference = "another-reference";
    mutableRequest.branchId = "other";
    mutableRequest.deviceId = "other";
    Object.assign(mutableSession, {
      staffId: "owner",
      branchId: "other",
      deviceId: "other",
      reference: "another-reference",
    });
    staffResult.resolve(staff);
    expect(await pending).toEqual({
      staffId: "staff-1",
      sessionId: "session-1",
      branchId: "branch-1",
      deviceId: "device-1",
    });
    expect(sources.loadGrants).toHaveBeenCalledWith("staff-1", "branch-1");
  });

  it("source mutation cannot swap the captured staff into a privileged identity", async () => {
    const captured = validSession();
    session = captured;
    grants = [{ ...validGrant(), staffId: "owner" }];
    const grantsStarted = deferred<void>();
    const grantsResult = deferred<unknown>();
    sources.loadGrants = vi.fn(() => {
      grantsStarted.resolve();
      return grantsResult.promise;
    });
    service = new TrustedAuthorizationService(sources, () => now);
    const pending = service.assertPermission(request, "sale.create");
    await grantsStarted.promise;
    captured.staffId = "owner";
    grantsResult.resolve(grants);
    await denied(pending);
  });

  it("checks expiry after asynchronous source reads, not only at invocation", async () => {
    const started = deferred<void>();
    const result = deferred<unknown>();
    sources.loadGrants = vi.fn(() => {
      started.resolve();
      return result.promise;
    });
    service = new TrustedAuthorizationService(sources, () => now);
    const pending = service.assertPermission(request, "sale.create");
    await started.promise;
    now = "2026-10-14T01:00:00Z";
    result.resolve(grants);
    await denied(pending);
  });

  it("returned contexts are independently copied and never freeze or mutate source records", async () => {
    const original = validSession();
    session = original;
    const context = await service.assertPermission(request, "sale.create");
    const second = await service.assertPermission(request, "sale.create");
    expect(second).not.toBe(context);
    expect(Object.isFrozen(original)).toBe(false);
    original.staffId = "another";
    expect(context.staffId).toBe("staff-1");
    await denied(service.assertPermission(request, "sale.create"));
  });

  it("captures injected provider functions and prevents container replacement", async () => {
    grants = [];
    sources.loadGrants = async () => [validGrant()];
    await denied(service.assertPermission(request, "sale.create"));
  });

  it("rejects getters in source objects and grant arrays without invoking them", async () => {
    const getter = vi.fn(() => true);
    session = Object.defineProperty(validSession(), "active", { get: getter });
    await denied(service.assertPermission(request, "sale.create"));
    expect(getter).not.toHaveBeenCalled();
    session = validSession();
    const array = [validGrant()];
    Object.defineProperty(array, "0", { get: getter });
    grants = array;
    await denied(service.assertPermission(request, "sale.create"));
    expect(getter).not.toHaveBeenCalled();
  });

  it.each(["invalid", "2026-02-30T00:00:00Z", "2026-10-14T00:30:00.00001Z"])(
    "rejects malformed trusted clock %s",
    async (value) => {
      now = value;
      await denied(service.assertPermission(request, "sale.create"));
    },
  );

  it("redacts clock exceptions and denies a clock moving backwards", async () => {
    service = new TrustedAuthorizationService(sources, () => {
      throw new Error(credential);
    });
    await denied(service.resolveSession(request));
    service = new TrustedAuthorizationService(
      sources,
      vi
        .fn()
        .mockReturnValueOnce(now)
        .mockReturnValueOnce("2026-10-14T00:29:59Z"),
    );
    await denied(service.assertPermission(request, "sale.create"));
  });

  it("denies malformed dependency configuration with a stable error", () => {
    expect(
      () =>
        new TrustedAuthorizationService(
          null as unknown as TrustedAuthorizationSources,
          () => now,
        ),
    ).toThrow(AuthorizationDeniedError);
    expect(
      () =>
        new TrustedAuthorizationService(
          sources,
          undefined as unknown as () => string,
        ),
    ).toThrow("authorization_denied");
  });

  it("does not invoke caller getters or expose synchronous/non-Error source failures", async () => {
    const getter = vi.fn(() => credential);
    const accessorRequest = Object.defineProperty(
      { ...request },
      "sessionReference",
      { get: getter },
    );
    await denied(service.resolveSession(accessorRequest));
    expect(getter).not.toHaveBeenCalled();
    expect(sources.findSession).not.toHaveBeenCalled();
    sources.findSession = () => {
      throw { credential, details: "sensitive details" };
    };
    service = new TrustedAuthorizationService(sources, () => now);
    await denied(service.resolveSession(request));
  });

  it("can recover on a subsequent check without caching an earlier failure or allow", async () => {
    grants = [];
    await denied(service.assertPermission(request, "sale.create"));
    grants = [validGrant()];
    await service.assertPermission(request, "sale.create");
    grants = [];
    await denied(service.assertPermission(request, "sale.create"));
    expect(sources.loadGrants).toHaveBeenCalledTimes(3);
  });

  it("denies a sparse grant array with an inherited numeric descriptor", async () => {
    grants = Array(1);
    const matchingGrant = validGrant();
    await deniedWithPrototypeProperty("0", { value: matchingGrant });
  });

  it("denies an accessor session field with an inherited descriptor value", async () => {
    const getter = vi.fn(() => true);
    // Build accessor descriptors before installing Object.prototype.value.
    session = Object.defineProperty(validSession(), "active", { get: getter });
    await deniedWithPrototypeProperty("value", true);
    expect(getter).not.toHaveBeenCalled();
  });

  it("denies an accessor grant entry with an inherited descriptor value", async () => {
    const matchingGrant = validGrant();
    const getter = vi.fn(() => matchingGrant);
    const array = [matchingGrant];
    Object.defineProperty(array, "0", { get: getter });
    grants = array;
    await deniedWithPrototypeProperty("value", matchingGrant);
    expect(getter).not.toHaveBeenCalled();
  });

  it("preserves valid own data in null-prototype records", async () => {
    const plainContext = await service.assertPermission(request, "sale.create");
    session = Object.assign(Object.create(null), validSession());
    staff = Object.assign(Object.create(null), staff);
    device = Object.assign(Object.create(null), device);
    membership = Object.assign(Object.create(null), membership);
    grants = [Object.assign(Object.create(null), validGrant())];
    const nullPrototypeRequest = Object.assign(
      Object.create(null),
      request,
    ) as SessionReferenceRequest;
    const context = await service.assertPermission(
      nullPrototypeRequest,
      "sale.create",
    );
    expect(context).toEqual(plainContext);
    expect(context).not.toBe(plainContext);
    expect(Object.isFrozen(context)).toBe(true);
  });
});
