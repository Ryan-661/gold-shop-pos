import { describe, expect, it, vi } from "vitest";
import { exactDecimal, exactRational } from "../core/common";
import {
  fixtureGrade,
  fixturePurposeRate,
} from "../core/gold/purityRate.test-support";
import { definition } from "../core/gold/shopRateEvidence";
import type { ShopRatePurpose } from "../core/gold/shopRateDay";
import {
  planShopRatePublication,
  type SyntheticShopRatePublicationCommand,
} from "../core/gold/shopRatePublicationPlan";
import {
  planShopRateReconfirmation,
  type SyntheticShopRateReconfirmationCommand,
} from "../core/gold/shopRateReconfirmationPlan";
import {
  ShopRateOwnerAuthorizationService,
  type ShopRateOwnerOperation,
} from "./shopRateOwnerAuthorization";
import {
  AuthorizationDeniedError,
  TrustedAuthorizationService,
} from "./trustedAuthorization";
import {
  OwnerCheckedShopRatePlanningService,
  ShopRatePlanningSourceError,
  type ShopRatePlanningLookup,
  type ShopRatePlanningRequest,
} from "./ownerCheckedShopRatePlanning";

const credential = "synthetic-rate-planning-credential";
const sensitive = "synthetic-private-reader-message";
const atUtc = "2026-10-15T00:30:00Z";
type Command =
  SyntheticShopRatePublicationCommand | SyntheticShopRateReconfirmationCommand;
