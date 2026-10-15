import assert from "node:assert/strict";
import { exactDecimal, exactRational } from "../../src/core/common";
import {
  fixtureGrade,
  fixturePurposeRate,
} from "../../src/core/gold/purityRate.test-support";
import { resolveCurrentShopRate } from "../../src/core/gold/shopRateCurrent";
import type { ShopRatePurpose } from "../../src/core/gold/shopRateDay";
import type { SyntheticShopRatePublicationCommand } from "../../src/core/gold/shopRatePublicationPlan";
import type { SyntheticShopRateReconfirmationCommand } from "../../src/core/gold/shopRateReconfirmationPlan";
import { calculateJewelryGoldBasedPrice } from "../../src/core/gold/jewelrySalePricing";
import {
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "../../src/core/gold/jewelryWeight";
import { createPurityPurposeRateMatrix } from "../../src/core/gold/rateMatrix";
import { capturePurposeRateSnapshot } from "../../src/core/gold/purposeRate";
import { OwnerCheckedShopRatePlanningService } from "../../src/services/ownerCheckedShopRatePlanning";
import { ShopRateOwnerAuthorizationService } from "../../src/services/shopRateOwnerAuthorization";
import { TrustedAuthorizationService } from "../../src/services/trustedAuthorization";

// All dependencies below are synthetic in-memory sources, never production adapters.
const credential = "synthetic-electron-service-credential";
const privateDetail = "synthetic-source-private-detail";
const dayOne = "2026-10-15T00:30:00Z";
const dayTwo = "2026-10-16T00:30:00Z";
const dayThree = "2026-10-17T00:30:00Z";

function fixture(purpose: ShopRatePurpose) {
  const branchId = "synthetic-branch",
    deviceId = "synthetic-device",
    staffId = "synthetic-owner";
  const data = {
    now: dayOne,
    session: {
      reference: credential,
      sessionId: "synthetic-session",
      staffId,
      branchId,
      deviceId,
      active: true,
      revoked: false,
      issuedAtUtc: "2026-10-14T00:00:00Z",
      expiresAtUtc: "2026-10-20T00:00:00Z",
    },
    owner: { staffId, branchId, active: true },
    publicationState: { current: null, recordedRetry: null } as unknown,
    reconfirmationState: null as unknown,
    reads: 0,
    afterRead: () => {},
  };
  const sessions = new TrustedAuthorizationService(
    {
      findSession: async () => data.session,
      findStaff: async () => ({ staffId, active: true }),
      findDevice: async () => ({ deviceId, branchId, active: true }),
      findMembership: async () => ({ staffId, branchId, active: true }),
      loadGrants: async () => [],
    },
    () => data.now,
  );
  const owners = new ShopRateOwnerAuthorizationService(sessions, {
    findOwnerBinding: async () => data.owner,
  });
  const read = async (state: unknown) => {
    data.reads++;
    data.afterRead();
    return state;
  };
  const service = new OwnerCheckedShopRatePlanningService(
    owners,
    {
      readPublication: async (lookup) => {
        assert.deepEqual(Object.keys(lookup).sort(), [
          "branchId",
          "purity",
          "purpose",
          "retryId",
        ]);
        assert.equal(lookup.branchId, branchId);
        assert.equal(lookup.purpose, purpose);
        assert.equal(lookup.purity.id, "15-pae");
        assertDeepFrozen(lookup);
        return read(data.publicationState);
      },
      readReconfirmation: async () => read(data.reconfirmationState),
    },
    () => data.now,
  );
  const command: SyntheticShopRatePublicationCommand = {
    operation: "publish_shop_rate",
    retryId: "synthetic-publish-retry",
    publicationId: "synthetic-publication",
    actorId: staffId,
    branchId,
    deviceId,
    quote: {
      ...fixturePurposeRate(purpose),
      branchId,
      purity: fixtureGrade("15-pae"),
    },
    expectedCurrent: null,
    confirmationIntent: { confirm: true, rateDate: "2026-10-15" },
    audit: { note: "မြန်မာ synthetic evidence" },
  };
  const bindings = { sessionReference: credential, branchId, deviceId };
  return { data, service, command, bindings };
}

function assertDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  assert(Object.isFrozen(value));
  for (const child of Object.values(value)) assertDeepFrozen(child);
}

async function rejects(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert(error instanceof Error);
    assert.equal(error.message, code);
    assert(!Object.hasOwn(error, "cause"));
    for (const text of [String(error), JSON.stringify(error)]) {
      assert(!text.includes(credential));
      assert(!text.includes(privateDetail));
    }
    return true;
  });
}

