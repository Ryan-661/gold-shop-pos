import { afterEach, describe, expect, it, vi } from "vitest";
import { exactDecimal, exactRational } from "../common";
import { fixtureGrade, fixturePurposeRate } from "./purityRate.test-support";
import { resolveCurrentShopRate } from "./shopRateCurrent";
import type { ShopRatePurpose } from "./shopRateDay";
import {
  planShopRatePublication,
  type SyntheticShopRatePublicationCommand,
  type SyntheticShopRatePublicationState,
} from "./shopRatePublicationPlan";

const atUtc = "2026-10-15T00:30:00Z";
function command(
  purpose: ShopRatePurpose = "SHOP_SELL",
  suffix = "1",
  amount = "8000000",
): SyntheticShopRatePublicationCommand {
  return structuredClone({
    operation: "publish_shop_rate",
    retryId: `retry-${suffix}`,
    publicationId: `publication-${suffix}`,
    actorId: "synthetic-actor",
    branchId: "branch-1",
    deviceId: "synthetic-device",
    quote: {
      ...fixturePurposeRate(purpose, amount),
      id: `quote-${suffix}`,
      version: suffix,
      purity: fixtureGrade("15-pae"),
    },
    expectedCurrent: null,
    confirmationIntent: { confirm: true, rateDate: "2026-10-15" },
    audit: { reason: "စမ်းသပ်ချက်", note: "Synthetic only" },
  });
}
function state(): SyntheticShopRatePublicationState {
  return { current: null, recordedRetry: null };
}
function run(
  input: unknown = command(),
  current: unknown = state(),
  at: unknown = atUtc,
) {
  return planShopRatePublication(
    input as SyntheticShopRatePublicationCommand,
    current as SyntheticShopRatePublicationState,
    at as string,
  );
}
function newPlan(
  input: SyntheticShopRatePublicationCommand = command(),
  current: SyntheticShopRatePublicationState = state(),
  at = atUtc,
) {
  const result = run(input, current, at);
  if (result.kind !== "new_plan") throw new Error("invalid_test_fixture");
  return result.retryResult;
}
function changed<T>(input: T, path: string, replacement: unknown): T {
  const copy = structuredClone(input);
  const parts = path.split(".");
  let target = copy as Record<string, unknown>;
  for (const key of parts.slice(0, -1))
    target = target[key] as Record<string, unknown>;
  target[parts.at(-1)!] = replacement;
  return copy;
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe.each(["SHOP_BUY", "SHOP_SELL"] as const)(
  "%s synthetic publication planning",
  (purpose) => {
    it("prepares first-publication evidence together and the existing resolver accepts its binding", () => {
      const input = command(purpose);
      const result = run(input);
      expect(result).toMatchObject({
        scope: "publication_plan_only",
        kind: "new_plan",
      });
      const proposal = newPlan(input);
      const records = proposal.records;
      expect(records.publication).toMatchObject({
        id: input.publicationId,
        publishedAtUtc: atUtc,
        quote: { mmkPerKyattha: exactDecimal("8000000"), rateType: purpose },
      });
      expect(records.confirmation).toMatchObject({
        publicationId: input.publicationId,
        confirmedAtUtc: atUtc,
        rateDate: "2026-10-15",
      });
      expect(records.audit).toMatchObject({
        command: input,
        occurredAtUtc: atUtc,
        rateDate: "2026-10-15",
      });
      const binding = resolveCurrentShopRate(
        { branchId: input.branchId, purity: input.quote.purity, purpose },
        records.nextCurrentReference,
        records.publication,
        records.confirmation,
        atUtc,
      );
      expect(binding.scope).toBe("current_reference_and_day_binding_only");
      expect(binding.quote.mmkPerKyattha).toEqual(input.quote.mmkPerKyattha);
      expect(result).not.toHaveProperty("committed");
      expect(result).not.toHaveProperty("authorized");
    });

    it("replaces one exact expected-current reference without changing the supplied old records", () => {
      const first = newPlan(command(purpose));
      const current = {
        current: first.records.nextCurrentReference,
        recordedRetry: null,
      };
      const replacement = {
        ...command(purpose, "2", "8500000"),
        expectedCurrent: current.current,
      };
      const before = structuredClone({ first, current, replacement });
      const result = newPlan(replacement, current, "2026-10-15T01:30:00Z");
      expect(result.records.nextCurrentReference.publicationId).toBe(
        "publication-2",
      );
      expect(result.records.publication.quote.mmkPerKyattha).toEqual(
        exactDecimal("8500000"),
      );
      expect({ first, current, replacement }).toEqual(before);
      expect(first.records.publication.publishedAtUtc).toBe(atUtc);
    });

    it("rejects stale competing commands against an updated snapshot, without claiming race prevention", () => {
      const first = newPlan(command(purpose));
      const initial = {
        current: first.records.nextCurrentReference,
        recordedRetry: null,
      };
      const a = {
        ...command(purpose, "2", "8500000"),
        expectedCurrent: initial.current,
      };
      const b = {
        ...command(purpose, "3", "9000000"),
        expectedCurrent: initial.current,
      };
      const plannedA = newPlan(a, initial);
      // Both pure plans can succeed against the same old snapshot: no real atomic boundary exists.
      expect(run(b, initial).kind).toBe("new_plan");
      const updated = {
        current: plannedA.records.nextCurrentReference,
        recordedRetry: null,
      };
      const before = structuredClone({ updated, b });
      expect(() => run(b, updated)).toThrow(
        "shop_rate_expected_current_mismatch",
      );
      expect({ updated, b }).toEqual(before);
    });

    it.each([
      ["publicationId", "wrong-publication"],
      ["quote.id", "wrong-quote"],
      ["quote.version", "changed"],
      ["quote.mmkPerKyattha", exactDecimal("8500000")],
      ["quote.weightStandard.gramsPerKyattha", exactDecimal("32")],
      ["quote.weightStandard.version", "changed"],
      ["quote.purity.definitionVersion", "changed"],
      ["quote.source", "changed-source"],
      ["quote.effectiveAtUtc", "2026-10-01T00:00:00Z"],
    ])(
      "rejects changed expected-current %s, even with other identical content",
      (path, value) => {
        const current = {
          current: newPlan(command(purpose)).records.nextCurrentReference,
          recordedRetry: null,
        };
        const replacement = {
          ...command(purpose, "2"),
          expectedCurrent: changed(current.current, path, value),
        };
        expect(() => run(replacement, current)).toThrow(
          "shop_rate_expected_current_mismatch",
        );
      },
    );

    it("requires explicit absence and rejects implicit replacement or identity collisions", () => {
      const first = newPlan(command(purpose));
      const current = {
        current: first.records.nextCurrentReference,
        recordedRetry: null,
      };
      expect(() => run(command(purpose, "2"), current)).toThrow(
        "shop_rate_expected_current_mismatch",
      );
      expect(() =>
        run(
          { ...command(purpose, "2"), expectedCurrent: current.current },
          state(),
        ),
      ).toThrow("shop_rate_expected_current_mismatch");
      expect(() =>
        run(
          {
            ...command(purpose, "2"),
            publicationId: current.current.publicationId,
            expectedCurrent: current.current,
          },
          current,
        ),
      ).toThrow("shop_rate_publication_identity_conflict");
      const alteredRevision = {
        ...command(purpose, "1", "8500000"),
        publicationId: "publication-2",
        expectedCurrent: current.current,
      };
      expect(() => run(alteredRevision, current)).toThrow(
        "shop_rate_quote_revision_conflict",
      );
    });

    it("permits unchanged exact quotes with a new publication identity, not a reconfirmation command", () => {
      const first = newPlan(command(purpose));
      const current = {
        current: first.records.nextCurrentReference,
        recordedRetry: null,
      };
      const input = {
        ...command(purpose, "2"),
        quote: first.command.quote,
        expectedCurrent: current.current,
      };
      expect(newPlan(input, current).records.publication.id).toBe(
        "publication-2",
      );
    });

    it("replays copied history with no new plan records and preserves a newer reference at midnight", () => {
      const original = command(purpose),
        first = newPlan(original);
      const replacement = {
        ...command(purpose, "2", "8500000"),
        expectedCurrent: first.records.nextCurrentReference,
      };
      const second = newPlan(
        replacement,
        { current: first.records.nextCurrentReference, recordedRetry: null },
        "2026-10-15T01:30:00Z",
      );
      const current = {
        current: second.records.nextCurrentReference,
        recordedRetry: first,
      };
      const before = structuredClone({ original, current });
      const replay = run(original, current, "2026-10-15T17:30:00Z");
      expect(replay).toMatchObject({
        scope: "publication_plan_only",
        kind: "historical_replay",
        historicalResult: first,
      });
      expect(replay).not.toHaveProperty("retryResult");
      expect(replay).not.toHaveProperty("records");
      expect(replay).not.toHaveProperty("nextCurrentReference");
      if (replay.kind !== "historical_replay")
        throw new Error("invalid_test_result");
      expect(replay.historicalResult).not.toBe(first);
      expect(replay.historicalResult.records.confirmation.rateDate).toBe(
        "2026-10-15",
      );
      expect({ original, current }).toEqual(before);
      expect(current.current.publicationId).toBe("publication-2");
    });

    it("checks replay before new-command date or expected-current conditions", () => {
      const original = command(purpose),
        first = newPlan(original);
      expect(
        run(
          original,
          { current: null, recordedRetry: first },
          "2026-10-16T00:30:00Z",
        ).kind,
      ).toBe("historical_replay");
      expect(() =>
        run(
          original,
          { current: first.records.nextCurrentReference, recordedRetry: null },
          "2026-10-16T00:30:00Z",
        ),
      ).toThrow("shop_rate_expected_current_mismatch");
      expect(() =>
        run(
          original,
          { current: null, recordedRetry: null },
          "2026-10-16T00:30:00Z",
        ),
      ).toThrow("shop_rate_publication_confirmation_day_mismatch");
    });

    it("replays a valid replacement using its original predecessor after later replacement and midnight", () => {
      const first = newPlan(command(purpose));
      const replacement = {
        ...command(purpose, "2", "8500000"),
        expectedCurrent: first.records.nextCurrentReference,
      };
      const second = newPlan(replacement, {
        current: first.records.nextCurrentReference,
        recordedRetry: null,
      });
      const thirdCommand = {
        ...command(purpose, "3", "9000000"),
        expectedCurrent: second.records.nextCurrentReference,
      };
      const third = newPlan(thirdCommand, {
        current: second.records.nextCurrentReference,
        recordedRetry: null,
      });
      const current = {
        current: third.records.nextCurrentReference,
        recordedRetry: second,
      };
      const before = structuredClone(current);
      expect(run(replacement, current, "2026-10-16T00:30:00Z")).toEqual({
        scope: "publication_plan_only",
        kind: "historical_replay",
        historicalResult: second,
      });
      expect(current).toEqual(before);
    });

    it.each([
      "publication identity",
      "branch",
      "purpose",
      "purity identity",
      "purity definition version",
      "purity definition content",
      "quote revision content",
    ])(
      "rejects aligned historical evidence with contradictory previous %s",
      (contradiction) => {
        const generated = newPlan(command(purpose));
        let previous = {
          publicationId: "previous-publication",
          quote: {
            ...generated.command.quote,
            id: "previous-quote",
            version: "previous-version",
          },
        };
        switch (contradiction) {
          case "publication identity":
            previous = {
              ...previous,
              publicationId: generated.command.publicationId,
            };
            break;
          case "branch":
            previous = {
              ...previous,
              quote: { ...previous.quote, branchId: "branch-2" },
            };
            break;
          case "purpose":
            previous = {
              ...previous,
              quote: {
                ...previous.quote,
                rateType: purpose === "SHOP_BUY" ? "SHOP_SELL" : "SHOP_BUY",
              },
            };
            break;
          case "purity identity":
            previous = {
              ...previous,
              quote: { ...previous.quote, purity: fixtureGrade("16-pae") },
            };
            break;
          case "purity definition version":
            previous = {
              ...previous,
              quote: {
                ...previous.quote,
                purity: {
                  ...previous.quote.purity,
                  definitionVersion: "different-definition",
                },
              },
            };
            break;
          case "purity definition content":
            previous = {
              ...previous,
              quote: {
                ...previous.quote,
                purity: {
                  ...previous.quote.purity,
                  nominalPaeYway: { pae: "14", yway: "0" },
                  nominalFraction: exactRational("14", "16"),
                },
              },
            };
            break;
          case "quote revision content":
            previous = {
              ...previous,
              quote: {
                ...generated.command.quote,
                mmkPerKyattha: exactDecimal("8500000"),
              },
            };
            break;
        }
        const matchingCommand = {
          ...generated.command,
          expectedCurrent: previous,
        };
        const constructed = {
          ...generated,
          command: matchingCommand,
          records: {
            ...generated.records,
            audit: { ...generated.records.audit, command: matchingCommand },
          },
        };
        const supplied = {
          current: generated.records.nextCurrentReference,
          recordedRetry: constructed,
        };
        const before = structuredClone({ matchingCommand, supplied });
        expect(() =>
          run(matchingCommand, supplied, "2026-10-16T00:30:00Z"),
        ).toThrow("invalid_shop_rate_publication_retry_result");
        expect({ matchingCommand, supplied }).toEqual(before);
      },
    );

    it("uses exact timestamp ordering for recorded history, including equality", () => {
      const input = command(purpose);
      const first = newPlan(input, state(), "2026-10-15T00:30:00.123456789Z");
      const current = {
        current: first.records.nextCurrentReference,
        recordedRetry: first,
      };
      expect(() =>
        run(input, current, "2026-10-15T00:30:00.123456788Z"),
      ).toThrow("future_shop_rate_publication_retry_result");
      expect(run(input, current, "2026-10-15T00:30:00.1234567890Z").kind).toBe(
        "historical_replay",
      );
    });

    it("requires explicit confirmation on Myanmar rollover and can replace yesterday without reconfirming the old quote", () => {
      const input = command(purpose);
      expect(run(input, state(), "2026-10-15T17:29:59.999999999Z").kind).toBe(
        "new_plan",
      );
      expect(() => run(input, state(), "2026-10-15T17:30:00Z")).toThrow(
        "shop_rate_publication_confirmation_day_mismatch",
      );
      const first = newPlan(input);
      const nextDay = {
        ...command(purpose, "2", "8500000"),
        expectedCurrent: first.records.nextCurrentReference,
        confirmationIntent: { confirm: true as const, rateDate: "2026-10-16" },
      };
      const proposal = newPlan(
        nextDay,
        { current: first.records.nextCurrentReference, recordedRetry: null },
        "2026-10-15T17:30:00Z",
      );
      expect(proposal.records.confirmation.rateDate).toBe("2026-10-16");
      expect(first.records.confirmation.rateDate).toBe("2026-10-15");
    });
  },
);

describe("complete supported payload and recorded-result validation", () => {
  it.each([
    ["actorId", "another-actor"],
    ["deviceId", "another-device"],
    ["publicationId", "another-publication"],
    ["quote.id", "other-quote"],
    ["quote.version", "other-version"],
    ["quote.mmkPerKyattha", exactDecimal("8500000")],
    ["quote.weightStandard.gramsPerKyattha", exactDecimal("32")],
    ["quote.weightStandard.id", "other-standard"],
    ["quote.purity.names.en", "Another captured label"],
    ["quote.source", "another-source"],
    ["quote.createdBy", "another-creator"],
    ["quote.approvedBy", "another-synthetic-claim"],
    ["quote.note", "another-note"],
    ["quote.createdAtUtc", "2026-10-01T00:00:00Z"],
    ["quote.effectiveAtUtc", "2026-10-01T00:00:00Z"],
    ["quote.capturedAtUtc", "2026-10-01T00:00:00Z"],
    ["confirmationIntent.rateDate", "2026-10-16"],
    ["audit.reason", "Changed reason"],
    ["audit.note", "Changed note"],
    ["audit", {}],
  ])("rejects a reused retry identity with changed %s", (path, value) => {
    const original = command(),
      first = newPlan(original);
    const current = {
      current: first.records.nextCurrentReference,
      recordedRetry: first,
    };
    expect(() => run(changed(original, path, value), current)).toThrow(
      "shop_rate_retry_payload_mismatch",
    );
  });

  it("binds operation, branch/purpose/purity scope and expected-current evidence", () => {
    const original = command(),
      first = newPlan(original);
    const current = {
      current: first.records.nextCurrentReference,
      recordedRetry: first,
    };
    const branchChanged = {
      ...original,
      branchId: "branch-2",
      quote: { ...original.quote, branchId: "branch-2" },
    };
    const purposeChanged = {
      ...original,
      quote: { ...original.quote, rateType: "SHOP_BUY" as const },
    };
    const purityChanged = {
      ...original,
      quote: { ...original.quote, purity: fixtureGrade("16-pae") },
    };
    for (const input of [
      branchChanged,
      purposeChanged,
      purityChanged,
      { ...original, expectedCurrent: current.current },
    ])
      expect(() => run(input, current)).toThrow(
        "shop_rate_retry_payload_mismatch",
      );
    expect(() =>
      run(changed(original, "operation", "reconfirm_shop_rate"), current),
    ).toThrow("invalid_shop_rate_publication_command");
    expect(() =>
      run(changed(original, "retryId", "different-retry"), current),
    ).toThrow("shop_rate_retry_identity_mismatch");
  });

  it.each([
    ["plannedAtUtc", "2026-10-16T00:30:00Z"],
    ["records.publication.id", "altered-publication"],
    ["records.publication.publishedAtUtc", "2026-10-15T01:00:00Z"],
    ["records.publication.quote.mmkPerKyattha", exactDecimal("8500000")],
    ["records.confirmation.publicationId", "different-publication"],
    ["records.confirmation.confirmedAtUtc", "2026-10-15T01:00:00Z"],
    ["records.confirmation.rateDate", "2026-10-16"],
    ["records.nextCurrentReference.publicationId", "different-publication"],
    ["records.audit.command.actorId", "different-actor"],
    ["records.audit.command.audit.note", "altered-audit"],
    ["records.audit.occurredAtUtc", "2026-10-15T01:00:00Z"],
    ["records.audit.rateDate", "2026-10-16"],
    ["records.extra", "unsupported-record"],
  ])("rejects malformed/inconsistent historical result %s", (path, value) => {
    const original = command(),
      first = newPlan(original);
    expect(() =>
      run(original, {
        current: first.records.nextCurrentReference,
        recordedRetry: changed(first, path, value),
      }),
    ).toThrow("invalid_shop_rate_publication_retry_result");
  });

  it("binds expected-current identity/content and any capture context on replay", () => {
    const first = newPlan(),
      original = {
        ...command("SHOP_SELL", "2"),
        expectedCurrent: first.records.nextCurrentReference,
      };
    const second = newPlan(original, {
      current: first.records.nextCurrentReference,
      recordedRetry: null,
    });
    const current = {
      current: second.records.nextCurrentReference,
      recordedRetry: second,
    };
    for (const [path, value] of [
      ["expectedCurrent.publicationId", "changed"],
      ["expectedCurrent.quote.mmkPerKyattha", exactDecimal("1")],
      ["expectedCurrent.quote.capturedAtUtc", "2026-10-01T00:00:00Z"],
    ] as const)
      expect(() => run(changed(original, path, value), current)).toThrow(
        "shop_rate_retry_payload_mismatch",
      );
  });

  it("normalizes unreduced fractions without losing large exact values or Burmese/NUL metadata", () => {
    const input = {
      ...command(),
      quote: {
        ...command().quote,
        mmkPerKyattha: {
          numerator: "18014398509481986246913578",
          denominator: "14",
        },
      },
      audit: { reason: "မြန်မာ\0exact", note: "UNCHANGED" },
    };
    const first = newPlan(input);
    expect(first.records.publication.quote.mmkPerKyattha).toEqual(
      exactRational("9007199254740993123456789", "7"),
    );
    expect(first.records.audit.command.audit?.reason).toBe("မြန်မာ\0exact");
    const normalized = {
      ...input,
      quote: {
        ...input.quote,
        mmkPerKyattha: exactRational("9007199254740993123456789", "7"),
      },
    };
    expect(
      run(normalized, {
        current: first.records.nextCurrentReference,
        recordedRetry: first,
      }).kind,
    ).toBe("historical_replay");
  });
});

describe("runtime boundaries, metadata and immutability", () => {
  it.each([undefined, null, 1, 1n, true, [], {}, new String("command")])(
    "rejects malformed command/state #%#",
    (value) => {
      // Explicit undefined is deliberate; do not trigger run's fixture default.
      expect(() =>
        planShopRatePublication(
          value as SyntheticShopRatePublicationCommand,
          state(),
          atUtc,
        ),
      ).toThrow();
      expect(() =>
        planShopRatePublication(
          command(),
          value as SyntheticShopRatePublicationState,
          atUtc,
        ),
      ).toThrow();
    },
  );

  it.each([
    ["expectedCurrent", undefined],
    ["expectedCurrent", {}],
    ["confirmationIntent", undefined],
    ["confirmationIntent.confirm", false],
    ["confirmationIntent.confirm", "true"],
    ["confirmationIntent.rateDate", "2026-02-30"],
    ["quote.rateType", "REFERENCE"],
    ["quote.branchId", "branch-2"],
    ["quote.mmkPerKyattha", { numerator: "1", denominator: "0" }],
    ["quote.mmkPerKyattha.numerator", 1],
    ["quote.mmkPerKyattha.extra", "hidden"],
    ["quote.weightStandard.extra", "hidden"],
    ["quote.purity.names.extra", "hidden"],
    ["quote.extra", "hidden"],
    ["audit.extra", "hidden"],
    ["audit.note", null],
    ["owner", true],
    ["plannedAtUtc", "2026-10-01T00:00:00Z"],
    ["operation", "REFERENCE"],
  ])(
    "rejects invalid/unsupported supported-payload boundary %s",
    (path, value) => {
      expect(() => run(changed(command(), path, value))).toThrow(
        "invalid_shop_rate_publication_command",
      );
    },
  );

  it("rejects omitted expected/state evidence instead of assuming absence", () => {
    const input = structuredClone(command()) as unknown as Record<
      string,
      unknown
    >;
    Reflect.deleteProperty(input, "expectedCurrent");
    expect(() => run(input)).toThrow("invalid_shop_rate_publication_command");
    expect(() => run(command(), { recordedRetry: null })).toThrow();
    expect(() => run(command(), { current: null })).toThrow();
    expect(() =>
      run(command(), { current: undefined, recordedRetry: null }),
    ).toThrow();
  });

  it("rejects replacing another branch, purpose or purity/definition slot", () => {
    const current = {
      current: newPlan().records.nextCurrentReference,
      recordedRetry: null,
    };
    const base = {
      ...command("SHOP_SELL", "2"),
      expectedCurrent: current.current,
    };
    const inputs = [
      {
        ...base,
        branchId: "branch-2",
        quote: { ...base.quote, branchId: "branch-2" },
      },
      { ...base, quote: { ...base.quote, rateType: "SHOP_BUY" as const } },
      { ...base, quote: { ...base.quote, purity: fixtureGrade("16-pae") } },
      {
        ...base,
        quote: {
          ...base.quote,
          purity: { ...base.quote.purity, definitionVersion: "2" },
        },
      },
      {
        ...base,
        quote: {
          ...base.quote,
          purity: {
            ...base.quote.purity,
            nominalPaeYway: { pae: "14", yway: "0" },
            nominalFraction: exactRational("14", "16"),
          },
        },
      },
    ];
    for (const input of inputs)
      expect(() => run(input, current)).toThrow(
        "shop_rate_publication_slot_mismatch",
      );
  });

  it("preserves created/effective/capture metadata rather than rewriting it as action time", () => {
    const input = {
      ...command(),
      quote: {
        ...command().quote,
        createdAtUtc: "2027-01-01T00:00:00Z",
        effectiveAtUtc: "2027-02-01T00:00:00Z",
        capturedAtUtc: "2027-03-01T00:00:00Z",
      },
    };
    const first = newPlan(input);
    expect(first.records.publication.quote).toEqual(input.quote);
    expect(first.records.confirmation.quote).toEqual(input.quote);
    expect(first.records.nextCurrentReference.quote.capturedAtUtc).toBe(
      input.quote.capturedAtUtc,
    );
    expect(first.records.publication.publishedAtUtc).toBe(atUtc);
    expect(first.command.quote).toEqual(input.quote);
    const current = {
      current: first.records.nextCurrentReference,
      recordedRetry: null,
    };
    const replacement = {
      ...command("SHOP_SELL", "2"),
      expectedCurrent: changed(
        current.current,
        "quote.capturedAtUtc",
        "2027-04-01T00:00:00Z",
      ),
    };
    expect(run(replacement, current).kind).toBe("new_plan"); // Capture context is not revision identity.
  });

  it("rejects inherited fields, ordinary getters and coercion hooks without invoking them", () => {
    const hook = vi.fn(() => atUtc),
      getter = vi.fn(() => hook);
    const value = { [Symbol.toPrimitive]: hook, toString: hook, valueOf: hook };
    const accessors = Object.defineProperties(
      {},
      { toString: { get: getter }, valueOf: { get: getter } },
    );
    for (const corrupt of [value, accessors]) {
      expect(() => run(command(), state(), corrupt)).toThrow(
        "invalid_shop_rate_instant",
      );
      for (const path of [
        "retryId",
        "actorId",
        "quote.effectiveAtUtc",
        "confirmationIntent.rateDate",
        "audit.note",
      ])
        expect(() => run(changed(command(), path, corrupt))).toThrow();
    }
    const input = command();
    Object.defineProperty(input, "expectedCurrent", { get: getter });
    expect(() => run(input)).toThrow("invalid_shop_rate_publication_command");
    const polluted = structuredClone(command()) as unknown as Record<
      string,
      unknown
    >;
    Reflect.deleteProperty(polluted, "expectedCurrent");
    const saved = Object.getOwnPropertyDescriptor(
      Object.prototype,
      "expectedCurrent",
    );
    try {
      Object.defineProperty(Object.prototype, "expectedCurrent", {
        value: null,
        configurable: true,
      });
      expect(() => run(polluted)).toThrow(
        "invalid_shop_rate_publication_command",
      );
    } finally {
      if (saved)
        Object.defineProperty(Object.prototype, "expectedCurrent", saved);
      else Reflect.deleteProperty(Object.prototype, "expectedCurrent");
    }
    const inherited = Object.create(
      command(),
    ) as SyntheticShopRatePublicationCommand;
    expect(() => run(inherited)).toThrow(
      "invalid_shop_rate_publication_command",
    );
    const current = state();
    Object.defineProperty(current, "recordedRetry", { get: getter });
    expect(() => run(command(), current)).toThrow();
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it.each([
    null,
    undefined,
    1,
    1n,
    [],
    new String(atUtc),
    "2026-02-30T00:00:00Z",
    "2026-10-15T24:00:00Z",
    "2026-10-15T00:30:00+00:00",
  ])("rejects malformed explicit planning timestamp #%#", (value) => {
    expect(() =>
      planShopRatePublication(command(), state(), value as string),
    ).toThrow("invalid_shop_rate_instant");
  });

  it("preserves all input/history on failure and returns independent deeply frozen new/replay copies", () => {
    const input = command(),
      initial = state(),
      before = structuredClone({ input, initial });
    const first = newPlan(input, initial);
    const firstBefore = structuredClone(first);
    expect({ input, initial }).toEqual(before);
    function frozen(value: unknown) {
      if (value !== null && typeof value === "object") {
        expect(Object.isFrozen(value)).toBe(true);
        for (const nested of Object.values(value)) frozen(nested);
      }
    }
    frozen(first);
    expect(first.command).not.toBe(input);
    expect(first.records.audit.command).not.toBe(input);
    expect(Object.isFrozen(input)).toBe(false);
    const historical = structuredClone(first),
      current = {
        current: historical.records.nextCurrentReference,
        recordedRetry: historical,
      };
    const snapshots = structuredClone({ input, current });
    expect(() => run(changed(input, "actorId", "changed"), current)).toThrow(
      "shop_rate_retry_payload_mismatch",
    );
    expect({ input, current }).toEqual(snapshots);
    const replay = run(input, current);
    frozen(replay);
    if (replay.kind !== "historical_replay")
      throw new Error("invalid_test_result");
    expect(replay.historicalResult).not.toBe(historical);
    const saved = structuredClone(replay);
    Object.assign(input.quote.mmkPerKyattha, { numerator: "1" });
    Object.assign(
      historical.records.publication.quote.weightStandard.gramsPerKyattha,
      { numerator: "1" },
    );
    Object.assign(current.current, { publicationId: "changed" });
    expect(replay).toEqual(saved);
    expect(first).toEqual(firstBefore);
  });

  it("accepts null-prototype own data and depends only on explicit time", () => {
    const input = command(),
      current = state();
    Object.setPrototypeOf(input, null);
    Object.setPrototypeOf(current, null);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));
    vi.stubEnv("TZ", "America/Los_Angeles");
    const first = run(input, current);
    vi.stubEnv("TZ", "Asia/Tokyo");
    expect(run(input, current)).toEqual(first);
  });
});