function fixture(
  operation: ShopRateOwnerOperation = "publish_shop_rate",
  purpose: ShopRatePurpose = "SHOP_SELL",
  branchId = "branch-1",
  purityId = "15-pae",
) {
  const publication: SyntheticShopRatePublicationCommand = structuredClone({
    operation: "publish_shop_rate",
    retryId: "retry-1",
    publicationId: "publication-new",
    actorId: "staff-1",
    branchId,
    deviceId: "device-1",
    quote: {
      ...fixturePurposeRate(purpose),
      branchId,
      purity: fixtureGrade(purityId),
    },
    expectedCurrent: null,
    confirmationIntent: { confirm: true, rateDate: "2026-10-15" },
    audit: { reason: "စမ်းသပ်ချက်", note: "Synthetic only" },
  });
  const seed = planShopRatePublication(
    {
      ...publication,
      publicationId: "publication-old",
      retryId: "seed-retry",
      confirmationIntent: { confirm: true, rateDate: "2026-10-14" },
    },
    { current: null, recordedRetry: null },
    "2026-10-14T00:30:00Z",
  );
  if (seed.kind !== "new_plan") throw new Error("invalid_fixture");
  const command: Command =
    operation === "publish_shop_rate"
      ? publication
      : {
          operation,
          retryId: "retry-1",
          actorId: "staff-1",
          branchId,
          deviceId: "device-1",
          expectedCurrent: seed.retryResult.records.nextCurrentReference,
          confirmationIntent: { confirm: true, rateDate: "2026-10-15" },
          audit: { note: "Synthetic reconfirmation" },
        };
  const data = {
    atUtc,
    authNow: atUtc,
    session: {
      reference: credential,
      sessionId: "session-1",
      staffId: "staff-1",
      branchId,
      deviceId: "device-1",
      active: true,
      revoked: false,
      issuedAtUtc: "2026-10-14T00:00:00Z",
      expiresAtUtc: "2026-10-20T00:00:00Z",
    },
    staff: { staffId: "staff-1", active: true },
    device: { branchId, deviceId: "device-1", active: true },
    membership: { staffId: "staff-1", branchId, active: true },
    owner: { staffId: "staff-1", branchId, active: true },
    state: structuredClone(
      operation === "publish_shop_rate"
        ? { current: null, recordedRetry: null }
        : {
            current: seed.retryResult.records.nextCurrentReference,
            publication: seed.retryResult.records.publication,
            recordedRetry: null,
          },
    ) as unknown,
  };
  const sources = {
    findSession: vi.fn(async () => data.session),
    findStaff: vi.fn(async () => data.staff),
    findDevice: vi.fn(async () => data.device),
    findMembership: vi.fn(async () => data.membership),
    loadGrants: vi.fn(async () => []),
  };
  const ownerSource = { findOwnerBinding: vi.fn(async () => data.owner) };
  const sessions = new TrustedAuthorizationService(sources, () => data.authNow);
  const checker = new ShopRateOwnerAuthorizationService(sessions, ownerSource);
  const ownerCheck = vi.spyOn(checker, "assertOwner");
  const reader = {
    readPublication: vi.fn<
      (lookup: ShopRatePlanningLookup) => Promise<unknown>
    >(async () => data.state),
    readReconfirmation: vi.fn<
      (lookup: ShopRatePlanningLookup) => Promise<unknown>
    >(async () => data.state),
  };
  const clock = vi.fn(() => data.atUtc);
  const service = new OwnerCheckedShopRatePlanningService(
    checker,
    reader,
    clock,
  );
  const request = structuredClone({
    sessionReference: credential,
    branchId,
    deviceId: "device-1",
    command,
  });
  const read =
    operation === "publish_shop_rate"
      ? reader.readPublication
      : reader.readReconfirmation;
  const unusedRead =
    operation === "publish_shop_rate"
      ? reader.readReconfirmation
      : reader.readPublication;
  return {
    operation,
    data,
    request,
    publication,
    sources,
    ownerSource,
    checker,
    ownerCheck,
    reader,
    read,
    unusedRead,
    clock,
    service,
    seed: seed.retryResult,
  };
}
type Fixture = ReturnType<typeof fixture>;
function run(f: Fixture, request: unknown = f.request) {
  return f.operation === "publish_shop_rate"
    ? f.service.planPublication(
        request as ShopRatePlanningRequest<SyntheticShopRatePublicationCommand>,
      )
    : f.service.planReconfirmation(
        request as ShopRatePlanningRequest<SyntheticShopRateReconfirmationCommand>,
      );
}
function copyWith<T>(value: T, path: string, replacement: unknown): T {
  const result = structuredClone(value),
    keys = path.split(".");
  let target = result as Record<string, unknown>;
  for (const key of keys.slice(0, -1))
    target = target[key] as Record<string, unknown>;
  target[keys.at(-1)!] = replacement;
  return result;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function frozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) frozen(child);
}
async function denied(
  promise: Promise<unknown>,
  kind: "authorization" | "source" = "authorization",
) {
  try {
    await promise;
    throw new Error("unexpected_allow");
  } catch (error) {
    const code =
      kind === "authorization"
        ? "authorization_denied"
        : "shop_rate_planning_source_failure";
    expect(error).toBeInstanceOf(
      kind === "authorization"
        ? AuthorizationDeniedError
        : ShopRatePlanningSourceError,
    );
    expect(error).toMatchObject({ code, message: code });
    expect(error).not.toHaveProperty("cause");
    for (const text of [String(error), JSON.stringify(error)]) {
      expect(text).not.toContain(credential);
      expect(text).not.toContain(sensitive);
    }
  }
}

