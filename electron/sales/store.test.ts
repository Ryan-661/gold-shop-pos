import { beforeEach, afterEach, describe, expect, it } from "vitest";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { InventoryStore } from "../inventory/store";
import { JewelrySaleStore, type SaleEvidenceProtection } from "./store";
import { APP_MIGRATIONS } from "../appMigrations";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import { captureSaleCommand } from "../../src/core/gold/jewelryCheckout";
import { salePricing } from "../../src/core/gold/jewelryCheckout.test-support";
import { exactDecimal } from "../../src/core/common";
import { verifyMigrationHistory } from "../storage/migrations";
const passphrase = "synthetic-sale-test-owner-passphrase";

describe("isolated owner-authorized jewelry sale transaction", () => {
  let dir: string,
    filename: string,
    db: SqliteConnection,
    rates: GoldRateStore,
    inventory: InventoryStore,
    sales: JewelrySaleStore,
    millis: number,
    protection: SaleEvidenceProtection;
  const clock = () => new Date(millis).toISOString(),
    advance = () => {
      millis += 2000;
    };
  function open() {
    db = new SqliteConnection(filename);
    rates = new GoldRateStore(db, clock, APP_MIGRATIONS);
    inventory = new InventoryStore(db, rates.owner);
    sales = new JewelrySaleStore(db, rates.owner, rates, protection, true);
  }
  async function publish(amount = "8000000") {
    const board = rates.read();
    const result = await rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        amountText: amount,
        confirm: true,
        confirmDate: board.rateDate,
        expectedCurrent: board.rates.find(
          (r) => r.purityGradeId === "15-pae" && r.purpose === "SHOP_SELL",
        )!.current,
      },
      passphrase,
    );
    advance();
    return result;
  }
  async function command() {
    const item = await inventory.register(
      {
        operation: "register_inventory",
        retryId: randomUUID(),
        draft: fixtureInventoryDraft({
          measurements: {
            gross: { unit: "gram", enteredText: "5.000" },
            stone: null,
            netGold: {
              unit: "traditional",
              components: { kyattha: "0", pae: "1", yway: "3" },
            },
          },
        }),
      },
      passphrase,
    );
    advance();
    const review = sales.review({ itemId: item.itemId, pricing: salePricing });
    return captureSaleCommand({
      operation: "finalize_jewelry_sale",
      retryId: randomUUID(),
      review,
      customer: { name: "စမ်းသပ် ဝယ်သူ", address: "စမ်းသပ် ရွာ", phone: null },
      payment: {
        cash: "500000",
        tender: "600000",
        mmqr: "300000",
        bank: "137500",
        provider: "KBZPay / Wave",
        electronicReceived: true,
      },
    });
  }
  function counts() {
    return [
      "jewelry_sales",
      "jewelry_sale_movements",
      "jewelry_sale_payments",
      "jewelry_sale_audit",
      "jewelry_sale_retries",
    ].map((table) => db.get(`SELECT count(*) AS n FROM ${table}`)!.n);
  }
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-sale-unit-"));
    filename = path.join(dir, "isolated.sqlite");
    millis = Date.parse("2026-10-19T01:00:00Z");
    // Test-only authenticated encryption. Production uses Windows DPAPI, exercised natively.
    const key = randomBytes(32);
    protection = {
      seal(text) {
        const iv = randomBytes(12),
          cipher = createCipheriv("aes-256-gcm", key, iv);
        const body = Buffer.concat([
          cipher.update(text, "utf8"),
          cipher.final(),
        ]);
        return Buffer.concat([iv, cipher.getAuthTag(), body]);
      },
      open(value) {
        const bytes = Buffer.from(value),
          cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
        cipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([
          cipher.update(bytes.subarray(28)),
          cipher.final(),
        ]).toString("utf8");
      },
    };
    open();
    await rates.enrollOwner(passphrase);
    await publish();
  });
  afterEach(() => {
    db.close();
    if (path.dirname(dir) !== path.resolve(tmpdir()))
      throw new Error("unsafe_test_cleanup");
    rmSync(dir, { recursive: true });
  });
  it.each([
    {
      cash: "499999.5",
      tender: "600000",
      mmqr: "300000.25",
      bank: "137500.25",
    },
    { cash: "500000", tender: "600000.5", mmqr: "300000", bank: "137500" },
    { cash: "499999.5", tender: "600000.5", mmqr: "300000.5", bank: "137500" },
  ])(
    "rejects fractional payments/tender with no settled effects: %j",
    async (amounts) => {
      const c = await command();
      const invalid = { ...c, payment: { ...c.payment, ...amounts } };
      // Simulate a previously protected request so the final trusted boundary is exercised.
      const envelope = Buffer.from(
        protection.seal(
          JSON.stringify({ version: "SALE-PENDING-V1", command: invalid }),
        ),
      ).toString("base64");
      await expect(sales.finalize(envelope, passphrase)).rejects.toThrow(
        "invalid_sale_input",
      );
      expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
      expect(
        db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
      ).toBe("1");
      expect(inventory.list({ search: "", after: null }).items).toHaveLength(1);
    },
  );
  it("authenticates pending recovery after shutdown before commit, writes nothing and completes once", async () => {
    const c = await command(),
      envelope = sales.protect(c);
    db.close();
    open();
    advance();
    await expect(
      sales.recover(envelope, "incorrect-synthetic-passphrase"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    advance();
    const recovered = await sales.recover(envelope, passphrase);
    expect(recovered).toEqual({ status: "not_committed", command: c });
    expect(Object.isFrozen(recovered)).toBe(true);
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(
      db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
    ).toBe("1");
    advance();
    const first = await sales.finalize(envelope, passphrase);
    advance();
    expect(await sales.recover(envelope, passphrase)).toEqual({
      status: "committed",
      sale: first.sale,
    });
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    advance();
    expect((await sales.finalize(envelope, passphrase)).replayed).toBe(true);
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
  it("recovers an unchanged stale pending command without repricing and refuses its finalization", async () => {
    const c = await command(),
      envelope = sales.protect(c);
    await publish("8500000");
    advance();
    const recovered = await sales.recover(envelope, passphrase);
    expect(recovered).toEqual({ status: "not_committed", command: c });
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    advance();
    await expect(sales.finalize(envelope, passphrase)).rejects.toThrow(
      "sale_rate_changed",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("recovers committed historical evidence after rate replacement and midnight without writes", async () => {
    const c = await command(),
      envelope = sales.protect(c);
    const first = await sales.finalize(envelope, passphrase);
    advance();
    await publish("8500000");
    millis += 86400000;
    db.close();
    open();
    expect(await sales.recover(envelope, passphrase)).toEqual({
      status: "committed",
      sale: first.sale,
    });
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    expect(
      db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
    ).toBe("2");
  });
  it("does not interpret incomplete prior history as an uncommitted request", async () => {
    const first = await command();
    await sales.finalize(sales.protect(first), passphrase);
    advance();
    const pending = await command(),
      envelope = sales.protect(pending);
    db.transaction((tx) =>
      tx.executeScript(
        "DROP TRIGGER jewelry_sale_audit_immutable_delete; DELETE FROM jewelry_sale_audit;",
      ),
    );
    advance();
    await expect(sales.recover(envelope, passphrase)).rejects.toThrow(
      "sale_storage_unavailable",
    );
    expect(counts()).toEqual([1n, 1n, 1n, 0n, 1n]);
    expect(
      db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
    ).toBe("2");
  });
  it("saves all evidence atomically, removes available stock, preserves intake and reopens", async () => {
    const c = await command(),
      before = inventory.detail(c.review.item.id),
      rateBefore = rates.read().rates;
    const envelope = sales.protect(c);
    expect(envelope).not.toContain(c.customer.name);
    const result = await sales.finalize(envelope, passphrase);
    expect(result.sale.reference).toBe("SALE-000001");
    expect(result.sale.checkout.goldMmk).toEqual(exactDecimal("937500"));
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    expect(inventory.list({ search: "", after: null }).items).toHaveLength(0);
    expect(inventory.detail(c.review.item.id).item).toEqual(before.item);
    expect(inventory.detail(c.review.item.id).history).toEqual(before.history);
    expect(inventory.detail(c.review.item.id).sale?.reference).toBe(
      result.sale.reference,
    );
    db.close();
    open();
    expect(verifyMigrationHistory(db, APP_MIGRATIONS)).toBe(
      APP_MIGRATIONS.length,
    );
    advance();
    expect(await sales.detail(result.sale.id, passphrase)).toEqual(result.sale);
    expect(rates.read().rates).toEqual(rateBefore);
    expect(readFileSync(filename).includes(Buffer.from(c.customer.name))).toBe(
      false,
    );
    expect(readFileSync(filename).includes(Buffer.from(passphrase))).toBe(
      false,
    );
  });
  it("replays its original exact historical outcome after replacement, midnight and reopen", async () => {
    const c = await command(),
      envelope = sales.protect(c),
      first = await sales.finalize(envelope, passphrase);
    advance();
    await publish("8500000");
    millis += 86400000;
    db.close();
    open();
    const replay = await sales.finalize(envelope, passphrase);
    expect(replay).toEqual({ ...first, replayed: true });
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    expect(
      db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
    ).toBe("2");
  });
  it("binds altered retries to the complete command without overwriting original results", async () => {
    const c = await command();
    await sales.finalize(sales.protect(c), passphrase);
    advance();
    await expect(
      sales.finalize(
        sales.protect({
          ...c,
          customer: { ...c.customer, address: "different synthetic village" },
        }),
        passphrase,
      ),
    ).rejects.toThrow("sale_conflict");
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
  it("uses an independently published 16-Pae selling quote without deriving from 15 Pae", async () => {
    const board = rates.read();
    await rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "16-pae",
        purpose: "SHOP_SELL",
        amountText: "9000000",
        expectedCurrent: null,
        confirm: true,
        confirmDate: board.rateDate,
      },
      passphrase,
    );
    advance();
    const item = await inventory.register(
      {
        operation: "register_inventory",
        retryId: randomUUID(),
        draft: fixtureInventoryDraft({
          purityId: "16-pae",
          measurements: {
            gross: null,
            stone: null,
            netGold: {
              unit: "traditional",
              components: { kyattha: "0", pae: "1", yway: "3" },
            },
          },
        }),
      },
      passphrase,
    );
    advance();
    const review = sales.review({ itemId: item.itemId, pricing: salePricing });
    expect(review.checkout.goldMmk).toEqual(exactDecimal("1054687.5"));
    expect(review.checkout.payable).toEqual(exactDecimal("1054700"));
    const outcome = await sales.finalize(
      sales.protect({
        operation: "finalize_jewelry_sale",
        retryId: randomUUID(),
        review,
        customer: {
          name: "Synthetic buyer",
          address: "Synthetic village",
          phone: null,
        },
        payment: {
          cash: "1054700",
          tender: "1100000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicReceived: false,
        },
      }),
      passphrase,
    );
    expect(outcome.sale.command.review.rate.purityGradeId).toBe("16-pae");
    expect(
      rates
        .read()
        .rates.find(
          (r) => r.purityGradeId === "15-pae" && r.purpose === "SHOP_SELL",
        )!.current!.quote.mmkPerKyattha,
    ).toEqual(exactDecimal("8000000"));
  });
  it("treats reordered object keys as the same canonical retry payload", async () => {
    const c = await command(),
      first = await sales.finalize(sales.protect(c), passphrase);
    advance();
    const reordered = {
      payment: c.payment,
      customer: {
        phone: c.customer.phone,
        address: c.customer.address,
        name: c.customer.name,
      },
      review: c.review,
      retryId: c.retryId,
      operation: c.operation,
    };
    expect(await sales.finalize(sales.protect(reordered), passphrase)).toEqual({
      ...first,
      replayed: true,
    });
  });
  it.each([
    "owner_active",
    "staff_active",
    "device_active",
    "membership_active",
  ])(
    "revalidates %s at the final guard and rolls back every sale effect",
    async (column) => {
      const c = await command();
      db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER synthetic_revocation AFTER INSERT ON jewelry_sales BEGIN UPDATE rate_identity SET ${column}=0 WHERE singleton=1; END;`,
        ),
      );
      await expect(
        sales.finalize(sales.protect(c), passphrase),
      ).rejects.toThrow("authorization_denied");
      expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
      expect(
        db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
      ).toBe("1");
      expect(
        db.get(`SELECT ${column} AS active FROM rate_identity`)!.active,
      ).toBe(1n);
    },
  );
  it("does not reinterpret an expired quote, and preserves the original unsaved intake", async () => {
    const c = await command(),
      envelope = sales.protect(c),
      item = inventory.detail(c.review.item.id).item;
    millis += 86400000;
    await expect(sales.finalize(envelope, passphrase)).rejects.toThrow(
      "sale_rate_changed",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(inventory.detail(item.id).item).toEqual(item);
  });
  it("requires fresh checkout review after next-day reconfirmation of the unchanged publication", async () => {
    const c = await command(),
      envelope = sales.protect(c);
    millis += 86400000;
    const board = rates.read();
    await rates.write(
      {
        operation: "reconfirm_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        expectedCurrent: c.review.rate.current,
        confirmDate: board.rateDate,
        confirm: true,
      },
      passphrase,
    );
    advance();
    expect(
      rates
        .read()
        .rates.find(
          (r) => r.purityGradeId === "15-pae" && r.purpose === "SHOP_SELL",
        )!.current,
    ).toEqual(c.review.rate.current);
    await expect(sales.finalize(envelope, passphrase)).rejects.toThrow(
      "sale_rate_changed",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    advance();
    const review = sales.review({
      itemId: c.review.item.id,
      pricing: salePricing,
    });
    expect(
      (await sales.finalize(sales.protect({ ...c, review }), passphrase)).sale
        .reference,
    ).toBe("SALE-000001");
  });
  it("rejects future-dated review evidence even when its quote and rate day match", async () => {
    const c = await command(),
      review = { ...c.review, atUtc: new Date(millis + 60000).toISOString() };
    await expect(
      sales.finalize(sales.protect({ ...c, review }), passphrase),
    ).rejects.toThrow("sale_rate_changed");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("prevents two competing attempts from selling the same piece", async () => {
    const c = await command(),
      first = sales.finalize(sales.protect(c), passphrase),
      second = sales.finalize(
        sales.protect({ ...c, retryId: randomUUID() }),
        passphrase,
      );
    const results = await Promise.allSettled([first, second]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
  it.each([
    "jewelry_sale_sequence",
    "jewelry_sales",
    "jewelry_sale_movements",
    "jewelry_sale_payments",
    "jewelry_sale_audit",
    "jewelry_sale_retries",
  ])(
    "rolls back every group when %s fails, then recovers the original command",
    async (table) => {
      const c = await command(),
        envelope = sales.protect(c);
      db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER synthetic_failure BEFORE ${table === "jewelry_sale_sequence" ? "UPDATE" : "INSERT"} ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END;`,
        ),
      );
      await expect(sales.finalize(envelope, passphrase)).rejects.toThrow(
        "sale_storage_unavailable",
      );
      expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
      expect(
        db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
      ).toBe("1");
      expect(inventory.list({ search: "", after: null }).items).toHaveLength(1);
      db.transaction((tx) =>
        tx.executeScript("DROP TRIGGER synthetic_failure"),
      );
      advance();
      expect((await sales.finalize(envelope, passphrase)).sale.reference).toBe(
        "SALE-000001",
      );
    },
  );
  it("denies wrong credentials, current owner revocation, sensitive reads and disabled profiles", async () => {
    const c = await command(),
      envelope = sales.protect(c);
    await expect(
      sales.finalize(envelope, "incorrect-synthetic-passphrase"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    advance();
    const inFlight = sales.finalize(envelope, passphrase);
    db.run("UPDATE rate_identity SET owner_active=0 WHERE singleton=1");
    await expect(inFlight).rejects.toThrow("authorization_denied");
    advance();
    await expect(
      sales.history({ search: "", after: null }, passphrase),
    ).rejects.toThrow("authorization_denied");
    const disabled = new JewelrySaleStore(
      db,
      rates.owner,
      rates,
      protection,
      false,
    );
    expect(() => disabled.protect(c)).toThrow("sale_disabled");
    await expect(disabled.finalize(envelope, passphrase)).rejects.toThrow(
      "sale_disabled",
    );
  });
  it("rejects a stale rate, expiry and a second sale of the same item without rebasing", async () => {
    const c = await command(),
      old = sales.protect(c);
    await publish("8500000");
    await expect(sales.finalize(old, passphrase)).rejects.toThrow(
      "sale_rate_changed",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    advance();
    const review = sales.review({
      itemId: c.review.item.id,
      pricing: salePricing,
    });
    const next = captureSaleCommand({
      ...c,
      review,
      payment: {
        ...c.payment,
        cash: review.checkout.payable.numerator,
        tender: review.checkout.payable.numerator,
        mmqr: "0",
        bank: "0",
      },
    });
    const first = await sales.finalize(sales.protect(next), passphrase);
    advance();
    await expect(
      sales.finalize(
        sales.protect({ ...next, retryId: randomUUID() }),
        passphrase,
      ),
    ).rejects.toThrow("sale_unavailable");
    expect(first.sale.reference).toBe("SALE-000001");
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
  it("rejects midnight crossing during final guards and rolls everything back", async () => {
    const c = await command(),
      envelope = sales.protect(c);
    let calls = 0;
    const midnightOwner = new (
      rates.owner
        .constructor as typeof import("../localOwner").LocalOwnerAuthority
    )(db, () =>
      ++calls >= 4 ? "2026-10-19T17:30:00Z" : "2026-10-19T17:29:59Z",
    );
    const crossing = new JewelrySaleStore(
      db,
      midnightOwner,
      rates,
      protection,
      true,
    );
    await expect(crossing.finalize(envelope, passphrase)).rejects.toThrow();
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("keeps sequence continuity across year change and touches no pawn allocation", async () => {
    const first = await command();
    expect(
      (await sales.finalize(sales.protect(first), passphrase)).sale.reference,
    ).toBe("SALE-000001");
    millis = Date.parse("2027-01-01T02:00:00Z");
    await publish();
    const second = await command();
    expect(
      (await sales.finalize(sales.protect(second), passphrase)).sale.reference,
    ).toBe("SALE-000002");
    expect(db.get("SELECT next_counter FROM pawn_sequence")?.next_counter).toBe(
      "1",
    );
    expect(db.get("SELECT count(*) AS n FROM pawn_contracts")?.n).toBe(0n);
  });
  it("fails closed on missing or incomplete sequence history and immutable edits", async () => {
    const c = await command();
    const envelope = sales.protect(c);
    db.run("UPDATE jewelry_sale_sequence SET next_counter='2'");
    await expect(sales.finalize(envelope, passphrase)).rejects.toThrow(
      "sale_storage_unavailable",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(() => db.run("DELETE FROM jewelry_sale_sequence")).toThrow();
  });
  it("rejects corrupt protected commands and unsupported fields before owner work", async () => {
    const c = await command(),
      hook = () => {
        throw new Error("must_not_run");
      };
    expect(() => sales.protect({ ...c, password: passphrase })).toThrow();
    expect(() =>
      sales.protect(Object.defineProperty({}, "operation", { get: hook })),
    ).toThrow();
    await expect(
      sales.finalize("not a protected envelope", passphrase),
    ).rejects.toThrow();
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
});
