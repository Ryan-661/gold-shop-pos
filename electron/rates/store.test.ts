import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore, captureRateWrite } from "./store";
import type {
  RatePurpose,
  RatePurityId,
  RateWriteRequest,
} from "../../src/services/goldRateManagement";
import { calculateJewelryGoldBasedPrice } from "../../src/core/gold/jewelrySalePricing";
import {
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "../../src/core/gold/jewelryWeight";
import { capturePurposeRateSnapshot } from "../../src/core/gold/purposeRate";
import { createPurityPurposeRateMatrix } from "../../src/core/gold/rateMatrix";
import { exactDecimal } from "../../src/core/common";

// Synthetic test-only enrollment. No default owner/password exists in application code.
const password = "synthetic-owner-passphrase-only-for-tests";
describe("persistent owner-authorized rate capability", () => {
  let dir: string, filename: string, db: SqliteConnection, store: GoldRateStore;
  let millis: number;
  const now = () => new Date(millis).toISOString();
  const advance = (ms = 2000) => {
    millis += ms;
  };
  function request(
    purpose: RatePurpose = "SHOP_SELL",
    purityGradeId: RatePurityId = "15-pae",
    amountText = "8000000",
  ): RateWriteRequest {
    const board = store.read();
    return {
      operation: "publish_shop_rate",
      retryId: randomUUID(),
      purityGradeId,
      purpose,
      expectedCurrent: board.rates.find(
        (r) => r.purityGradeId === purityGradeId && r.purpose === purpose,
      )!.current,
      confirmDate: board.rateDate,
      confirm: true,
      amountText,
    };
  }
  function counts() {
    return [
      "rate_publications",
      "rate_current",
      "rate_confirmations",
      "rate_audit",
      "rate_retries",
    ].map((table) => db.get(`SELECT count(*) AS n FROM ${table}`)!.n);
  }
  beforeEach(async () => {
    millis = Date.parse("2026-10-17T01:00:00.000Z");
    dir = mkdtempSync(path.join(os.tmpdir(), "pos-rate-test-"));
    filename = path.join(dir, "rates.sqlite");
    db = new SqliteConnection(filename);
    store = new GoldRateStore(db, now);
    await store.enrollOwner(password);
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("requires a real passphrase; rejects forged identity fields and never exposes credentials", async () => {
    const input = request();
    await expect(
      store.write(input, "incorrect-synthetic-password"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    advance();
    await expect(
      store.write({ ...input, actorId: "owner" } as RateWriteRequest, password),
    ).rejects.toThrow("invalid_rate_request");
    const result = await store.write(input, password);
    expect(result.scope).toBe("committed_rate_write");
    expect(
      JSON.stringify([
        store.read(),
        store.history({
          purityGradeId: input.purityGradeId,
          purpose: input.purpose,
        }),
        db.all("SELECT * FROM rate_audit"),
        db.all("SELECT * FROM rate_retries"),
      ]),
    ).not.toContain(password);
    expect(db.get("SELECT verifier FROM rate_identity")!.verifier).not.toBe(
      password,
    );
    await expect(store.enrollOwner(password)).rejects.toThrow(
      "owner_already_enrolled",
    );
  });

  it("persists independent exact quotes, immutable history and owner binding after close/reopen", async () => {
    for (const [purpose, purity, amount] of [
      ["SHOP_SELL", "15-pae", "8000000"],
      ["SHOP_BUY", "15-pae", "7700000.125"],
      ["SHOP_SELL", "16-pae", "9007199254740993.5"],
      ["SHOP_BUY", "16-pae", "8300000"],
    ] as const) {
      await store.write(request(purpose, purity, amount), password);
      advance();
    }
    const before = store.read();
    db.close();
    db = new SqliteConnection(filename);
    store = new GoldRateStore(db, now);
    expect(store.read().rates).toEqual(before.rates);
    expect(store.read().branchId).toBe(before.branchId);
    expect(store.read().rates.every((r) => r.valid)).toBe(true);
    expect(
      store
        .read()
        .rates.find(
          (r) => r.purityGradeId === "16-pae" && r.purpose === "SHOP_SELL",
        )!.current!.quote.mmkPerKyattha,
    ).toEqual(exactDecimal("9007199254740993.5"));
    expect(() => db.run("DELETE FROM rate_publications")).toThrow();
    expect(() =>
      db.run("UPDATE rate_confirmations SET evidence='{}'"),
    ).toThrow();
    expect(() =>
      db.run("UPDATE rate_identity SET owner_id='forged'"),
    ).toThrow();
  });

  it("expires at exact Yangon midnight and explicitly reconfirms the same publication", async () => {
    millis = Date.parse("2026-10-17T17:29:59.999Z");
    await store.write(request(), password);
    const original = store.read().rates[1]!;
    expect(original.valid).toBe(true);
    advance(1);
    expect(store.read().rateDate).toBe("2026-10-18");
    expect(store.read().rates[1]!.valid).toBe(false);
    millis = Date.parse("2026-10-18T00:30:00.000Z"); // Owner opens at 7 AM.
    await store.write(
      {
        operation: "reconfirm_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        expectedCurrent: original.current,
        confirmDate: "2026-10-18",
        confirm: true,
      },
      password,
    );
    expect(store.read().rates[1]!.valid).toBe(true);
    expect(store.read().rates[1]!.current).toEqual(original.current);
    expect(
      store.history({
        purityGradeId: original.purityGradeId,
        purpose: original.purpose,
      })[0]!.confirmations,
    ).toHaveLength(2);
    expect(counts()).toEqual([1n, 1n, 2n, 2n, 2n]);
  });

  it.each(["SHOP_BUY", "SHOP_SELL"] as const)(
    "rejects stale commands and safely replays %s after replacement/midnight",
    async (purpose) => {
      const first = request(purpose);
      const outcome = await store.write(first, password);
      advance();
      const replace = request(purpose, "15-pae", "8500000");
      await store.write(replace, password);
      advance();
      await expect(
        store.write({ ...first, retryId: randomUUID() }, password),
      ).rejects.toThrow("rate_conflict");
      advance();
      await expect(
        store.write({ ...first, amountText: "8000001" }, password),
      ).rejects.toThrow("rate_conflict");
      advance();
      const current = store.read().rates;
      millis = Date.parse("2026-10-18T01:30:00.000Z");
      const replay = await store.write(first, password);
      expect(replay).toEqual({ ...outcome, replayed: true });
      expect(store.read().rates.map((r) => r.current)).toEqual(
        current.map((r) => r.current),
      );
      expect(
        store
          .read()
          .rates.find(
            (r) => r.purpose === purpose && r.purityGradeId === "15-pae",
          )!.valid,
      ).toBe(false);
      expect(counts()).toEqual([2n, 1n, 2n, 2n, 2n]);
    },
  );

  it("reconfirms at 8 AM and retries the original confirmation without new-day carry-forward", async () => {
    await store.write(request(), password);
    advance();
    millis = Date.parse("2026-10-18T01:30:00.000Z");
    const board = store.read();
    const input: RateWriteRequest = {
      operation: "reconfirm_shop_rate",
      retryId: randomUUID(),
      purpose: "SHOP_SELL",
      purityGradeId: "15-pae",
      expectedCurrent: board.rates[1]!.current,
      confirm: true,
      confirmDate: board.rateDate,
    };
    const original = await store.write(input, password);
    advance();
    await store.write(request("SHOP_SELL", "15-pae", "8500000"), password);
    advance(86400000);
    const current = store.read().rates[1]!.current;
    expect(await store.write(input, password)).toEqual({
      ...original,
      replayed: true,
    });
    expect(store.read().rates[1]!.current).toEqual(current);
    expect(store.read().rates[1]!.valid).toBe(false);
    expect(counts()).toEqual([2n, 1n, 3n, 3n, 3n]);
  });

  it.each([
    "rate_publications",
    "rate_current",
    "rate_confirmations",
    "rate_audit",
    "rate_retries",
  ])("rolls back the entire publication when %s fails", async (table) => {
    // Static synthetic test-only trigger; the adapter still owns BEGIN/COMMIT.
    db.transaction((tx) =>
      tx.executeScript(
        `CREATE TRIGGER injected_failure BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_fault'); END;`,
      ),
    );
    await expect(store.write(request(), password)).rejects.toThrow(
      "rate_storage_unavailable",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    db.transaction((tx) => tx.executeScript("DROP TRIGGER injected_failure"));
    advance();
    await expect(store.write(request(), password)).resolves.toMatchObject({
      scope: "committed_rate_write",
    });
  });

  it.each([
    "staff_active",
    "device_active",
    "membership_active",
    "owner_active",
  ])(
    "final transaction rejects %s revocation during asynchronous credential verification",
    async (flag) => {
      const pending = store.write(request(), password);
      db.run(`UPDATE rate_identity SET ${flag}=0`);
      await expect(pending).rejects.toThrow("authorization_denied");
      expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    },
  );

  it("captures mutable requests before hashing and denies overlapping authentication", async () => {
    const input = { ...request() };
    const pending = store.write(input, password);
    input.amountText = "9999999";
    await expect(store.write(request(), password)).rejects.toThrow(
      "authorization_denied",
    );
    await pending;
    expect(store.read().rates[1]!.current!.quote.mmkPerKyattha).toEqual(
      exactDecimal("8000000"),
    );
    expect(Object.isFrozen(store.read().rates[1]!.current!.quote)).toBe(true);
  });

  it("rejects coercible/accessor/extra-field inputs before hooks and keeps errors redacted", async () => {
    let calls = 0;
    const hook = () => {
      calls++;
      throw new Error(password);
    };
    for (const value of [
      null,
      1n,
      [],
      Object.defineProperty({}, "operation", { get: hook }),
      { [Symbol.toPrimitive]: hook },
      { ...request(), confirm: false },
      { ...request(), purpose: "REFERENCE" },
    ]) {
      expect(() => captureRateWrite(value)).toThrow("invalid_rate_request");
    }
    await expect(
      store.write(request(), { toString: hook } as unknown as string),
    ).rejects.toThrow("authorization_denied");
    expect(calls).toBe(0);
  });

  it("blocks backwards clock and does not substitute an unconfirmed or missing quote", async () => {
    expect(store.read().rates.every((r) => !r.valid)).toBe(true);
    await store.write(request(), password);
    advance(-1);
    expect(store.read().clockBlocked).toBe(true);
    expect(store.read().rates.every((r) => !r.valid)).toBe(true);
    await expect(store.write(request(), password)).rejects.toThrow(
      "rate_clock_blocked",
    );
  });

  it("keeps the exact pricing regressions and physical weight unchanged after replacement", async () => {
    for (const [amount, expected] of [
      ["8000000", exactDecimal("937500")],
      ["8500000", exactDecimal("996093.75")],
    ] as const) {
      await store.write(request("SHOP_SELL", "15-pae", amount), password);
      advance();
      const quote = store.read().rates[1]!.current!.quote;
      const standard = quote.weightStandard;
      const result = calculateJewelryGoldBasedPrice({
        branchId: quote.branchId,
        itemPurity: quote.purity,
        itemWeights: {
          itemId: "synthetic-item",
          physicalNetGoldWeight: createPhysicalNetGoldWeight(
            exactDecimal("11"),
            "yway",
            standard,
          ),
          workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
            exactDecimal("3"),
            standard,
          ),
          shopProfitEquivalentWeight: createShopProfitEquivalentWeight(
            exactDecimal("1"),
            standard,
          ),
        },
        rateMatrix: createPurityPurposeRateMatrix([
          capturePurposeRateSnapshot(
            { ...quote, rateType: "SHOP_SELL" },
            now(),
          ),
        ]),
      });
      expect(result.goldBasedPriceMmk).toEqual(expected);
      expect(result.itemWeights.physicalNetGoldWeight.yway).toEqual(
        exactDecimal("11"),
      );
    }
  });
  it("rolls back reconfirmation evidence together and requires owner verification even for an identical committed retry", async () => {
    const original = request();
    await store.write(original, password);
    advance();
    const current = store.read();
    const reconfirmation: RateWriteRequest = {
      operation: "reconfirm_shop_rate",
      purityGradeId: "15-pae",
      purpose: "SHOP_SELL",
      retryId: randomUUID(),
      expectedCurrent: current.rates[1]!.current,
      confirm: true,
      confirmDate: current.rateDate,
    };
    for (const table of ["rate_confirmations", "rate_audit", "rate_retries"]) {
      db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER injected_failure BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_fault'); END;`,
        ),
      );
      await expect(
        store.write({ ...reconfirmation, retryId: randomUUID() }, password),
      ).rejects.toThrow("rate_storage_unavailable");
      expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
      db.transaction((tx) => tx.executeScript("DROP TRIGGER injected_failure"));
      advance();
    }
    db.run("UPDATE rate_identity SET owner_active=0");
    await expect(store.write(original, password)).rejects.toThrow(
      "authorization_denied",
    );
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
  it("rejects a date rollover during final transaction validation without partial publication", async () => {
    millis = Date.parse("2026-10-17T17:29:59.999Z");
    const input = request();
    let reads = 0;
    const changing = new GoldRateStore(db, () =>
      new Date(millis + (++reads >= 4 ? 1 : 0)).toISOString(),
    );
    await expect(changing.write(input, password)).rejects.toThrow(
      "rate_day_changed",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("rejects a stored API retry payload that contradicts its own valid planner result", async () => {
    const input = request();
    await store.write(input, password);
    advance();
    // Simulate inconsistent storage through a test-only privileged connection.
    db.transaction((tx) => {
      tx.executeScript("DROP TRIGGER rate_retries_immutable_update");
      tx.run("UPDATE rate_retries SET payload=? WHERE id=?", [
        JSON.stringify({ ...input, amountText: "8500000" }),
        input.retryId,
      ]);
    });
    await expect(
      store.write({ ...input, amountText: "8500000" }, password),
    ).rejects.toThrow("rate_storage_unavailable");
    expect(store.read().rates[1]!.current!.quote.mmkPerKyattha).toEqual(
      exactDecimal("8000000"),
    );
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
});
