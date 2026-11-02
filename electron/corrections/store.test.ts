import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  recoveryFixture,
  independentTestProtection,
  fixtureOwner,
} from "../testing/recovery-fixtures";
import { OwnerCorrectionsStore } from "./store";
import { PawnStore } from "../pawn/store";
import { InventoryStore } from "../inventory/store";
import { DailyBooksStore } from "../books/store";
import { pawnFixtureCommand } from "../../src/core/pawn/desk.test-support";
import { captureSaleCommand } from "../../src/core/gold/jewelryCheckout";
import { salePricing } from "../../src/core/gold/jewelryCheckout.test-support";
import type {
  CorrectionCommand,
  CorrectionKind,
} from "../../src/core/operations/ownerCorrections";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "../recovery/service";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { JewelrySaleStore } from "../sales/store";
import { APP_MIGRATIONS } from "../appMigrations";
import { readFileSync, renameSync } from "node:fs";
describe("linked owner corrections", { timeout: 30000 }, () => {
  let dir: string,
    f: Awaited<ReturnType<typeof recoveryFixture>>,
    pawns: PawnStore,
    store: OwnerCorrectionsStore;
  const protection = independentTestProtection();
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-correction-test-"));
    f = await recoveryFixture(
      dir,
      protection,
      false,
      APP_MIGRATIONS,
      Date.parse("2026-01-01T08:00:00Z"),
    );
    pawns = new PawnStore(f.db, f.rates.owner, protection, true);
    store = new OwnerCorrectionsStore(
      f.db,
      f.rates.owner,
      f.sales,
      pawns,
      protection,
      true,
    );
  });
  afterEach(() => {
    f.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function sale() {
    const command = await f.command();
    return (await f.sales.finalize(f.sales.protect(command), fixtureOwner))
      .sale;
  }
  async function command(
    kind: CorrectionKind,
    id: string,
    operation: CorrectionCommand["operation"] = "reverse",
  ): Promise<CorrectionCommand> {
    const w = await store.read(
      { kind, reference: id, pendingId: null },
      fixtureOwner,
    );
    return {
      retryId: randomUUID(),
      kind,
      targetId: id,
      date: w.today,
      expectedBasis: w.basis!,
      operation,
      reason: "TEST correction",
      field: operation === "describe" ? "customer_name" : null,
      replacement: operation === "describe" ? "TEST corrected spelling" : null,
      sameCustomer: operation === "describe",
      cashHandedOver: operation === "reverse",
      originalItemReceived: operation === "reverse" && kind === "sale",
    };
  }
  const counts = () =>
    [
      "correction_records",
      "correction_audit",
      "correction_stock",
      "correction_resolutions",
    ].map((t) => f.db.get(`SELECT count(*) AS n FROM ${t}`)!.n);
  it("refunds applied cash only, preserves originals/numbers, restores original stock and permits a new sale", async () => {
    const original = await sale(),
      before = f.db.all("SELECT * FROM jewelry_sales"),
      c = await command("sale", original.id),
      p = await store.prepare(c, fixtureOwner);
    expect(p.plan.refund).toBe("937500");
    expect(
      p.context.kind === "sale" && p.context.sale.command.payment.tender,
    ).toBe("1000000");
    const saved = await store.commit(p.id, true, fixtureOwner);
    expect(saved.plan.stockRestored).toBe(true);
    expect(await store.commit(p.id, true, fixtureOwner)).toEqual(saved);
    const inventory = new InventoryStore(f.db, f.rates.owner, (tx, id) =>
      f.sales.currentItemSale(tx, id),
    );
    expect(inventory.detail(original.command.review.item.id).sale).toBeNull();
    expect(
      inventory.list({ search: "", after: null }).items.map((x) => x.id),
    ).toContain(original.command.review.item.id);
    const next = captureSaleCommand({
      ...original.command,
      retryId: randomUUID(),
      review: f.sales.review({
        itemId: original.command.review.item.id,
        pricing: salePricing,
      }),
    });
    const second = await f.sales.finalize(f.sales.protect(next), fixtureOwner);
    expect(second.sale.reference).toBe("SALE-000002");
    expect(
      f.db.all("SELECT * FROM jewelry_sales WHERE id=?", [original.id]),
    ).toEqual(before);
    expect(counts()).toEqual([1n, 1n, 1n, 1n]);
    expect(f.sales.verifyRecovery().nextCounter).toBe("3");
    expect(store.verifyRecovery().events).toBe(1);
  });
  it("restores exact pawn pre-payment balances/brackets without returning collateral or reissuing a number", async () => {
    const c = {
      ...pawnFixtureCommand(),
      date: f.rates.read().rateDate,
      retryId: randomUUID(),
      contractId: randomUUID(),
    };
    await pawns.prepare(c, fixtureOwner);
    const creation = await pawns.commit(c.retryId, true, fixtureOwner);
    const payment = {
      ...pawnFixtureCommand("payment", 0, "1", "220000"),
      date: c.date,
      retryId: randomUUID(),
      contractId: c.contractId,
      principalIntent: "200000",
    };
    await pawns.prepare(payment, fixtureOwner);
    await pawns.commit(payment.retryId, true, fixtureOwner);
    const raw = f.db.all("SELECT * FROM pawn_events ORDER BY revision"),
      reverse = await command("pawn", c.contractId),
      prepared = await store.prepare(reverse, fixtureOwner);
    expect(prepared.plan).toMatchObject({
      refund: "220000",
      principal: "200000",
      interest: "20000",
      stockRestored: false,
      debtAfter: { principal: "1000000", interest: "20000" },
    });
    const reversal = await store.commit(reverse.retryId, true, fixtureOwner);
    const restored = await pawns.detail(c.contractId, fixtureOwner);
    expect(restored).toMatchObject({
      paymentReversals: [
        {
          id: reversal.id,
          paymentEventId:
            reversal.context.kind === "pawn"
              ? reversal.context.lastEvent.id
              : "",
          revision: reversal.plan.revision,
          atUtc: reversal.atUtc,
          reason: reverse.reason,
          refund: "220000",
          principalRefunded: "200000",
          interestRefunded: "20000",
          principalAfter: "1000000",
          dueDateAfter: creation.detail.state.dueDate,
        },
      ],
    });
    expect({ ...restored.state, revision: "1" }).toEqual(creation.detail.state);
    expect(restored.assessment.status).toBe("active");
    expect(f.db.all("SELECT * FROM pawn_events ORDER BY revision")).toEqual(
      raw,
    );
    expect(
      (await pawns.list("PAWN-000001", fixtureOwner)).items[0]
        ?.paymentReversals,
    ).toEqual(restored.paymentReversals);
    expect(
      (await pawns.detail(c.contractId, fixtureOwner, true)).paymentReversals,
    ).toEqual(restored.paymentReversals);
    const historical = await pawns.commit(payment.retryId, true, fixtureOwner);
    expect(historical.replayed).toBe(true);
    expect(historical.detail.state.principal).toBe("800000");
    expect(historical.detail.paymentReversals).toBeUndefined();
    expect(Object.isFrozen(restored.paymentReversals)).toBe(true);
    const again = await command("pawn", c.contractId);
    await expect(store.prepare(again, fixtureOwner)).rejects.toThrow(
      "correction_unavailable",
    );
    const repay = {
      ...payment,
      retryId: randomUUID(),
      expectedRevision: restored.state.revision,
    };
    await pawns.prepare(repay, fixtureOwner);
    await pawns.commit(repay.retryId, true, fixtureOwner);
    expect(
      (await pawns.detail(c.contractId, fixtureOwner)).state.principal,
    ).toBe("800000");
    expect(pawns.verifyRecovery().nextCounter).toBe("2");
  });
  it("retains original descriptive text, binds complete retries and denies changed payloads and fresh-owner failures", async () => {
    const s = await sale(),
      c = await command("sale", s.id, "describe"),
      before = f.db.all("SELECT * FROM jewelry_sales"),
      p = await store.prepare(c, fixtureOwner);
    expect(p.plan.previousText).toBe(s.command.customer.name);
    await expect(
      store.prepare({ ...c, replacement: "different" }, fixtureOwner),
    ).rejects.toThrow("correction_stale");
    await expect(
      store.commit(p.id, true, "incorrect-synthetic-password"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n]);
    await store.commit(p.id, true, fixtureOwner);
    expect(f.db.all("SELECT * FROM jewelry_sales")).toEqual(before);
    const w = await store.read(
      { kind: "sale", reference: s.reference, pendingId: null },
      fixtureOwner,
    );
    expect(w.history[0]!.command.replacement).toBe(c.replacement);
    expect(
      w.context?.kind === "sale" && w.context.sale.command.customer.name,
    ).toBe(s.command.customer.name);
  });
  it("rolls back record/audit/resolution/stock as one unit; lost responses recover once and cancelled outcomes remain recoverable", async () => {
    const s = await sale(),
      c = await command("sale", s.id);
    await store.prepare(c, fixtureOwner);
    for (const table of [
      "correction_records",
      "correction_audit",
      "correction_resolutions",
      "correction_stock",
    ]) {
      f.db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER test_fail BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END;`,
        ),
      );
      await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
        "correction_storage_unavailable",
      );
      expect(counts()).toEqual([0n, 0n, 0n, 0n]);
      f.db.transaction((tx) => tx.executeScript("DROP TRIGGER test_fail"));
    }
    await store.commit(c.retryId, true, fixtureOwner);
    expect((await store.recover(c.retryId, fixtureOwner)).status).toBe(
      "committed",
    );
    expect(counts()).toEqual([1n, 1n, 1n, 1n]);
    const other = await command("sale", s.id, "describe");
    await store.prepare(other, fixtureOwner);
    await store.abandon(other.retryId, fixtureOwner);
    expect(await store.recover(other.retryId, fixtureOwner)).toEqual({
      status: "abandoned",
    });
  });
  it("adds today's refund flows without changing a saved close/source snapshot", async () => {
    const s = await sale(),
      books = new DailyBooksStore(
        f.db,
        f.rates.owner,
        f.sales,
        pawns,
        protection,
        true,
      );
    async function save(operation: "open" | "close", amount: string) {
      const w = await books.read(
          { date: null, search: "", pendingId: null },
          fixtureOwner,
        ),
        c = {
          retryId: randomUUID(),
          date: w.today,
          operation,
          amount,
          reason: "",
          expectedBasis: w.day.snapshot.basis,
          expectedRevision: w.day.snapshot.revision,
        };
      await books.prepare(c, fixtureOwner);
      return books.commit(c.retryId, true, fixtureOwner);
    }
    await save("open", "2000000");
    const closed = await save("close", "2937500");
    const c = await command("sale", s.id);
    await store.prepare(c, fixtureOwner);
    await store.commit(c.retryId, true, fixtureOwner);
    const w = await books.read(
      { date: null, search: "", pendingId: null },
      fixtureOwner,
    );
    expect(w.day.snapshot.expected).toBe("2000000");
    expect(w.day.snapshot.totals.cashSaleRefunds).toBe("937500");
    expect(w.day.lastClose).toEqual(closed.event);
    expect(w.day.closeStale).toBe(true);
    expect(books.verifyRecovery().events).toBe(2);
  });
  it("captures before credential work, rejects final owner changes and retains pending evidence", async () => {
    const s = await sale(),
      c = await command("sale", s.id),
      original = { ...c };
    const attempt = store.prepare(c, fixtureOwner);
    Object.assign(c, { reason: "mutated later" });
    expect((await attempt).command).toEqual(original);
    const committing = store.commit(original.retryId, true, fixtureOwner);
    f.db.run("UPDATE rate_identity SET owner_active=0 WHERE singleton=1");
    await expect(committing).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n]);
    f.db.run("UPDATE rate_identity SET owner_active=1 WHERE singleton=1");
    expect((await store.recover(original.retryId, fixtureOwner)).status).toBe(
      "prepared",
    );
  });
  it("rejects mixed originals and unverified physical actions before creating a request", async () => {
    const c = await f.command(),
      mixed = captureSaleCommand({
        ...c,
        payment: {
          ...c.payment,
          cash: "937499",
          mmqr: "1",
          provider: "TEST",
          electronicReceived: true,
        },
      });
    const s = (await f.sales.finalize(f.sales.protect(mixed), fixtureOwner))
        .sale,
      reverse = await command("sale", s.id);
    await expect(store.prepare(reverse, fixtureOwner)).rejects.toThrow(
      "correction_unavailable",
    );
    await expect(
      store.prepare({ ...reverse, cashHandedOver: false }, fixtureOwner),
    ).rejects.toThrow("invalid_correction");
    expect(f.db.get("SELECT count(*) AS n FROM correction_pending")?.n).toBe(
      0n,
    );
  });
  it("rejects stale correction bases and blocks later financial actions while a correction is unresolved", async () => {
    const s = await sale(),
      stale = await command("sale", s.id),
      descriptive = await command("sale", s.id, "describe");
    await store.prepare(descriptive, fixtureOwner);
    const pawn = {
      ...pawnFixtureCommand(),
      date: descriptive.date,
      retryId: randomUUID(),
      contractId: randomUUID(),
    };
    await expect(pawns.prepare(pawn, fixtureOwner)).rejects.toThrow(
      "authorization_denied",
    );
    await store.commit(descriptive.retryId, true, fixtureOwner);
    await expect(store.prepare(stale, fixtureOwner)).rejects.toThrow(
      "correction_stale",
    );
    await pawns.prepare(pawn, fixtureOwner);
    await pawns.commit(pawn.retryId, true, fixtureOwner);
    expect(pawns.verifyRecovery().contracts).toBe(1);
    expect(counts()).toEqual([1n, 1n, 0n, 1n]);
  });
  it("keeps missing audit evidence unavailable without creating a second refund or stock effect", async () => {
    const s = await sale(),
      c = await command("sale", s.id);
    await store.prepare(c, fixtureOwner);
    await store.commit(c.retryId, true, fixtureOwner);
    // Simulate externally damaged history, not an application correction API.
    f.db.transaction((tx) => {
      tx.executeScript("DROP TRIGGER correction_audit_no_delete");
      tx.run("DELETE FROM correction_audit");
    });
    await expect(store.recover(c.retryId, fixtureOwner)).rejects.toThrow(
      "correction_storage_unavailable",
    );
    await expect(store.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "correction_storage_unavailable",
    );
    expect(counts()).toEqual([1n, 0n, 1n, 1n]);
  });
  it("retains historical replay after replacement/midnight and never restarts a returned pawn's interest clock", async () => {
    const s = await sale(),
      c = await command("sale", s.id);
    await store.prepare(c, fixtureOwner);
    const saved = await store.commit(c.retryId, true, fixtureOwner);
    let millis = Date.parse(f.clock()) + 86400000;
    const clock = () => new Date((millis += 2000)).toISOString(),
      r = new GoldRateStore(f.db, clock, APP_MIGRATIONS),
      sales = new JewelrySaleStore(f.db, r.owner, r, protection, true),
      p = new PawnStore(f.db, r.owner, protection, true),
      other = new OwnerCorrectionsStore(
        f.db,
        r.owner,
        sales,
        p,
        protection,
        true,
      );
    expect(await other.commit(c.retryId, true, fixtureOwner)).toEqual(saved);
    expect(counts()).toEqual([1n, 1n, 1n, 1n]);
  });
  it("keeps next-day prepared requests locked until authenticated abandonment without new effects", async () => {
    const s = await sale(),
      c = await command("sale", s.id);
    await store.prepare(c, fixtureOwner);
    let millis = Date.parse(f.clock()) + 86400000;
    const clock = () => new Date((millis += 2000)).toISOString(),
      rates = new GoldRateStore(f.db, clock, APP_MIGRATIONS),
      sales = new JewelrySaleStore(f.db, rates.owner, rates, protection, true),
      pawns = new PawnStore(f.db, rates.owner, protection, true),
      next = new OwnerCorrectionsStore(
        f.db,
        rates.owner,
        sales,
        pawns,
        protection,
        true,
      );
    expect(await next.recover(c.retryId, fixtureOwner)).toMatchObject({
      status: "prepared",
      available: false,
    });
    await expect(next.commit(c.retryId, true, fixtureOwner)).rejects.toThrow(
      "correction_stale",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n]);
    await next.abandon(c.retryId, fixtureOwner);
    expect(await next.recover(c.retryId, fixtureOwner)).toEqual({
      status: "abandoned",
    });
  });
  it("backs up corrections and pending requests, restores locked with independent protection, and resumes once", async () => {
    const s = await sale(),
      c = await command("sale", s.id);
    await store.prepare(c, fixtureOwner);
    await store.commit(c.retryId, true, fixtureOwner);
    const pending = await command("sale", s.id, "describe");
    await store.prepare(pending, fixtureOwner);
    const service = new ProtectedRecoveryService(
        f.db,
        f.rates,
        protection,
        dir,
      ),
      archive = path.join(dir, "test.posbackup"),
      target = path.join(dir, "target"),
      key = "synthetic-correction-backup-key";
    await service.backup(archive, fixtureOwner, key, {
      sale: null,
      inventory: null,
    });
    const original = readFileSync(archive),
      otherProtection = independentTestProtection(),
      summary = await restoreProtectedArchive(
        archive,
        target,
        key,
        fixtureOwner,
        otherProtection,
        service.status().ownerFingerprint,
      );
    expect(summary.corrections).toMatchObject({ events: 1, pendingCount: 1 });
    expect(readFileSync(archive)).toEqual(original);
    const db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
    try {
      let millis = Date.parse(
        String(
          db.get("SELECT clock_highwater FROM rate_identity")?.clock_highwater,
        ),
      );
      const clock = () => new Date((millis += 2000)).toISOString(),
        r = new GoldRateStore(db, clock, APP_MIGRATIONS),
        sales = new JewelrySaleStore(db, r.owner, r, otherProtection, true),
        p = new PawnStore(db, r.owner, otherProtection, true),
        cs = new OwnerCorrectionsStore(
          db,
          r.owner,
          sales,
          p,
          otherProtection,
          true,
        );
      expect(verifyRecoveryDatabase(db, otherProtection).corrections).toEqual(
        summary.corrections,
      );
      await expect(
        cs.commit(pending.retryId, true, fixtureOwner),
      ).rejects.toThrow("authorization_denied");
      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      const recovery = new ProtectedRecoveryService(
          db,
          r,
          otherProtection,
          target,
        ),
        known = {
          lastReference: summary.lastReference,
          lastAtUtc: summary.lastAtUtc,
          nextCounter: summary.nextCounter,
          complete: true,
          pendingReviewed: true,
          correctionEvents: "1",
          correctionLastAtUtc: summary.corrections!.lastAtUtc,
        };
      await expect(
        recovery.confirm({ ...known, correctionEvents: "0" }, fixtureOwner, {
          sale: null,
          inventory: null,
        }),
      ).rejects.toThrow("recovery_continuity_required");
      await recovery.confirm(known, fixtureOwner, {
        sale: null,
        inventory: null,
      });
      expect((await cs.recover(pending.retryId, fixtureOwner)).status).toBe(
        "prepared",
      );
      await cs.commit(pending.retryId, true, fixtureOwner);
      await cs.commit(pending.retryId, true, fixtureOwner);
      expect(cs.verifyRecovery()).toMatchObject({ events: 2, pendingCount: 0 });
      expect(sales.verifyRecovery().nextCounter).toBe("2");
    } finally {
      db.close();
    }
  });
});

it("upgrades actual head-6 records without modifying earlier migrations, credentials, saved rates or financial blobs", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pos-correction-upgrade-")),
    protection = independentTestProtection();
  let db: SqliteConnection | undefined;
  try {
    const f = await recoveryFixture(
      dir,
      protection,
      false,
      APP_MIGRATIONS.slice(0, 6),
    );
    db = f.db;
    const c = await f.command();
    await f.sales.finalize(f.sales.protect(c), fixtureOwner);
    const tables = [
        "_pos_migrations",
        "rate_identity",
        "rate_publications",
        "rate_confirmations",
        "rate_retries",
        "inventory_items",
        "jewelry_sales",
        "jewelry_sale_payments",
        "jewelry_sale_movements",
        "jewelry_sale_retries",
        "jewelry_sale_audit",
      ],
      before = tables.map((t) => db!.all(`SELECT * FROM ${t}`));
    db.close();
    db = new SqliteConnection(path.join(dir, "rates-v1.sqlite"));
    new GoldRateStore(db, f.clock, APP_MIGRATIONS);
    tables.forEach((t, i) =>
      expect(
        db!
          .all(`SELECT * FROM ${t}`)
          .slice(0, t === "_pos_migrations" ? 6 : undefined),
      ).toEqual(before[i]),
    );
    expect(db.get("PRAGMA user_version")?.user_version).toBe(
      BigInt(APP_MIGRATIONS.length),
    );
    expect(db.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