/** Same actual-module assertions run under Vitest/Node and the isolated Electron main. */
export async function runSharedServiceChecks(): Promise<{
  readonly checks: readonly string[];
  readonly serializedEvidence: readonly string[];
}> {
  const passed: string[] = [];
  const serializedEvidence: string[] = [];
  for (const purpose of ["SHOP_BUY", "SHOP_SELL"] as const) {
    const f = fixture(purpose);
    const input = { ...f.bindings, command: f.command };
    const before = structuredClone(input);
    const first = await f.service.planPublication(input);
    assert.equal(first.scope, "owner_checked_rate_planning_only");
    assert.equal(first.owner.scope, "shop_rate_owner_binding_only");
    assert.equal(first.plan.scope, "publication_plan_only");
    assert.equal(first.plan.kind, "new_plan");
    if (first.plan.kind !== "new_plan") throw new Error("unexpected_plan");
    assert.deepEqual(input, before);
    assertDeepFrozen(first);
    assert.notEqual(first.plan.retryResult.command.quote, f.command.quote);
    assert(!JSON.stringify(first).includes(credential));
    serializedEvidence.push(JSON.stringify(first));
    const original = first.plan.retryResult;
    assert.equal(original.command.audit?.note, "မြန်မာ synthetic evidence");
    passed.push(
      `${purpose}: publication, exact scopes, scoped lookup, immutable independent evidence`,
    );

    f.data.now = dayTwo;
    f.data.reconfirmationState = {
      current: original.records.nextCurrentReference,
      publication: original.records.publication,
      recordedRetry: null,
    };
    const reconfirm: SyntheticShopRateReconfirmationCommand = {
      operation: "reconfirm_shop_rate",
      retryId: "synthetic-reconfirm-retry",
      actorId: f.command.actorId,
      branchId: f.command.branchId,
      deviceId: f.command.deviceId,
      expectedCurrent: original.records.nextCurrentReference,
      confirmationIntent: { confirm: true, rateDate: "2026-10-16" },
    };
    const selected = {
      branchId: f.command.branchId,
      purity: f.command.quote.purity,
      purpose,
    };
    assert.throws(() =>
      resolveCurrentShopRate(
        selected,
        original.records.nextCurrentReference,
        original.records.publication,
        original.records.confirmation,
        dayTwo,
      ),
    );
    const nextDay = await f.service.planReconfirmation({
      ...f.bindings,
      command: reconfirm,
    });
    assert.equal(nextDay.plan.scope, "reconfirmation_plan_only");
    assert.equal(nextDay.plan.kind, "new_plan");
    if (nextDay.plan.kind !== "new_plan") throw new Error("unexpected_plan");
    assert.deepEqual(Object.keys(nextDay.plan.retryResult.records).sort(), [
      "audit",
      "confirmation",
    ]);
    const current = resolveCurrentShopRate(
      selected,
      original.records.nextCurrentReference,
      original.records.publication,
      nextDay.plan.retryResult.records.confirmation,
      dayTwo,
    );
    assert.equal(current.scope, "current_reference_and_day_binding_only");
    assertDeepFrozen(nextDay);
    serializedEvidence.push(JSON.stringify(nextDay));
    passed.push(
      `${purpose}: midnight expiry and explicit next-day reconfirmation/current-reference check`,
    );

    f.data.publicationState = {
      current: original.records.nextCurrentReference,
      recordedRetry: null,
    };
    const replacement = await f.service.planPublication({
      ...f.bindings,
      command: {
        ...f.command,
        publicationId: "synthetic-replacement",
        retryId: "synthetic-replacement-retry",
        expectedCurrent: original.records.nextCurrentReference,
        confirmationIntent: { confirm: true, rateDate: "2026-10-16" },
      },
    });
    assert.equal(replacement.plan.kind, "new_plan");
    if (replacement.plan.kind !== "new_plan")
      throw new Error("unexpected_plan");
    // Simulate a newer supplied state; these assignments are not a persistence/commit mechanism.
    f.data.now = dayThree;
    f.data.session.sessionId = "synthetic-later-session";
    f.data.publicationState = {
      current: replacement.plan.retryResult.records.nextCurrentReference,
      recordedRetry: original,
    };
    f.data.reconfirmationState = {
      current: replacement.plan.retryResult.records.nextCurrentReference,
      publication: replacement.plan.retryResult.records.publication,
      recordedRetry: nextDay.plan.retryResult,
    };
    const stateBefore = structuredClone([
      f.data.publicationState,
      f.data.reconfirmationState,
    ]);
    for (const [replayed, recorded] of [
      [await f.service.planPublication(input), original],
      [
        await f.service.planReconfirmation({
          ...f.bindings,
          command: reconfirm,
        }),
        nextDay.plan.retryResult,
      ],
    ] as const) {
      assert.equal(replayed.plan.kind, "historical_replay");
      if (replayed.plan.kind !== "historical_replay")
        throw new Error("unexpected_plan");
      assert.deepEqual(replayed.plan.historicalResult, recorded);
      assert.notEqual(replayed.plan.historicalResult, recorded);
      assert(!Object.hasOwn(replayed.plan, "retryResult"));
      assertDeepFrozen(replayed);
      serializedEvidence.push(JSON.stringify(replayed));
    }
    assert.deepEqual(
      [f.data.publicationState, f.data.reconfirmationState],
      stateBefore,
    );
    passed.push(
      `${purpose}: historical replay after replacement/midnight under a later session, no new records`,
    );

    await rejects(
      f.service.planPublication({
        ...input,
        command: { ...f.command, audit: { note: "changed" } },
      }),
      "shop_rate_retry_payload_mismatch",
    );
    f.data.session.revoked = true;
    await rejects(f.service.planPublication(input), "authorization_denied");
    await rejects(
      f.service.planReconfirmation({ ...f.bindings, command: reconfirm }),
      "authorization_denied",
    );
    passed.push(
      `${purpose}: payload mismatch and fresh authorization on historical retries`,
    );

    for (const condition of [
      "non-owner",
      "actor-mismatch",
      "expired",
      "revoked-during-read",
      "source-failure",
    ] as const) {
      const bad = fixture(purpose);
      let command = bad.command;
      switch (condition) {
        case "non-owner":
          bad.data.owner.staffId = "synthetic-other";
          break;
        case "actor-mismatch":
          command = { ...command, actorId: "synthetic-forged" };
          break;
        case "expired":
          bad.data.session.expiresAtUtc = dayOne;
          break;
        case "revoked-during-read":
          bad.data.afterRead = () => {
            bad.data.session.revoked = true;
          };
          break;
        case "source-failure":
          bad.data.afterRead = () => {
            throw new Error(`${credential} ${privateDetail}`);
          };
          break;
      }
      await rejects(
        bad.service.planPublication({ ...bad.bindings, command }),
        condition === "source-failure"
          ? "shop_rate_planning_source_failure"
          : "authorization_denied",
      );
      assert.equal(
        bad.data.reads,
        condition === "revoked-during-read" || condition === "source-failure"
          ? 1
          : 0,
      );
      passed.push(`${purpose}: ${condition} denied with redacted error`);
    }

    const malformed = fixture(purpose);
    let getterCalls = 0;
    const accessor = Object.defineProperty(
      { ...malformed.bindings, command: malformed.command },
      "sessionReference",
      {
        get() {
          getterCalls++;
          return credential;
        },
      },
    );
    await rejects(
      malformed.service.planPublication(accessor),
      "authorization_denied",
    );
    assert.equal(getterCalls, 0);
    assert.equal(malformed.data.reads, 0);
    passed.push(`${purpose}: accessor credential rejected without invocation`);

    const large = fixture(purpose);
    const amount = exactRational("900719925474099312345", "7");
    const largePlan = await large.service.planPublication({
      ...large.bindings,
      command: {
        ...large.command,
        quote: { ...large.command.quote, mmkPerKyattha: amount },
      },
    });
    if (largePlan.plan.kind !== "new_plan") throw new Error("unexpected_plan");
    assert.deepEqual(
      largePlan.plan.retryResult.records.publication.quote.mmkPerKyattha,
      amount,
    );
    serializedEvidence.push(JSON.stringify(largePlan));
    passed.push(
      `${purpose}: large fractional exact quote survives shared-service planning`,
    );
  }

  for (const [amount, expected] of [
    ["8000000", exactDecimal("937500")],
    ["8500000", exactRational("3984375", "4")],
  ] as const) {
    const f = fixture("SHOP_SELL");
    const planned = await f.service.planPublication({
      ...f.bindings,
      command: {
        ...f.command,
        quote: { ...f.command.quote, mmkPerKyattha: exactDecimal(amount) },
      },
    });
    if (planned.plan.kind !== "new_plan") throw new Error("unexpected_plan");
    const records = planned.plan.retryResult.records;
    const chosen = resolveCurrentShopRate(
      {
        branchId: f.command.branchId,
        purity: f.command.quote.purity,
        purpose: "SHOP_SELL",
      },
      records.nextCurrentReference,
      records.publication,
      records.confirmation,
      dayOne,
    );
    const priced = calculateJewelryGoldBasedPrice({
      branchId: f.command.branchId,
      itemPurity: f.command.quote.purity,
      itemWeights: {
        itemId: "synthetic-item",
        physicalNetGoldWeight: createPhysicalNetGoldWeight(exactDecimal("11")),
        workshopMakingEquivalentWeight:
          createWorkshopMakingEquivalentWeight("3"),
        shopProfitEquivalentWeight: createShopProfitEquivalentWeight("1"),
      },
      rateMatrix: createPurityPurposeRateMatrix([
        capturePurposeRateSnapshot(chosen.quote, dayOne),
      ]),
    });
    assert.deepEqual(priced.goldBasedPriceMmk, expected);
    assert.deepEqual(
      priced.itemWeights.physicalNetGoldWeight.yway,
      exactDecimal("11"),
    );
    assert.deepEqual(
      priced.itemWeights.sellingEquivalentWeight.yway,
      exactDecimal("15"),
    );
    passed.push(
      `SHOP_SELL: exact price at ${amount}, physical 11 / equivalent 15 unchanged`,
    );
  }
  return Object.freeze({
    checks: Object.freeze(passed),
    serializedEvidence: Object.freeze(serializedEvidence),
  });
}
