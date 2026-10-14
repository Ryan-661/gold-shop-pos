import { afterEach, describe, expect, it, vi } from "vitest";
import { exactDecimal, exactRational } from "../common";
import { fixtureGrade, fixturePurposeRate } from "./purityRate.test-support";
import { resolveCurrentShopRate } from "./shopRateCurrent";
import { myanmarRateDate, type ShopRatePurpose } from "./shopRateDay";
import { planShopRatePublication } from "./shopRatePublicationPlan";
import {
  planShopRateReconfirmation,
  type SyntheticShopRateReconfirmationCommand,
  type SyntheticShopRateReconfirmationState,
} from "./shopRateReconfirmationPlan";

const publishedAt = "2026-10-15T00:30:00Z";
const atUtc = "2026-10-16T00:30:00Z"; // 7 AM Yangon, on the next day.
function fixtures(
  purpose: ShopRatePurpose = "SHOP_SELL",
  branchId = "branch-1",
  purityId = "15-pae",
  amount = "8000000",
) {
  const plan = planShopRatePublication(
    {
      operation: "publish_shop_rate",
      retryId: "publication-retry",
      publicationId: "publication-1",
      actorId: "synthetic-owner",
      branchId,
      deviceId: "device-1",
      quote: {
        ...fixturePurposeRate(purpose, amount),
        branchId,
        purity: fixtureGrade(purityId),
      },
      expectedCurrent: null,
      confirmationIntent: { confirm: true, rateDate: "2026-10-15" },
    },
    { current: null, recordedRetry: null },
    publishedAt,
  );
  if (plan.kind !== "new_plan") throw new Error("invalid_test_fixture");
  const command: SyntheticShopRateReconfirmationCommand = {
    operation: "reconfirm_shop_rate",
    retryId: "reconfirmation-1",
    actorId: "synthetic-owner",
    branchId,
    deviceId: "device-1",
    expectedCurrent: plan.retryResult.records.nextCurrentReference,
    confirmationIntent: { confirm: true, rateDate: "2026-10-16" },
    audit: { reason: "စမ်းသပ်ချက်", note: "Unchanged synthetic quote" },
  };
  const state: SyntheticShopRateReconfirmationState = {
    current: command.expectedCurrent,
    publication: plan.retryResult.records.publication,
    recordedRetry: null,
  };
  return structuredClone({ command, state, original: plan.retryResult });
}
function run(
  command: unknown = fixtures().command,
  state: unknown = fixtures().state,
  at: unknown = atUtc,
) {
  return planShopRateReconfirmation(
    command as SyntheticShopRateReconfirmationCommand,
    state as SyntheticShopRateReconfirmationState,
    at as string,
  );
}
function newResult(
  command = fixtures().command,
  state = fixtures().state,
  at = atUtc,
) {
  const result = run(command, state, at);
  if (result.kind !== "new_plan") throw new Error("invalid_test_fixture");
  return result.retryResult;
}
function changed<T>(value: T, path: string, replacement: unknown): T {
  const copy = structuredClone(value);
  const parts = path.split(".");
  let target = copy as Record<string, unknown>;
  for (const key of parts.slice(0, -1))
    target = target[key] as Record<string, unknown>;
  target[parts.at(-1)!] = replacement;
  return copy;
}
function expectFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectFrozen(child);
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe.each(["SHOP_BUY", "SHOP_SELL"] as const)(
  "%s reconfirmation planning",
  (purpose) => {
    it.each([
      ["branch-1", "15-pae"],
      ["branch-2", "16-pae"],
      ["branch-3", "15-pae-2-yway"],
    ])(
      "preserves %s / %s and emits only confirmation/audit with retry evidence",
      (branch, purity) => {
        const f = fixtures(purpose, branch, purity),
          before = structuredClone(f);
        const result = run(f.command, f.state);
        expect(result.scope).toBe("reconfirmation_plan_only");
        expect(result.kind).toBe("new_plan");
        const planned = newResult(f.command, f.state);
        expect(Object.keys(planned.records).sort()).toEqual([
          "audit",
          "confirmation",
        ]);
        expect(planned.publicationContext).toEqual(f.state.publication);
        expect(planned.records.confirmation).toMatchObject({
          publicationId: "publication-1",
          confirmedAtUtc: atUtc,
          rateDate: "2026-10-16",
        });
        expect(planned.records.confirmation.quote).toEqual(
          f.state.publication!.quote,
        );
        expect(planned.records.audit).toEqual({
          command: f.command,
          occurredAtUtc: atUtc,
          rateDate: "2026-10-16",
        });
        expect(planned).not.toHaveProperty("committed");
        expect(planned).not.toHaveProperty("authorized");
        expect(f).toEqual(before);
        expect(f.original.records.confirmation.rateDate).toBe("2026-10-15");
        const checked = resolveCurrentShopRate(
          {
            branchId: branch,
            purpose,
            purity: f.command.expectedCurrent.quote.purity,
          },
          f.state.current!,
          planned.publicationContext,
          planned.records.confirmation,
          atUtc,
        );
        expect(checked.scope).toBe("current_reference_and_day_binding_only");
        expect(checked.quote.mmkPerKyattha).toEqual(
          f.original.command.quote.mmkPerKyattha,
        );
      },
    );

    it("needs new explicit evidence at exact midnight, not a valid prior-day confirmation", () => {
      const f = fixtures(purpose),
        selection = {
          branchId: f.command.branchId,
          purpose,
          purity: f.command.expectedCurrent.quote.purity,
        };
      const beforeMidnight = "2026-10-15T17:29:59.999999999Z",
        midnight = "2026-10-15T17:30:00Z";
      expect(
        resolveCurrentShopRate(
          selection,
          f.state.current!,
          f.state.publication!,
          f.original.records.confirmation,
          beforeMidnight,
        ).rateDate,
      ).toBe("2026-10-15");
      expect(() =>
        resolveCurrentShopRate(
          selection,
          f.state.current!,
          f.state.publication!,
          f.original.records.confirmation,
          midnight,
        ),
      ).toThrow("shop_rate_confirmation_day_mismatch");
      expect(
        newResult(f.command, f.state, midnight).records.confirmation.rateDate,
      ).toBe("2026-10-16");
      expect(() => run(f.command, f.state, beforeMidnight)).toThrow(
        "shop_rate_reconfirmation_day_mismatch",
      );
    });

    it.each(["2026-10-16T00:30:00Z", "2026-10-16T01:30:00Z"])(
      "allows explicit next-day opening at %s",
      (at) => {
        const f = fixtures(purpose);
        expect(
          newResult(f.command, f.state, at).records.confirmation.confirmedAtUtc,
        ).toBe(at);
      },
    );

    it("does not invent a same-day repetition policy or a one-per-day constraint", () => {
      const f = fixtures(purpose);
      const first = newResult(f.command, f.state);
      const second = newResult(
        { ...f.command, retryId: "second-explicit-action" },
        f.state,
        "2026-10-16T01:30:00Z",
      );
      expect(second.records.confirmation.rateDate).toBe(
        first.records.confirmation.rateDate,
      );
      expect(second.publicationContext).toEqual(first.publicationContext);
    });

    it.each(["current", "publication"])(
      "requires existing %s for new planning",
      (key) => {
        const f = fixtures(purpose);
        expect(() => run(f.command, changed(f.state, key, null))).toThrow(
          key === "current"
            ? "missing_shop_rate_current_reference"
            : "missing_shop_rate_publication",
        );
      },
    );

    it.each([
      ["publicationId", "other-publication"],
      ["quote.id", "other-quote"],
      ["quote.version", "2"],
      ["quote.mmkPerKyattha", exactDecimal("8500000")],
      ["quote.branchId", "branch-2"],
      ["quote.rateType", purpose === "SHOP_BUY" ? "SHOP_SELL" : "SHOP_BUY"],
      ["quote.purity", fixtureGrade("16-pae")],
      ["quote.purity.definitionVersion", "other-definition"],
      ["quote.weightStandard.version", "other-standard"],
      ["quote.weightStandard.gramsPerKyattha", exactDecimal("32")],
      ["quote.source", "different-source"],
      ["quote.createdBy", "different-creator"],
      ["quote.createdAtUtc", "2026-09-28T00:00:00Z"],
      ["quote.effectiveAtUtc", "2026-09-28T00:00:00Z"],
      ["quote.purity.names.en", "Other name"],
    ])(
      "rejects stale current %s under otherwise matching IDs/amounts",
      (path, value) => {
        const f = fixtures(purpose),
          state = changed(f.state, `current.${path}`, value);
        expect(() => run(f.command, state)).toThrow(
          "shop_rate_expected_current_mismatch",
        );
      },
    );

    it.each([
      ["id", "other-publication"],
      ["quote.version", "2"],
      ["quote.mmkPerKyattha", exactDecimal("8500000")],
      ["quote.weightStandard.id", "other-standard"],
      ["quote.purity.definitionVersion", "other"],
      ["quote.note", "changed"],
    ])("rejects reference/publication mismatch in %s", (path, value) => {
      const f = fixtures(purpose);
      expect(() =>
        run(f.command, changed(f.state, `publication.${path}`, value)),
      ).toThrow("shop_rate_publication_reference_mismatch");
    });

    it.each([
      ["2026-10-16T00:30:00.000000001Z", atUtc, false],
      [
        "2026-10-16T00:30:00.1234567892Z",
        "2026-10-16T00:30:00.1234567891Z",
        false,
      ],
      [
        "2026-10-16T00:30:00.1234567891Z",
        "2026-10-16T00:30:00.1234567892Z",
        true,
      ],
      ["2026-10-16T00:30:00.1Z", "2026-10-16T00:30:00.10000Z", true],
      [atUtc, atUtc, true],
    ])(
      "compares publication %s and confirmation %s exactly",
      (publication, at, succeeds) => {
        const f = fixtures(purpose),
          state = changed(f.state, "publication.publishedAtUtc", publication);
        if (succeeds) expect(run(f.command, state, at).kind).toBe("new_plan");
        else
          expect(() => run(f.command, state, at)).toThrow(
            "future_shop_rate_publication",
          );
      },
    );

    it("replays original evidence after replacement/midnight without confirming today or touching newer state", () => {
      const f = fixtures(purpose),
        original = newResult(f.command, f.state);
      const newer = planShopRatePublication(
        {
          ...f.original.command,
          retryId: "newer-publication-retry",
          publicationId: "publication-2",
          quote: {
            ...f.original.command.quote,
            id: "quote-2",
            version: "2",
            mmkPerKyattha: exactDecimal("8500000"),
          },
          expectedCurrent: f.state.current,
          confirmationIntent: { confirm: true, rateDate: "2026-10-16" },
        },
        { current: f.state.current, recordedRetry: null },
        "2026-10-16T01:30:00Z",
      );
      if (newer.kind !== "new_plan") throw new Error("invalid_test_fixture");
      const state = {
        current: newer.retryResult.records.nextCurrentReference,
        publication: newer.retryResult.records.publication,
        recordedRetry: structuredClone(original),
      };
      const before = structuredClone(state);
      const result = run(f.command, state, "2026-10-18T00:30:00Z");
      expect(result).toEqual({
        scope: "reconfirmation_plan_only",
        kind: "historical_replay",
        historicalResult: original,
      });
      expect(result).not.toHaveProperty("retryResult");
      expect(result).not.toHaveProperty("records");
      expect(state).toEqual(before);
      expect(
        run(
          f.command,
          { current: null, publication: null, recordedRetry: original },
          "2026-10-18T00:30:00Z",
        ).kind,
      ).toBe("historical_replay");
    });

    it.each([
      ["operation", "publish_shop_rate"],
      ["retryId", "other-retry"],
      ["actorId", "other-actor"],
      ["deviceId", "other-device"],
      ["confirmationIntent.rateDate", "2026-10-17"],
      ["audit.reason", "changed"],
      ["audit.note", "changed"],
      ["expectedCurrent.publicationId", "other-publication"],
      ["expectedCurrent.quote.version", "2"],
      ["expectedCurrent.quote.mmkPerKyattha", exactDecimal("8500000")],
      ["expectedCurrent.quote.capturedAtUtc", "2026-09-30T00:00:00Z"],
    ])("binds complete retry payload including %s", (path, value) => {
      const f = fixtures(purpose),
        historical = newResult(f.command, f.state);
      const altered = changed(f.command, path, value);
      expect(() =>
        run(
          altered,
          { ...f.state, recordedRetry: historical },
          "2026-10-18T00:30:00Z",
        ),
      ).toThrow(
        path === "operation"
          ? "invalid_shop_rate_reconfirmation_command"
          : path === "retryId"
            ? "shop_rate_retry_identity_mismatch"
            : "shop_rate_retry_payload_mismatch",
      );
      expect(() =>
        run(
          { ...f.command, unsupported: true },
          { ...f.state, recordedRetry: historical },
        ),
      ).toThrow("invalid_shop_rate_reconfirmation_command");
    });

    it("binds branch and audit presence, not just supplied metadata strings", () => {
      const f = fixtures(purpose),
        recordedRetry = newResult(f.command, f.state);
      const branchChanged = changed(
        changed(f.command, "branchId", "branch-2"),
        "expectedCurrent.quote.branchId",
        "branch-2",
      );
      expect(() => run(branchChanged, { ...f.state, recordedRetry })).toThrow(
        "shop_rate_retry_payload_mismatch",
      );
      const { audit: _audit, ...withoutAudit } = f.command;
      expect(_audit).toBeDefined();
      expect(() => run(withoutAudit, { ...f.state, recordedRetry })).toThrow(
        "shop_rate_retry_payload_mismatch",
      );
    });

    it.each([
      ["command.expectedCurrent.publicationId", "contradiction"],
      ["command.expectedCurrent.quote.version", "contradiction"],
      ["command.expectedCurrent.quote.mmkPerKyattha", exactDecimal("8500000")],
      ["command.expectedCurrent.quote.branchId", "branch-2"],
      [
        "command.expectedCurrent.quote.rateType",
        purpose === "SHOP_BUY" ? "SHOP_SELL" : "SHOP_BUY",
      ],
      [
        "command.expectedCurrent.quote.purity.definitionVersion",
        "contradiction",
      ],
      ["publicationContext.id", "contradiction"],
      ["publicationContext.quote.weightStandard.version", "contradiction"],
      ["publicationContext.publishedAtUtc", "2026-10-16T00:30:00.000000001Z"],
      ["command.confirmationIntent.rateDate", "2026-10-17"],
      ["plannedAtUtc", "2026-10-15T17:29:59.999999999Z"],
    ])(
      "rejects internally aligned historical contradiction %s against its own original context",
      (path, value) => {
        const f = fixtures(purpose),
          recorded = changed(newResult(f.command, f.state), path, value);
        const coherent =
          path === "command.expectedCurrent.quote.branchId"
            ? changed(recorded, "command.branchId", value)
            : recorded;
        const aligned = changed(
          coherent,
          "records.audit.command",
          coherent.command,
        );
        expect(() =>
          run(
            aligned.command,
            { ...f.state, recordedRetry: aligned },
            "2026-10-18T00:30:00Z",
          ),
        ).toThrow("invalid_shop_rate_reconfirmation_retry_result");
      },
    );

    it.each([
      ["records.confirmation.confirmedAtUtc", "2026-10-16T00:29:59Z"],
      ["records.confirmation.rateDate", "2026-10-15"],
      ["records.confirmation.publicationId", "other"],
      ["records.confirmation.quote.mmkPerKyattha", exactDecimal("8500000")],
      ["records.audit.occurredAtUtc", "2026-10-16T00:30:00.000000001Z"],
      ["records.audit.rateDate", "2026-10-17"],
      ["records.audit.command.deviceId", "other"],
      ["records.nextCurrentReference", null],
      ["publicationContext", null],
    ])(
      "rejects altered history %s without writing/repairing",
      (path, value) => {
        const f = fixtures(purpose),
          recordedRetry = changed(newResult(f.command, f.state), path, value),
          state = { ...f.state, recordedRetry },
          before = structuredClone(state);
        expect(() => run(f.command, state)).toThrow(
          "invalid_shop_rate_reconfirmation_retry_result",
        );
        expect(state).toEqual(before);
      },
    );

    it("rejects future retry outcomes exactly, permitting equal instants", () => {
      const f = fixtures(purpose),
        time = "2026-10-16T00:30:00.1234567892Z",
        recordedRetry = newResult(f.command, f.state, time);
      expect(() =>
        run(
          f.command,
          { ...f.state, recordedRetry },
          "2026-10-16T00:30:00.1234567891Z",
        ),
      ).toThrow("future_shop_rate_reconfirmation_retry_result");
      expect(run(f.command, { ...f.state, recordedRetry }, time).kind).toBe(
        "historical_replay",
      );
    });

    it("normalizes large/fractional values, returns deeply frozen independent copies and retains capture context", () => {
      const f = fixtures(
        purpose,
        "branch-1",
        "15-pae",
        "900719925474099312345678901234567890.125",
      );
      // Supply a semantically equivalent unreduced fraction, without Number.
      const amount = f.state.current!.quote.mmkPerKyattha;
      f.command = changed(f.command, "expectedCurrent.quote.mmkPerKyattha", {
        numerator: (BigInt(amount.numerator) * 2n).toString(),
        denominator: (BigInt(amount.denominator) * 2n).toString(),
      });
      const result = newResult(f.command, f.state);
      expect(result.command.expectedCurrent.quote.mmkPerKyattha).toEqual(
        amount,
      );
      expect(result.publicationContext.quote.capturedAtUtc).toBe(
        f.state.publication!.quote.capturedAtUtc,
      );
      expect(result.records.confirmation.quote.capturedAtUtc).toBe(
        f.state.publication!.quote.capturedAtUtc,
      );
      expectFrozen(result);
      expect(result.command).not.toBe(f.command);
      expect(result.publicationContext).not.toBe(f.state.publication);
      const before = structuredClone(result);
      Object.assign(
        f.command.expectedCurrent.quote.mmkPerKyattha,
        exactRational("1", "3"),
      );
      Object.assign(f.state.publication!.quote.purity.names, {
        en: "source changed",
      });
      expect(result).toEqual(before);
      expect(Object.isFrozen(f.command)).toBe(false);
      const recordedRetry = structuredClone(result);
      const replay = run(result.command, {
        current: null,
        publication: null,
        recordedRetry,
      });
      expectFrozen(replay);
      Object.assign(
        recordedRetry.publicationContext.quote.mmkPerKyattha,
        exactDecimal("1"),
      );
      expect(replay).toEqual({
        scope: "reconfirmation_plan_only",
        kind: "historical_replay",
        historicalResult: before,
      });
    });

    it("preserves valid future created/effective/capture metadata without claiming operational chronology", () => {
      const f = fixtures(purpose),
        quote = {
          ...f.state.publication!.quote,
          createdAtUtc: "2030-01-01T00:00:00Z",
          effectiveAtUtc: "2031-01-01T00:00:00Z",
          capturedAtUtc: "2032-01-01T00:00:00Z",
        };
      const command = {
        ...f.command,
        expectedCurrent: { ...f.command.expectedCurrent, quote },
      };
      const state = {
        ...f.state,
        current: command.expectedCurrent,
        publication: { ...f.state.publication!, quote },
      };
      expect(newResult(command, state).publicationContext.quote).toEqual(quote);
    });
  },
);

