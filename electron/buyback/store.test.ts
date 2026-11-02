import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  fixtureOwner,
  independentTestProtection,
  recoveryFixture,
} from "../testing/recovery-fixtures";
import { fixtureBuybackEntry } from "../../src/core/gold/customerBuyback.test-support";
import { CustomerBuybackStore } from "./store";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { JewelrySaleStore } from "../sales/store";
import { APP_MIGRATIONS } from "../appMigrations";
import { PawnStore } from "../pawn/store";
import { DailyBooksStore } from "../books/store";
import { OwnerCorrectionsStore } from "../corrections/store";
import {
  expectedBookCash,
  totalBookTransactions,
} from "../../src/core/operations/dailyBooks";
import { captureBuybackCommand } from "../../src/core/gold/customerBuyback";
describe("trusted atomic customer buyback", { timeout: 30000 }, () => {
  let dir: string,
    f: Awaited<ReturnType<typeof recoveryFixture>>,
    store: CustomerBuybackStore;
  const protection = independentTestProtection();
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-buyback-test-"));
    f = await recoveryFixture(dir, protection);
    await f.rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_BUY",
        amountText: "7500000",
        confirm: true,
        confirmDate: f.rates.read().rateDate,
        expectedCurrent: null,
      },
      fixtureOwner,
    );
    store = new CustomerBuybackStore(
      f.db,
      f.rates.owner,
      f.rates,
      f.sales,
      protection,
      true,
    );
  });
  afterEach(() => {
    f.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function command() {
    const review = store.review(fixtureBuybackEntry());
    return captureBuybackCommand({
      retryId: randomUUID(),
      review,
      customer: {
        name: "TEST မြန်မာ seller",
        address: "TEST village",
        phone: null,
      },
      sellerEntitled: true,
      payment: {
        cash: review.calculation.payableMmk.numerator,
        mmqr: "0",
        bank: "0",
        provider: null,
        electronicVerified: false,
        payoutCompleted: true,
      },
    });
  }
  function counts() {
    return [
      "buyback_records",
      "buyback_payments",
      "buyback_holding",
      "buyback_audit",
      "buyback_resolutions",
    ].map((t) => f.db.get("SELECT count(*) n FROM " + t)!.n);
  }
  it("prepares without financial effects, commits once and authenticates historical recovery", async () => {
    const c = command(),
      p = await store.prepare(c, fixtureOwner);
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect((await store.recover(p.id, fixtureOwner)).status).toBe("prepared");
    const r = await store.commit(p.id, true, fixtureOwner);
    expect(r.reference).toBe("BUY-000001");
    expect(r.prepared.command.review.calculation.payableMmk.numerator).toBe(
      "640000",
    );
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    expect(
      f.db.get("SELECT next_counter FROM jewelry_sale_sequence")!.next_counter,
    ).toBe("1");
    expect(f.db.get("SELECT count(*) n FROM inventory_items")!.n).toBe(0n);
    expect(await store.commit(p.id, true, fixtureOwner)).toEqual(r);
    expect((await store.recover(p.id, fixtureOwner)).status).toBe("committed");
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    await expect(
      store.commit(p.id, true, "synthetic-wrong-passphrase"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
  });
  it("preserves existing rates and original readings across normal close/reopen", async () => {
    const c = command();
    await store.prepare(c, fixtureOwner);
    const r = await store.commit(c.retryId, true, fixtureOwner);
    const rates = f.rates.read();
    f.db.close();
    const db = new SqliteConnection(path.join(dir, "rates-v1.sqlite")),
      clock = f.clock,
      newRates = new GoldRateStore(db, clock, APP_MIGRATIONS),
      sales = new JewelrySaleStore(
        db,
        newRates.owner,
        newRates,
        protection,
        true,
      ),
      reopened = new CustomerBuybackStore(
        db,
        newRates.owner,
        newRates,
        sales,
        protection,
        true,
      );
    try {
      expect(newRates.read().rates.map((x) => x.current)).toEqual(
        rates.rates.map((x) => x.current),
      );
      expect(await reopened.detail(r.id, fixtureOwner)).toEqual(r);
      expect(reopened.verifyRecovery().nextCounter).toBe("2");
      expect((await reopened.recover(c.retryId, fixtureOwner)).status).toBe(
        "committed",
      );
    } finally {
      db.close();
    }
    f.db = new SqliteConnection(path.join(dir, "rates-v1.sqlite"));
  });
  it("rejects changed payloads under a retained retry identity and another unresolved request", async () => {
    const c = command();
    await store.prepare(c, fixtureOwner);
    const workspaceWithStalePointer = await store.read(
      { search: "", after: null, pendingId: randomUUID() },
      fixtureOwner,
    );
    expect(workspaceWithStalePointer.pending).toMatchObject({
      status: "prepared",
      prepared: { id: c.retryId },
      available: true,
    });
    await expect(
      store.prepare(
        { ...c, customer: { ...c.customer, name: "another TEST seller" } },
        fixtureOwner,
      ),
    ).rejects.toThrow("buyback_conflict");
    await expect(
      store.prepare({ ...c, retryId: randomUUID() }, fixtureOwner),
    ).rejects.toThrow("buyback_conflict");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("rejects stale current rate without rebasing; cancellation and lost-response recovery write no purchase", async () => {
    const c = command();
    await store.prepare(c, fixtureOwner);
    const old = f.rates
      .read()
      .rates.find(
        (r) => r.purpose === "SHOP_BUY" && r.purityGradeId === "15-pae",
      )!;
    await f.rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_BUY",
        amountText: "7600000",
        confirm: true,
        confirmDate: f.rates.read().rateDate,
        expectedCurrent: old.current,
      },
      fixtureOwner,
    );
    const recovered = await store.recover(c.retryId, fixtureOwner);
    expect(recovered.status === "prepared" && recovered.available).toBe(false);
    await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "buyback_rate_changed",
    );
    await store.abandon(c.retryId, fixtureOwner);
    expect((await store.recover(c.retryId, fixtureOwner)).status).toBe(
      "abandoned",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 1n]);
  });
  it.each([
    "buyback_records",
    "buyback_payments",
    "buyback_holding",
    "buyback_audit",
    "buyback_resolutions",
  ])("rolls back every group and number if %s fails", async (table) => {
    const c = command();
    await store.prepare(c, fixtureOwner);
    f.db.transaction((tx) =>
      tx.executeScript(
        "CREATE TRIGGER synthetic_failure BEFORE INSERT ON " +
          table +
          " BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END;",
      ),
    );
    await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "buyback_storage_unavailable",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(
      f.db.get("SELECT next_counter FROM buyback_sequence")!.next_counter,
    ).toBe("1");
    f.db.transaction((tx) =>
      tx.executeScript("DROP TRIGGER synthetic_failure"),
    );
    expect((await store.commit(c.retryId, true, fixtureOwner)).reference).toBe(
      "BUY-000001",
    );
  });
  it("revalidates owner activity at the final commit boundary", async () => {
    const c = command();
    await store.prepare(c, fixtureOwner);
    f.db.transaction((tx) =>
      tx.executeScript(
        "CREATE TRIGGER synthetic_revoke AFTER INSERT ON buyback_records BEGIN UPDATE rate_identity SET owner_active=0 WHERE singleton=1; END;",
      ),
    );
    await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "authorization_denied",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(
      f.db.get("SELECT owner_active FROM rate_identity")!.owner_active,
    ).toBe(1n);
  });
  it("captures input before asynchronous authorization and denies malformed fractional payments before writes", async () => {
    const c = structuredClone(command());
    const pending = store.prepare(c, fixtureOwner);
    Object.assign(c.customer, { name: "mutated TEST seller" });
    const p = await pending;
    expect(p.command.customer.name).toBe("TEST မြန်မာ seller");
    await store.abandon(p.id, fixtureOwner);
    const invalid = command();
    await expect(
      store.prepare(
        {
          ...invalid,
          payment: {
            ...invalid.payment,
            cash: "639999.5",
            mmqr: "0.5",
            electronicVerified: true,
          },
        },
        fixtureOwner,
      ),
    ).rejects.toThrow("invalid_buyback");
    expect(f.db.get("SELECT count(*) n FROM buyback_pending")!.n).toBe(1n);
  });
  it("denies ordinary profiles and preserves credentials and prior data", async () => {
    const ordinary = new CustomerBuybackStore(
      f.db,
      f.rates.owner,
      f.rates,
      f.sales,
      protection,
      false,
    );
    const before = f.db.get("SELECT verifier FROM rate_identity")!.verifier;
    expect(() => ordinary.review(fixtureBuybackEntry())).toThrow(
      "buyback_disabled",
    );
    await expect(ordinary.prepare(command(), fixtureOwner)).rejects.toThrow(
      "buyback_disabled",
    );
    expect(f.db.get("SELECT verifier FROM rate_identity")!.verifier).toBe(
      before,
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("adds buyback outflows to Daily Books without treating them as principal or income", async () => {
    const c = command();
    await store.prepare(c, fixtureOwner);
    await store.commit(c.retryId, true, fixtureOwner);
    const entries = store.bookTransactions(f.db),
      totals = totalBookTransactions(entries);
    expect(totals).toMatchObject({
      cashBuybackPayouts: "640000",
      buybackPayouts: "640000",
      loanPayouts: "0",
      principalRepaid: "0",
      interestReceived: "0",
    });
    expect(expectedBookCash("2000000", totals, "0", "0")).toBe("1360000");
    const pawns = new PawnStore(f.db, f.rates.owner, protection, true),
      books = new DailyBooksStore(
        f.db,
        f.rates.owner,
        f.sales,
        pawns,
        protection,
        true,
        false,
        store,
      ),
      w = await books.read(
        { date: null, search: "", pendingId: null },
        fixtureOwner,
      );
    expect(w.day.entries).toHaveLength(1);
    expect(w.day.entries[0]!.kind).toBe("buyback_out");
    expect(w.day.snapshot.expected).toBeNull();
    expect(w.day.snapshot.totals.cashBuybackPayouts).toBe("640000");
  });
  it("links an original software sale without changing it, and blocks later sale reversal", async () => {
    const saleCommand = await f.command(),
      sale = (
        await f.sales.finalize(f.sales.protect(saleCommand), fixtureOwner)
      ).sale;
    const original = f.db.get("SELECT evidence FROM jewelry_sales WHERE id=?", [
      sale.id,
    ])!.evidence;
    const review = store.review(
      fixtureBuybackEntry({
        source: "own_voucher",
        originalReference: sale.reference,
        voucherVerified: true,
      }),
    );
    const c = captureBuybackCommand({ ...command(), review });
    const p = await store.prepare(c, fixtureOwner);
    expect(p.linkedSale?.id).toBe(sale.id);
    await store.commit(p.id, true, fixtureOwner);
    expect(
      f.db.get("SELECT evidence FROM jewelry_sales WHERE id=?", [sale.id])!
        .evidence,
    ).toEqual(original);
    expect(f.inventory.list({ search: "", after: null }).items).toHaveLength(0);
    const corrections = new OwnerCorrectionsStore(
        f.db,
        f.rates.owner,
        f.sales,
        new PawnStore(f.db, f.rates.owner, protection, true),
        protection,
        true,
      ),
      w = await corrections.read(
        { kind: "sale", reference: sale.reference, pendingId: null },
        fixtureOwner,
      );
    await expect(
      corrections.prepare(
        {
          retryId: randomUUID(),
          kind: "sale",
          targetId: sale.id,
          date: w.today,
          expectedBasis: w.basis,
          operation: "reverse",
          reason: "TEST dependent reversal",
          field: null,
          replacement: null,
          sameCustomer: false,
          cashHandedOver: true,
          originalItemReceived: true,
        },
        fixtureOwner,
      ),
    ).rejects.toThrow("correction_unavailable");
  });
});
