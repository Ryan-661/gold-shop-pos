import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  recoveryFixture,
  fixtureOwner,
  independentTestProtection,
} from "../testing/recovery-fixtures";
import { CustomerBuybackStore } from "../buyback/store";
import { GoldExchangeStore } from "./store";
import { OwnerCorrectionsStore } from "../corrections/store";
import { PawnStore } from "../pawn/store";
import { fixtureBuybackEntry } from "../../src/core/gold/customerBuyback.test-support";
import { salePricing } from "../../src/core/gold/jewelryCheckout.test-support";
import {
  totalBookTransactions,
  expectedBookCash,
} from "../../src/core/operations/dailyBooks";
import { captureExchangeCommand } from "../../src/core/gold/goldExchange";
describe("atomic Gold Exchange", { timeout: 30000 }, () => {
  let dir: string,
    f: Awaited<ReturnType<typeof recoveryFixture>>,
    store: GoldExchangeStore,
    buybacks: CustomerBuybackStore;
  const protection = independentTestProtection();
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-exchange-test-"));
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
    buybacks = new CustomerBuybackStore(
      f.db,
      f.rates.owner,
      f.rates,
      f.sales,
      protection,
      true,
    );
    store = new GoldExchangeStore(
      f.db,
      f.rates.owner,
      f.sales,
      buybacks,
      protection,
      true,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    f.db.close();
    if (
      path.dirname(dir) !== tmpdir() ||
      !path.basename(dir).startsWith("pos-exchange-test-")
    )
      throw Error("unsafe_cleanup");
    rmSync(dir, { recursive: true, force: true });
  });
  async function command(negotiated: string | null = null) {
    const original = await f.command();
    const review = store.review({
      itemId: original.review.item.id,
      pricing: { ...salePricing, negotiated },
      entry: fixtureBuybackEntry(),
    });
    const due = (
      BigInt(review.amounts.customerPays) + BigInt(review.amounts.shopPays)
    ).toString();
    return captureExchangeCommand({
      retryId: randomUUID(),
      review,
      customer: { name: "TEST မြန်မာ", address: "TEST village", phone: null },
      sellerEntitled: true,
      newItemVerified: true,
      payment: {
        cash: due,
        tender: due,
        mmqr: "0",
        bank: "0",
        provider: null,
        electronicVerified: false,
        completed: due !== "0",
      },
    });
  }
  it.each([
    [null, "297500", "customer_pays"],
    ["640000", "0", "no_payment"],
    ["600000", "40000", "shop_pays"],
  ] as const)(
    "commits both references and real settlement %s",
    async (amount, due, direction) => {
      const c = await command(amount);
      expect(c.review.amounts.direction).toBe(direction);
      expect(
        (
          BigInt(c.review.amounts.customerPays) +
          BigInt(c.review.amounts.shopPays)
        ).toString(),
      ).toBe(due);
      await store.prepare(c, fixtureOwner);
      expect(f.db.get("SELECT count(*) n FROM jewelry_sales")?.n).toBe(0n);
      const r = await store.commit(c.retryId, true, fixtureOwner);
      expect([r.saleReference, r.buybackReference]).toEqual([
        "SALE-000001",
        "BUY-000001",
      ]);
      expect(await store.commit(c.retryId, true, fixtureOwner)).toEqual(r);
      expect(
        (await store.read({ search: "", after: null }, fixtureOwner)).records,
      ).toEqual([r]);
      expect(
        (await f.sales.detail(r.saleId, fixtureOwner)).command.exchange?.offset,
      ).toBe(c.review.amounts.offset);
      expect(
        (await buybacks.detail(r.buybackId, fixtureOwner)).prepared.command
          .exchange?.offset,
      ).toBe(c.review.amounts.offset);
      const totals = totalBookTransactions([
        ...f.sales.bookTransactions(f.db),
        ...buybacks.bookTransactions(f.db),
      ]);
      expect(totals.sales).toBe(c.review.amounts.sale);
      expect(totals.buybackPurchases).toBe("640000");
      expect(totals.exchangeOffset).toBe(c.review.amounts.offset);
      expect(totals.cashSales).toBe(c.review.amounts.customerPays);
      expect(totals.cashBuybackPayouts).toBe(c.review.amounts.shopPays);
      expect(expectedBookCash("2000000", totals, "0", "0")).toBe(
        (
          2000000n +
          BigInt(c.review.amounts.customerPays) -
          BigInt(c.review.amounts.shopPays)
        ).toString(),
      );
      expect(() =>
        totalBookTransactions(f.sales.bookTransactions(f.db)),
      ).toThrow("book_storage_unavailable");
      expect(f.sales.verifyRecovery().sales).toBe(1);
      expect(store.verifyRecovery().count).toBe(1);
      expect(
        f.db.get("SELECT next_counter FROM jewelry_sale_sequence")
          ?.next_counter,
      ).toBe("2");
      expect(
        f.db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
      ).toBe("2");
    },
  );
  it.each([
    "jewelry_sales",
    "jewelry_sale_retries",
    "jewelry_sale_movements",
    "jewelry_sale_payments",
    "jewelry_sale_audit",
    "buyback_pending",
    "buyback_records",
    "buyback_payments",
    "buyback_holding",
    "buyback_audit",
    "buyback_resolutions",
    "exchange_records",
    "exchange_audit",
    "exchange_resolutions",
  ])(
    "rolls back every leg, custody, number and outcome if %s fails",
    async (table) => {
      const c = await command();
      await store.prepare(c, fixtureOwner);
      f.db.run(
        `CREATE TRIGGER exchange_fail BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_failure');END`,
      );
      await expect(
        store.commit(c.retryId, true, fixtureOwner),
      ).rejects.toThrow();
      for (const t of [
        "jewelry_sales",
        "jewelry_sale_retries",
        "jewelry_sale_movements",
        "jewelry_sale_payments",
        "jewelry_sale_audit",
        "buyback_pending",
        "buyback_records",
        "buyback_payments",
        "buyback_holding",
        "buyback_audit",
        "buyback_resolutions",
        "exchange_records",
        "exchange_audit",
        "exchange_resolutions",
      ])
        expect(f.db.get(`SELECT count(*) n FROM ${t}`)?.n).toBe(0n);
      expect(
        f.db.get("SELECT next_counter FROM jewelry_sale_sequence")
          ?.next_counter,
      ).toBe("1");
      expect(
        f.db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
      ).toBe("1");
      expect((await store.recover(c.retryId, fixtureOwner)).status).toBe(
        "prepared",
      );
    },
  );
  it("rejects altered retries and owner denial without losing the original", async () => {
    const c = await command();
    await expect(
      store.prepare(c, "wrong-synthetic-credential"),
    ).rejects.toThrow("authorization_denied");
    await store.prepare(c, fixtureOwner);
    await expect(
      store.prepare(
        { ...c, customer: { ...c.customer, name: "OTHER" } },
        fixtureOwner,
      ),
    ).rejects.toThrow("exchange_conflict");
    expect(await store.recover(c.retryId, fixtureOwner)).toMatchObject({
      status: "prepared",
      prepared: { command: c },
    });
  });
  it("rejects fractional tender/allocations before writing any journal", async () => {
    const c = await command();
    await expect(
      store.prepare(
        {
          ...c,
          payment: {
            ...c.payment,
            cash: "297499.5",
            mmqr: "0.5",
            electronicVerified: true,
          },
        },
        fixtureOwner,
      ),
    ).rejects.toThrow("invalid_exchange");
    expect(f.db.get("SELECT count(*) n FROM exchange_pending")?.n).toBe(0n);
  });
  it("uses an independent old-gold grade/rate", async () => {
    await f.rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "16-pae",
        purpose: "SHOP_BUY",
        amountText: "8000000",
        confirm: true,
        confirmDate: f.rates.read().rateDate,
        expectedCurrent: null,
      },
      fixtureOwner,
    );
    const c = await command(),
      review = store.review({
        itemId: c.review.sale.item.id,
        pricing: salePricing,
        entry: fixtureBuybackEntry({ purityId: "16-pae" }),
      }),
      next = captureExchangeCommand({
        ...c,
        review,
        payment: { ...c.payment, cash: "254500", tender: "254500" },
      });
    expect(review.amounts.buyback).toBe("683000");
    await store.prepare(next, fixtureOwner);
    const r = await store.commit(next.retryId, true, fixtureOwner);
    expect(r.prepared.command.review.sale.item.purity!.id).toBe("15-pae");
    expect(r.prepared.command.review.buyback.entry.purityId).toBe("16-pae");
  });
  it("rejects changed rates and preserves the original uncommitted payload", async () => {
    const c = await command();
    await store.prepare(c, fixtureOwner);
    await f.rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_BUY",
        amountText: "7600000",
        confirm: true,
        confirmDate: f.rates.read().rateDate,
        expectedCurrent: f.rates
          .read()
          .rates.find(
            (e) => e.purityGradeId === "15-pae" && e.purpose === "SHOP_BUY",
          )!.current,
      },
      fixtureOwner,
    );
    expect(await store.recover(c.retryId, fixtureOwner)).toMatchObject({
      status: "prepared",
      available: false,
      prepared: { command: c },
    });
    await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "exchange_stale",
    );
    expect(f.db.get("SELECT count(*) n FROM exchange_records")?.n).toBe(0n);
  });
  it("rejects an item sold after review without preparing another operation", async () => {
    const c = await command();
    await f.sales.finalize(
      f.sales.protect({
        operation: "finalize_jewelry_sale",
        retryId: randomUUID(),
        review: c.review.sale,
        customer: c.customer,
        payment: {
          cash: "937500",
          tender: "1000000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicReceived: false,
        },
      }),
      fixtureOwner,
    );
    await expect(store.prepare(c, fixtureOwner)).rejects.toThrow(
      "exchange_stale",
    );
    expect(f.db.get("SELECT count(*) n FROM exchange_pending")?.n).toBe(0n);
    expect(f.db.get("SELECT count(*) n FROM buyback_records")?.n).toBe(0n);
    expect(f.db.get("SELECT count(*) n FROM jewelry_sales")?.n).toBe(1n);
    expect(
      f.db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
    ).toBe("1");
  });
  it("does not link a supposed prior voucher to the new exchange sale", async () => {
    const c = await command(),
      review = store.review({
        itemId: c.review.sale.item.id,
        pricing: salePricing,
        entry: fixtureBuybackEntry({
          source: "own_voucher",
          originalReference: "SALE-000001",
          voucherVerified: true,
        }),
      }),
      next = captureExchangeCommand({ ...c, review });
    await store.prepare(next, fixtureOwner);
    await expect(
      store.commit(next.retryId, true, fixtureOwner),
    ).rejects.toThrow();
    expect(f.db.get("SELECT count(*) n FROM jewelry_sales")?.n).toBe(0n);
    expect(f.db.get("SELECT count(*) n FROM buyback_records")?.n).toBe(0n);
  });
  it("blocks independent reversal of the exchange sale without refund or stock effects", async () => {
    const c = await command();
    await store.prepare(c, fixtureOwner);
    const saved = await store.commit(c.retryId, true, fixtureOwner);
    const corrections = new OwnerCorrectionsStore(
      f.db,
      f.rates.owner,
      f.sales,
      new PawnStore(f.db, f.rates.owner, protection, true),
      protection,
      true,
    );
    const w = await corrections.read(
      { kind: "sale", reference: saved.saleReference, pendingId: null },
      fixtureOwner,
    );
    const before = f.db.all("SELECT * FROM jewelry_sale_sequence");
    await expect(
      corrections.prepare(
        {
          retryId: randomUUID(),
          kind: "sale",
          targetId: saved.saleId,
          date: w.today,
          expectedBasis: w.basis,
          operation: "reverse",
          reason: "TEST blocked exchange reversal",
          field: null,
          replacement: null,
          sameCustomer: false,
          cashHandedOver: true,
          originalItemReceived: true,
        },
        fixtureOwner,
      ),
    ).rejects.toThrow("correction_unavailable");
    expect(f.db.get("SELECT count(*) n FROM correction_records")?.n).toBe(0n);
    expect(f.db.get("SELECT count(*) n FROM correction_stock")?.n).toBe(0n);
    expect(f.db.all("SELECT * FROM jewelry_sale_sequence")).toEqual(before);
    expect(
      f.sales.currentItemSale(f.db, c.review.sale.item.id)?.reference,
    ).toBe(saved.saleReference);
  });
  it("expires at the exact Yangon day boundary and preserves historical retries", async () => {
    const c = await command();
    await store.prepare(c, fixtureOwner);
    const saved = await store.commit(c.retryId, true, fixtureOwner);
    const second = await command();
    await store.prepare(second, fixtureOwner);
    const rateDate = f.rates.read().rateDate;
    const tomorrow = new Date(
      Date.parse(rateDate + "T17:30:00Z"),
    ).toISOString();
    let tick = Date.parse(tomorrow) - 2000;
    vi.spyOn(f.rates.owner, "now").mockImplementation(() =>
      new Date((tick += 2000)).toISOString(),
    );
    expect(await store.recover(second.retryId, fixtureOwner)).toMatchObject({
      status: "prepared",
      available: false,
    });
    await expect(
      store.commit(second.retryId, true, fixtureOwner),
    ).rejects.toThrow("exchange_stale");
    expect(await store.commit(c.retryId, true, fixtureOwner)).toEqual(saved);
    expect(await store.prepare(c, fixtureOwner)).toMatchObject({ command: c });
    expect(f.db.get("SELECT count(*) n FROM exchange_records")?.n).toBe(1n);
  });
  it("rechecks the active owner before commit and retains the pending request on denial", async () => {
    const c = await command();
    await store.prepare(c, fixtureOwner);
    f.db.run("UPDATE rate_identity SET owner_active=0");
    await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "authorization_denied",
    );
    expect(f.db.get("SELECT count(*) n FROM exchange_pending")?.n).toBe(1n);
    expect(f.db.get("SELECT count(*) n FROM exchange_records")?.n).toBe(0n);
    expect(
      f.db.get("SELECT next_counter FROM jewelry_sale_sequence")?.next_counter,
    ).toBe("1");
    expect(
      f.db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
    ).toBe("1");
  });
});