describe.each(["publish_shop_rate", "reconfirm_shop_rate"] as const)(
  "%s owner-checked planning",
  (operation) => {
    it.each([
      ["SHOP_BUY", "branch-1", "15-pae"],
      ["SHOP_SELL", "branch-1", "16-pae"],
      ["SHOP_BUY", "branch-2", "15-pae-2-yway"],
      ["SHOP_SELL", "branch-2", "15-pae"],
    ] as const)(
      "uses actual owner checker/planner and scopes %s / %s / %s reads",
      async (purpose, branch, grade) => {
        const f = fixture(operation, purpose, branch, grade),
          before = structuredClone({ request: f.request, data: f.data });
        const result = await run(f);
        expect(result.scope).toBe("owner_checked_rate_planning_only");
        expect(result.plan.kind).toBe("new_plan");
        expect(result.plan.scope).toBe(
          operation === "publish_shop_rate"
            ? "publication_plan_only"
            : "reconfirmation_plan_only",
        );
        expect(result.owner).toEqual({
          scope: "shop_rate_owner_binding_only",
          operation,
          staffId: "staff-1",
          sessionId: "session-1",
          branchId: branch,
          deviceId: "device-1",
        });
        expect(f.ownerCheck).toHaveBeenCalledTimes(2);
        expect(f.sources.findSession).toHaveBeenCalledTimes(4);
        expect(f.ownerSource.findOwnerBinding).toHaveBeenCalledTimes(2);
        expect(f.sources.loadGrants).not.toHaveBeenCalled();
        expect(f.read).toHaveBeenCalledOnce();
        expect(f.unusedRead).not.toHaveBeenCalled();
        const quote =
          f.request.command.operation === "publish_shop_rate"
            ? f.request.command.quote
            : f.request.command.expectedCurrent.quote;
        expect(f.read.mock.calls[0]).toEqual([
          {
            branchId: branch,
            purity: definition(quote.purity),
            purpose,
            retryId: f.request.command.retryId,
          },
        ]);
        const lookup = f.read.mock.calls[0]![0];
        frozen(lookup);
        expect(JSON.stringify(lookup)).not.toContain(credential);
        expect(lookup).not.toHaveProperty("expectedCurrent");
        expect(lookup).not.toHaveProperty("command");
        expect(lookup).not.toHaveProperty("sessionId");
        frozen(result);
        expect(result).not.toHaveProperty("state");
        expect(result).not.toHaveProperty("committed");
        expect(JSON.stringify(result)).not.toContain(credential);
        expect({ request: f.request, data: f.data }).toEqual(before);
        expect(f.ownerCheck.mock.invocationCallOrder[0]).toBeLessThan(
          f.read.mock.invocationCallOrder[0]!,
        );
        expect(f.read.mock.invocationCallOrder[0]).toBeLessThan(
          f.ownerCheck.mock.invocationCallOrder[1]!,
        );
        expect(f.ownerCheck.mock.invocationCallOrder[1]).toBeLessThan(
          f.clock.mock.invocationCallOrder[0]!,
        );
      },
    );

    it("denies non-owner before rate-state access, regardless of quote creator/approver metadata", async () => {
      const f = fixture(operation);
      f.data.owner.staffId = "different-owner";
      await denied(run(f));
      expect(f.read).not.toHaveBeenCalled();
      expect(f.clock).not.toHaveBeenCalled();
    });
    it.each(["actorId", "branchId", "deviceId"])(
      "rejects command %s mismatch without silently rebinding",
      async (key) => {
        const f = fixture(operation);
        let request = copyWith(f.request, `command.${key}`, "other");
        if (key === "branchId")
          request = copyWith(
            request,
            operation === "publish_shop_rate"
              ? "command.quote.branchId"
              : "command.expectedCurrent.quote.branchId",
            "other",
          );
        const before = structuredClone(request);
        await denied(run(f, request));
        expect(f.read).not.toHaveBeenCalled();
        expect(request).toEqual(before);
      },
    );
    it("rejects operation mismatch using the existing command validation before authorization", async () => {
      const f = fixture(operation),
        request = copyWith(
          f.request,
          "command.operation",
          operation === "publish_shop_rate"
            ? "reconfirm_shop_rate"
            : "publish_shop_rate",
        );
      await expect(run(f, request)).rejects.toThrow(
        operation === "publish_shop_rate"
          ? "invalid_shop_rate_publication_command"
          : "invalid_shop_rate_reconfirmation_command",
      );
      expect(f.ownerCheck).not.toHaveBeenCalled();
      expect(f.read).not.toHaveBeenCalled();
    });
    it("uses reader state, never expectedCurrent as a replacement for its current lookup", async () => {
      const f = fixture(operation);
      f.data.state =
        operation === "publish_shop_rate"
          ? {
              current: f.seed.records.nextCurrentReference,
              recordedRetry: null,
            }
          : {
              current: {
                ...f.seed.records.nextCurrentReference,
                publicationId: "newer",
              },
              publication: { ...f.seed.records.publication, id: "newer" },
              recordedRetry: null,
            };
      await expect(run(f)).rejects.toThrow(
        "shop_rate_expected_current_mismatch",
      );
      expect(f.read).toHaveBeenCalledOnce();
      expect(f.ownerCheck).toHaveBeenCalledTimes(2);
    });
    it("makes fresh state and authorization reads on repeated attempts, without claiming serialized commits", async () => {
      const f = fixture(operation);
      const first = await run(f),
        second = await run(f);
      expect(second).toEqual(first);
      expect(second).not.toBe(first);
      expect(second.owner).not.toBe(first.owner);
      expect(second.plan).not.toBe(first.plan);
      expect(f.read).toHaveBeenCalledTimes(2);
      expect(f.ownerCheck).toHaveBeenCalledTimes(4);
      expect(f.sources.findSession).toHaveBeenCalledTimes(8);
      f.data.state =
        operation === "publish_shop_rate"
          ? {
              current: f.seed.records.nextCurrentReference,
              recordedRetry: null,
            }
          : { current: null, publication: null, recordedRetry: null };
      await expect(run(f)).rejects.toThrow(
        operation === "publish_shop_rate"
          ? "shop_rate_expected_current_mismatch"
          : "missing_shop_rate_current_reference",
      );
    });
    it.each([
      "owner revoked",
      "session revoked",
      "session expiry",
      "session identity",
      "staff identity",
      "branch identity",
      "device identity",
      "device inactive",
      "membership inactive",
    ])(
      "denies %s observed while rate-state lookup is pending",
      async (change) => {
        const f = fixture(operation),
          lookup = deferred<unknown>(),
          entered = deferred<void>();
        f.read.mockImplementation(async () => {
          entered.resolve();
          return lookup.promise;
        });
        const pending = run(f);
        await entered.promise;
        switch (change) {
          case "owner revoked":
            f.data.owner.active = false;
            break;
          case "session revoked":
            f.data.session.revoked = true;
            break;
          case "session expiry":
            f.data.authNow = f.data.session.expiresAtUtc;
            break;
          case "session identity":
            f.data.session.sessionId = "session-2";
            break;
          case "staff identity":
            f.data.session.staffId = "staff-2";
            f.data.staff.staffId = "staff-2";
            f.data.membership.staffId = "staff-2";
            f.data.owner.staffId = "staff-2";
            break;
          case "branch identity":
            f.data.session.branchId = "branch-2";
            break;
          case "device identity":
            f.data.session.deviceId = "device-2";
            break;
          case "device inactive":
            f.data.device.active = false;
            break;
          case "membership inactive":
            f.data.membership.active = false;
            break;
        }
        lookup.resolve(f.data.state);
        await denied(pending);
        expect(f.ownerCheck).toHaveBeenCalledTimes(2);
        expect(f.clock).not.toHaveBeenCalled();
      },
    );
    it("captures request and complete command before the first asynchronous owner check", async () => {
      const f = fixture(operation),
        lookup = deferred<typeof f.data.session>(),
        entered = deferred<void>();
      f.sources.findSession.mockImplementationOnce(async () => {
        entered.resolve();
        return lookup.promise;
      });
      const before = structuredClone(f.request.command),
        pending = run(f);
      await entered.promise;
      Object.assign(f.request, {
        sessionReference: "changed",
        branchId: "changed",
        deviceId: "changed",
      });
      Object.assign(f.request.command, {
        actorId: "forged",
        deviceId: "forged",
      });
      const quote =
        f.request.command.operation === "publish_shop_rate"
          ? f.request.command.quote
          : f.request.command.expectedCurrent.quote;
      Object.assign(quote, { mmkPerKyattha: exactDecimal("1") });
      lookup.resolve(f.data.session);
      const result = await pending;
      if (result.plan.kind !== "new_plan") throw new Error("invalid_fixture");
      expect(result.plan.retryResult.command).toEqual(before);
      expect(result.owner.branchId).toBe("branch-1");
      expect(f.sources.findSession).toHaveBeenLastCalledWith(credential);
      expect(f.read.mock.calls[0]![0]).toMatchObject({
        branchId: "branch-1",
        purpose: "SHOP_SELL",
      });
      expect(Object.isFrozen(f.request)).toBe(false);
      expect(Object.isFrozen(f.request.command)).toBe(false);
    });
    it("captures state before the next authorization await and leaves supplied records mutable", async () => {
      const f = fixture(operation),
        originalState = structuredClone(f.data.state),
        lookup = deferred<typeof f.data.session>(),
        entered = deferred<void>();
      let reads = 0;
      f.sources.findSession.mockImplementation(async () => {
        if (++reads === 3) {
          entered.resolve();
          return lookup.promise;
        }
        return f.data.session;
      });
      const pending = run(f);
      await entered.promise;
      Object.assign(f.data.state as object, {
        current: { invalid: true },
        recordedRetry: { invalid: true },
      });
      lookup.resolve(f.data.session);
      const result = await pending;
      const expected =
        operation === "publish_shop_rate"
          ? planShopRatePublication(
              f.request.command as SyntheticShopRatePublicationCommand,
              originalState as Parameters<typeof planShopRatePublication>[1],
              atUtc,
            )
          : planShopRateReconfirmation(
              f.request.command as SyntheticShopRateReconfirmationCommand,
              originalState as Parameters<typeof planShopRateReconfirmation>[1],
              atUtc,
            );
      expect(result.plan).toEqual(expected);
      frozen(result);
      expect(Object.isFrozen(f.data.state)).toBe(false);
      expect(result).not.toHaveProperty("state");
      // The captured snapshot survives mutation; it is not proof that state is still current.
      await expect(run(f)).rejects.toThrow();
    });
    it("reads the injected clock after lookup/authorization so crossing midnight requires fresh explicit intent", async () => {
      const f = fixture(operation),
        lookup = deferred<unknown>(),
        entered = deferred<void>();
      f.data.atUtc = "2026-10-15T17:29:59.999999999Z";
      f.read.mockImplementationOnce(async () => {
        entered.resolve();
        return lookup.promise;
      });
      const pending = run(f);
      await entered.promise;
      expect(f.clock).not.toHaveBeenCalled();
      f.data.atUtc = "2026-10-15T17:30:00Z";
      lookup.resolve(f.data.state);
      await expect(pending).rejects.toThrow(
        operation === "publish_shop_rate"
          ? "shop_rate_publication_confirmation_day_mismatch"
          : "shop_rate_reconfirmation_day_mismatch",
      );
      const today = copyWith(
        f.request,
        "command.confirmationIntent.rateDate",
        "2026-10-16",
      );
      const result = await run(f, today);
      if (result.plan.kind !== "new_plan") throw new Error("invalid_fixture");
      expect(result.plan.retryResult.records.confirmation.rateDate).toBe(
        "2026-10-16",
      );
    });
    it("reauthorizes historical replay after replacement/midnight without sessionId in its retry payload", async () => {
      const f = fixture(operation),
        first = await run(f);
      if (first.plan.kind !== "new_plan") throw new Error("invalid_fixture");
      const recorded = structuredClone(first.plan.retryResult);
      const replacement = planShopRatePublication(
        {
          ...f.publication,
          retryId: "replacement-retry",
          publicationId: "publication-newer",
          quote: {
            ...f.publication.quote,
            id: "quote-2",
            version: "2",
            mmkPerKyattha: exactDecimal("8500000"),
          },
          expectedCurrent:
            operation === "publish_shop_rate"
              ? first.plan.scope === "publication_plan_only"
                ? first.plan.retryResult.records.nextCurrentReference
                : null
              : f.seed.records.nextCurrentReference,
          confirmationIntent: { confirm: true, rateDate: "2026-10-16" },
        },
        {
          current:
            operation === "publish_shop_rate" &&
            first.plan.scope === "publication_plan_only"
              ? first.plan.retryResult.records.nextCurrentReference
              : f.seed.records.nextCurrentReference,
          recordedRetry: null,
        },
        "2026-10-16T00:30:00Z",
      );
      if (replacement.kind !== "new_plan") throw new Error("invalid_fixture");
      f.data.state = {
        current: replacement.retryResult.records.nextCurrentReference,
        ...(operation === "reconfirm_shop_rate"
          ? { publication: replacement.retryResult.records.publication }
          : {}),
        recordedRetry: recorded,
      };
      f.data.atUtc = "2026-10-17T00:30:00Z";
      f.data.session.sessionId = "new-attempt-session";
      const before = structuredClone(f.data.state),
        result = await run(f);
      expect(result.plan).toEqual({
        scope: first.plan.scope,
        kind: "historical_replay",
        historicalResult: recorded,
      });
      expect(result.plan).not.toHaveProperty("retryResult");
      expect(result.owner.sessionId).toBe("new-attempt-session");
      expect(recorded.command).not.toHaveProperty("sessionId");
      expect(f.data.state).toEqual(before);
      expect(f.ownerCheck).toHaveBeenCalledTimes(4);
      expect(f.read).toHaveBeenCalledTimes(2);
      const altered = copyWith(
        f.request,
        "command.audit.note",
        "different supported payload",
      );
      await expect(run(f, altered)).rejects.toThrow(
        "shop_rate_retry_payload_mismatch",
      );
      f.read.mockClear();
      f.data.owner.active = false;
      await denied(run(f));
      expect(f.read).not.toHaveBeenCalled();
    });
    it("preserves huge exact fractions, standards and original metadata without treating creator/approver as authority", async () => {
      const f = fixture(operation),
        quote = {
          ...fixturePurposeRate("SHOP_SELL"),
          purity: fixtureGrade("15-pae"),
          mmkPerKyattha: exactRational(
            "900719925474099312345678901234567891",
            "7",
          ),
          createdBy: "historical-creator",
          approvedBy: "historical-approver",
          createdAtUtc: "2030-01-01T00:00:00Z",
          effectiveAtUtc: "2031-01-01T00:00:00Z",
          capturedAtUtc: "2032-01-01T00:00:00Z",
        };
      f.request = copyWith(
        f.request,
        operation === "publish_shop_rate"
          ? "command.quote"
          : "command.expectedCurrent.quote",
        quote,
      );
      if (operation === "reconfirm_shop_rate") {
        f.data.state = copyWith(
          copyWith(f.data.state, "current.quote", quote),
          "publication.quote",
          quote,
        );
      }
      const result = await run(f);
      if (result.plan.kind !== "new_plan") throw new Error("invalid_fixture");
      expect(result.plan.retryResult.records.confirmation.quote).toEqual(quote);
      expect(result.plan.retryResult.command.actorId).toBe("staff-1");
      frozen(result);
      const before = structuredClone(result);
      Object.assign(quote, { mmkPerKyattha: exactDecimal("1") });
      expect(result).toEqual(before);
    });
    it.each(["reader", "clock", "reader domain-looking exception"])(
      "redacts unexpected %s exceptions",
      async (source) => {
        const f = fixture(operation),
          error = new Error(
            source === "reader domain-looking exception"
              ? "shop_rate_expected_current_mismatch"
              : `${credential} ${sensitive}`,
          );
        if (source === "clock")
          f.clock.mockImplementation(() => {
            throw error;
          });
        else f.read.mockRejectedValue(error);
        await denied(run(f), "source");
      },
    );
    it("preserves historical-state validation errors before the second authorization await", async () => {
      const f = fixture(operation);
      f.data.state = {
        ...(f.data.state as object),
        recordedRetry: { command: { invalid: true } },
      };
      await expect(run(f)).rejects.toThrow(
        operation === "publish_shop_rate"
          ? "invalid_shop_rate_publication_retry_result"
          : "invalid_shop_rate_reconfirmation_retry_result",
      );
      expect(f.ownerCheck).toHaveBeenCalledOnce();
      expect(f.clock).not.toHaveBeenCalled();
    });
    it("preserves fixed state-validation errors and rejects getters without reading them", async () => {
      const f = fixture(operation),
        getter = vi.fn(() => null);
      f.data.state = Object.defineProperty(
        {
          recordedRetry: null,
          ...(operation === "reconfirm_shop_rate" ? { publication: null } : {}),
        },
        "current",
        { get: getter },
      );
      await expect(run(f)).rejects.toThrow("invalid_shop_rate_data");
      expect(getter).not.toHaveBeenCalled();
      expect(f.ownerCheck).toHaveBeenCalledOnce();
      expect(f.clock).not.toHaveBeenCalled();
    });
  },
);