describe("runtime boundaries and explicit clock", () => {
  it.each([null, undefined, [], 123, "", {}, { confirm: true }])(
    "rejects missing/malformed expected reference %j",
    (value) => {
      const f = fixtures();
      expect(() =>
        run(changed(f.command, "expectedCurrent", value), f.state),
      ).toThrow("invalid_shop_rate_reconfirmation_command");
    },
  );
  it.each([false, undefined, "true", 1])(
    "requires literal true confirmation intent %j",
    (value) => {
      const f = fixtures();
      expect(() =>
        run(changed(f.command, "confirmationIntent.confirm", value), f.state),
      ).toThrow("invalid_shop_rate_reconfirmation_command");
    },
  );
  it.each([
    null,
    undefined,
    20261016,
    "2026-02-30",
    "0000-01-01",
    "2026-10-16T00:00:00Z",
  ])("validates date %j before coercion", (value) => {
    const f = fixtures();
    expect(() =>
      run(changed(f.command, "confirmationIntent.rateDate", value), f.state),
    ).toThrow("invalid_shop_rate_reconfirmation_command");
  });
  it.each([
    null,
    undefined,
    123,
    [],
    new String(atUtc),
    "2026-02-30T00:00:00Z",
    "2026-10-16T24:00:00Z",
    "2026-10-16T00:30:00+00:00",
    "0000-01-01T00:00:00Z",
  ])("rejects malformed UTC input %j", (at) => {
    const f = fixtures();
    expect(() =>
      planShopRateReconfirmation(f.command, f.state, at as string),
    ).toThrow("invalid_shop_rate_instant");
  });
  it.each([
    "operation",
    "retryId",
    "actorId",
    "branchId",
    "deviceId",
    "expectedCurrent",
    "confirmationIntent",
  ])("requires own command field %s", (key) => {
    const f = fixtures(),
      command = { ...f.command } as Record<string, unknown>;
    delete command[key];
    expect(() => run(command, f.state)).toThrow(
      "invalid_shop_rate_reconfirmation_command",
    );
  });
  it.each(["publicationId", "quote", "override", "confirmTodayAutomatically"])(
    "rejects unsupported command field %s",
    (key) => {
      const f = fixtures();
      expect(() => run({ ...f.command, [key]: true }, f.state)).toThrow(
        "invalid_shop_rate_reconfirmation_command",
      );
    },
  );
  it("rejects REFERENCE without assigning it a daily policy", () => {
    const f = fixtures();
    expect(() =>
      run(
        changed(f.command, "expectedCurrent.quote.rateType", "REFERENCE"),
        f.state,
      ),
    ).toThrow("invalid_shop_rate_reconfirmation_command");
  });
  it("rejects inherited and accessor data without invoking getters or ordinary coercion hooks", () => {
    const f = fixtures(),
      getter = vi.fn(() => f.command.expectedCurrent),
      hook = vi.fn(() => atUtc);
    const accessor = Object.defineProperty(
      { ...f.command },
      "expectedCurrent",
      { get: getter },
    );
    expect(() => run(accessor, f.state)).toThrow(
      "invalid_shop_rate_reconfirmation_command",
    );
    expect(() => run(Object.create(f.command), f.state)).toThrow(
      "invalid_shop_rate_reconfirmation_command",
    );
    const sourceAccessor = Object.defineProperty(
      { ...f.state.publication },
      "publishedAtUtc",
      { get: getter },
    );
    expect(() =>
      run(f.command, { ...f.state, publication: sourceAccessor }),
    ).toThrow();
    const inheritedState = Object.create(f.state);
    expect(() => run(f.command, inheritedState)).toThrow();
    const coercible = {
      toString: hook,
      valueOf: hook,
      [Symbol.toPrimitive]: hook,
    };
    expect(() => run(f.command, f.state, coercible)).toThrow(
      "invalid_shop_rate_instant",
    );
    expect(() =>
      run(
        {
          ...f.command,
          confirmationIntent: { confirm: true, rateDate: coercible },
        },
        f.state,
      ),
    ).toThrow("invalid_shop_rate_reconfirmation_command");
    expect(getter).not.toHaveBeenCalled();
    expect(hook).not.toHaveBeenCalled();
  });
  it("rejects nested inherited/accessor/unsupported data and malformed historical context", () => {
    const f = fixtures(),
      getter = vi.fn(() => "8000000");
    const quote = { ...f.command.expectedCurrent.quote };
    Object.defineProperty(quote, "mmkPerKyattha", { get: getter });
    expect(() =>
      run(
        {
          ...f.command,
          expectedCurrent: { ...f.command.expectedCurrent, quote },
        },
        f.state,
      ),
    ).toThrow("invalid_shop_rate_reconfirmation_command");
    expect(() =>
      run(
        changed(f.command, "expectedCurrent.quote.weightStandard.extra", true),
        f.state,
      ),
    ).toThrow("invalid_shop_rate_reconfirmation_command");
    expect(() => run(changed(f.command, "audit.extra", true), f.state)).toThrow(
      "invalid_shop_rate_reconfirmation_command",
    );
    expect(() => run(f.command, { ...f.state, unsupported: true })).toThrow();
    const recorded = structuredClone(newResult(f.command, f.state));
    Object.defineProperty(recorded, "plannedAtUtc", { get: getter });
    expect(() =>
      run(f.command, { ...f.state, recordedRetry: recorded }),
    ).toThrow();
    expect(getter).not.toHaveBeenCalled();
  });
  it.each(["retryId", "actorId", "deviceId"])(
    "rejects malformed identity %s",
    (key) => {
      const f = fixtures();
      for (const value of [null, undefined, 123, "", " ", new String("id")]) {
        expect(() => run(changed(f.command, key, value), f.state)).toThrow(
          "invalid_shop_rate_reconfirmation_command",
        );
      }
    },
  );
  it.each(["current", "publication", "recordedRetry"])(
    "requires explicit state field %s",
    (key) => {
      const f = fixtures(),
        state = { ...f.state } as Record<string, unknown>;
      delete state[key];
      expect(() => run(f.command, state)).toThrow();
      expect(() => run(f.command, changed(f.state, key, undefined))).toThrow();
    },
  );
  it.each(["2026-02-30T00:00:00Z", "not-a-time", 123, null, undefined])(
    "rejects malformed publication time %j",
    (value) => {
      const f = fixtures();
      expect(() =>
        run(f.command, changed(f.state, "publication.publishedAtUtc", value)),
      ).toThrow("invalid_shop_rate_instant");
    },
  );
  it("preserves different original outer capture contexts without treating them as revision identity", () => {
    const f = fixtures();
    const command = changed(
      f.command,
      "expectedCurrent.quote.capturedAtUtc",
      "2026-10-14T00:00:00Z",
    );
    const result = newResult(command, f.state);
    expect(result.command.expectedCurrent.quote.capturedAtUtc).toBe(
      "2026-10-14T00:00:00Z",
    );
    expect(result.publicationContext.quote.capturedAtUtc).toBe(
      f.state.publication!.quote.capturedAtUtc,
    );
    expect(result.records.confirmation.quote.capturedAtUtc).toBe(
      f.state.publication!.quote.capturedAtUtc,
    );
  });
  it("cannot prevent a later replacement race or claim persisted retry lookup", () => {
    const f = fixtures(),
      before = structuredClone(f);
    expect(newResult(f.command, f.state)).toEqual(
      newResult(f.command, f.state),
    );
    const newer = changed(f.state, "current.publicationId", "replacement");
    expect(() => run(f.command, newer)).toThrow(
      "shop_rate_expected_current_mismatch",
    );
    expect(f).toEqual(before);
  });
  it("validates historical ordering even when all proposed records align with an invalid earlier planning time", () => {
    const f = fixtures(),
      original = newResult(f.command, f.state);
    const earlier = "2026-10-16T00:30:00.1234567891Z";
    const recorded = {
      ...structuredClone(original),
      publicationContext: {
        ...original.publicationContext,
        publishedAtUtc: "2026-10-16T00:30:00.1234567892Z",
      },
      plannedAtUtc: earlier,
      records: {
        confirmation: {
          ...original.records.confirmation,
          confirmedAtUtc: earlier,
        },
        audit: { ...original.records.audit, occurredAtUtc: earlier },
      },
    };
    expect(() =>
      run(
        f.command,
        { ...f.state, recordedRetry: recorded },
        "2026-10-18T00:30:00Z",
      ),
    ).toThrow("invalid_shop_rate_reconfirmation_retry_result");
  });
  it("accepts null-prototype own data and ignores ambient clocks/timezones", () => {
    const f = fixtures();
    const command = Object.assign(Object.create(null), f.command);
    const state = Object.assign(Object.create(null), f.state);
    const baseline = run(command, state);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));
    for (const zone of ["UTC", "America/Los_Angeles", "Asia/Tokyo"]) {
      vi.stubEnv("TZ", zone);
      expect(run(command, state)).toEqual(baseline);
    }
    expect(myanmarRateDate(atUtc)).toBe("2026-10-16");
  });
});