describe("public boundary and dependency defense", () => {
  it.each([
    "owner",
    "operation",
    "context",
    "grants",
    "approval",
    "current",
    "state",
    "recordedRetry",
    "atUtc",
    "plannedAtUtc",
  ])(
    "rejects unsupported public %s without accepting supplied authority/state/time",
    async (key) => {
      const f = fixture();
      await denied(run(f, { ...f.request, [key]: true }));
      expect(f.ownerCheck).not.toHaveBeenCalled();
      expect(f.read).not.toHaveBeenCalled();
    },
  );
  it.each([null, undefined, [], {}, "request", new Date()])(
    "rejects malformed outer request %j",
    async (request) => {
      const f = fixture();
      await denied(
        f.service.planPublication(
          request as ShopRatePlanningRequest<SyntheticShopRatePublicationCommand>,
        ),
      );
      expect(f.ownerCheck).not.toHaveBeenCalled();
    },
  );
  it.each(["sessionReference", "branchId", "deviceId"])(
    "guards %s before coercion/async work",
    async (key) => {
      const f = fixture();
      for (const value of [
        null,
        undefined,
        1,
        1n,
        [],
        "",
        " bad ",
        "bad\0id",
        new String("id"),
      ])
        await denied(run(f, { ...f.request, [key]: value }));
      const hook = vi.fn(() => "id");
      await denied(
        run(f, {
          ...f.request,
          [key]: { toString: hook, [Symbol.toPrimitive]: hook },
        }),
      );
      expect(hook).not.toHaveBeenCalled();
      expect(f.ownerCheck).not.toHaveBeenCalled();
    },
  );
  it("rejects inherited/accessor/nonenumerable/unsupported/symbol request data without invoking hooks", async () => {
    const f = fixture(),
      getter = vi.fn(() => credential);
    for (const input of [
      Object.create(f.request),
      Object.defineProperty({ ...f.request }, "sessionReference", {
        get: getter,
      }),
      Object.defineProperty({ ...f.request }, "owner", { get: getter }),
      Object.defineProperty({ ...f.request }, "hidden", { value: true }),
      { ...f.request, [Symbol("owner")]: true },
    ])
      await denied(run(f, input));
    expect(getter).not.toHaveBeenCalled();
    expect(f.ownerCheck).not.toHaveBeenCalled();
  });
  it.each(["actorId", "confirmationIntent", "quote"])(
    "delegates command accessor %s rejection to the accepted validator before authorization",
    async (key) => {
      const f = fixture(),
        getter = vi.fn(() => "forged"),
        command = Object.defineProperty({ ...f.request.command }, key, {
          get: getter,
        });
      await expect(run(f, { ...f.request, command })).rejects.toThrow(
        "invalid_shop_rate_publication_command",
      );
      expect(getter).not.toHaveBeenCalled();
      expect(f.ownerCheck).not.toHaveBeenCalled();
    },
  );
  it("rejects coercible/inherited/unsupported command payloads without hooks", async () => {
    const f = fixture(),
      hook = vi.fn(() => "staff-1");
    for (const command of [
      { ...f.request.command, actorId: { toString: hook } },
      Object.create(f.request.command),
      { ...f.request.command, sessionId: "not-a-retry-field" },
      { ...f.request.command, [Symbol("extra")]: true },
    ])
      await expect(run(f, { ...f.request, command })).rejects.toThrow(
        "invalid_shop_rate_publication_command",
      );
    expect(hook).not.toHaveBeenCalled();
    expect(f.ownerCheck).not.toHaveBeenCalled();
  });
  it("accepts null-prototype request/command/state own data", async () => {
    const f = fixture(),
      request = Object.assign(Object.create(null), f.request);
    request.command = Object.assign(Object.create(null), request.command);
    f.data.state = Object.assign(Object.create(null), f.data.state);
    expect((await run(f, request)).plan.kind).toBe("new_plan");
  });
  it.each([
    "2026-02-30T00:00:00Z",
    "2026-10-15T24:00:00Z",
    123,
    null,
    undefined,
  ])(
    "preserves existing instant rejection for invalid clock result %j",
    async (time) => {
      const f = fixture();
      f.clock.mockReturnValue(time as string);
      await expect(run(f)).rejects.toThrow("invalid_shop_rate_instant");
    },
  );
  it("never invokes coercion hooks on malformed clock results", async () => {
    const f = fixture(),
      hook = vi.fn(() => atUtc);
    f.clock.mockReturnValue({
      toString: hook,
      [Symbol.toPrimitive]: hook,
    } as unknown as string);
    await expect(run(f)).rejects.toThrow("invalid_shop_rate_instant");
    expect(hook).not.toHaveBeenCalled();
  });
  it("redacts unexpected capture exceptions without forwarding source messages or invoking error getters", async () => {
    const f = fixture(),
      getter = vi.fn(() => `${credential} ${sensitive}`),
      error = new Error("private");
    Object.defineProperty(error, "message", { get: getter });
    f.data.state = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw error;
        },
      },
    );
    await denied(run(f), "source");
    expect(getter).not.toHaveBeenCalled();
  });
  it("does not turn a returned owner context into a caller credential or skip checks", async () => {
    const f = fixture(),
      first = await run(f);
    f.read.mockClear();
    await denied(run(f, { ...f.request, owner: first.owner }));
    expect(f.read).not.toHaveBeenCalled();
    f.data.session.revoked = true;
    await denied(run(f));
    expect(f.read).not.toHaveBeenCalled();
  });
  it("redacts unexpected owner-checker errors and rejects an operation mismatch from that dependency", async () => {
    const f = fixture();
    f.ownerCheck.mockRejectedValueOnce(new Error(`${credential} ${sensitive}`));
    await denied(run(f));
    f.ownerCheck.mockResolvedValueOnce({
      scope: "shop_rate_owner_binding_only",
      operation: "reconfirm_shop_rate",
      staffId: "staff-1",
      sessionId: "session-1",
      branchId: "branch-1",
      deviceId: "device-1",
    });
    await denied(run(f));
    expect(f.read).not.toHaveBeenCalled();
  });
});
