import { OperationalPostingStore } from "../posting/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  recoveryFixture,
  fixtureOwner,
  independentTestProtection,
} from "../testing/recovery-fixtures";
import { InventoryStore } from "../inventory/store";
import { StocktakingStore } from "./store";
import { countReport, type CountCommand } from "../../src/core/stocktaking";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import type { OwnerSessions } from "../ownerSession";
import { OwnerCorrectionsStore } from "../corrections/store";
import { PawnStore } from "../pawn/store";
import { pawnFixtureCommand } from "../../src/core/pawn/desk.test-support";
import { CustomerBuybackStore } from "../buyback/store";
import { fixtureBuybackEntry } from "../../src/core/gold/customerBuyback.test-support";
import { captureBuybackCommand } from "../../src/core/gold/customerBuyback";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "../recovery/service";
import { fixtureKey } from "../testing/recovery-fixtures";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { APP_MIGRATIONS } from "../appMigrations";
import { decryptArchive, encryptArchive } from "../recovery/archive";

describe("trusted stocktaking", { timeout: 30000 }, () => {
  let root: string,
    f: Awaited<ReturnType<typeof recoveryFixture>>,
    store: StocktakingStore,
    sessions: OwnerSessions;
  let command: Awaited<
      ReturnType<Awaited<ReturnType<typeof recoveryFixture>>["command"]>
    >,
    mono: number;
  const protection = independentTestProtection();
  const request = <T>(channel: string, work: () => T | Promise<T>) =>
    sessions.request(41, channel, undefined, work);
  const write = (c: CountCommand) =>
    request("pos-stocktaking:write", () => store.write(c));
  const detail = (id: string) =>
    request("pos-stocktaking:detail", () => store.detail(id));
  const start = () => write({ operation: "start", retryId: randomUUID() });
  const scan = (id: string, code: string) =>
    write({ operation: "scan", retryId: randomUUID(), countId: id, code });
  const finalize = (id: string) =>
    write({
      operation: "finalize",
      retryId: randomUUID(),
      countId: id,
      reviewed: true,
    });
  const effects = () =>
    [
      "jewelry_sales",
      "jewelry_sale_payments",
      "jewelry_sale_movements",
      "pawn_events",
      "pawn_payments",
      "pawn_custody",
      "buyback_records",
      "buyback_holding",
      "inventory_items",
    ].map((t) => f.db.get(`SELECT count(*) AS n FROM ${t}`)!.n);
  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), "pos-stocktaking-test-"));
    f = await recoveryFixture(
      root,
      protection,
      false,
      APP_MIGRATIONS,
      Date.parse("2026-01-01T08:00:00Z"),
    );
    command = await f.command();
    mono = 0;
    sessions = f.rates.owner.enableSessions(root, 41, () => mono);
    await sessions.signIn(fixtureOwner);
    store = new StocktakingStore(
      f.db,
      f.rates.owner,
      new InventoryStore(f.db, f.rates.owner, (tx, id) =>
        f.sales.currentItemSale(tx, id),
      ),
    );
  });
  afterEach(() => {
    f.db.close();
    if (
      path.dirname(root) !== tmpdir() ||
      !path.basename(root).startsWith("pos-stocktaking-test-")
    )
      throw Error("unsafe_test_root");
    rmSync(root, { recursive: true });
  });
  it("captures all 56 available pieces, exact known/unknown weights and immutable discrepant reports without inventory or financial effects", async () => {
    for (let i = 0; i < 55; i++)
      await request("pos-inventory:register", () =>
        f.inventory.register(
          {
            operation: "register_inventory",
            retryId: randomUUID(),
            draft: fixtureInventoryDraft({
              title: `TEST ${i}`,
              purityId: null,
              measurements: { gross: null, stone: null, netGold: null },
            }),
          },
          "",
        ),
      );
    expect(f.inventory.list({ search: "", after: null }).items).toHaveLength(
      50,
    );
    const before = effects(),
      out = await start(),
      c = await detail(out.countId);
    expect(c.expected).toHaveLength(56);
    expect(countReport(c).expectedTotals.unknown).toBe(55);
    await scan(c.id, c.expected[0]!.lookupCode);
    await scan(c.id, c.expected[0]!.lookupCode);
    await scan(c.id, "UNKNOWN Burmese မြန်မာ");
    await finalize(c.id);
    const saved = await detail(c.id),
      r = countReport(saved);
    expect(r.found).toHaveLength(1);
    expect(r.missing).toHaveLength(55);
    expect(saved.observations.map((o) => o.kind)).toEqual([
      "found",
      "duplicate",
      "unexpected",
    ]);
    expect(effects()).toEqual(before);
    expect(Object.isFrozen(saved.expected[0]!.measurements)).toBe(true);
    expect(() => f.db.run("DELETE FROM stocktaking_events")).toThrow(
      "stocktaking_immutable",
    );
    expect(() =>
      f.db.run("UPDATE stocktaking_expected SET evidence=evidence"),
    ).toThrow("stocktaking_immutable");
  });
  it("completes an exact count and recovers duplicate replies without another observation or report", async () => {
    const initial = { operation: "start", retryId: randomUUID() } as const,
      out = await write(initial);
    expect(await write(initial)).toMatchObject({
      countId: out.countId,
      replayed: true,
    });
    const c = await detail(out.countId),
      s = {
        operation: "scan",
        retryId: randomUUID(),
        countId: c.id,
        code: c.expected[0]!.lookupCode,
      } as const;
    await write(s);
    await write(s);
    expect((await detail(c.id)).observations).toHaveLength(1);
    await expect(write({ ...s, code: "changed" })).rejects.toThrow(
      "stocktaking_conflict",
    );
    const final = {
      operation: "finalize",
      retryId: randomUUID(),
      countId: c.id,
      reviewed: true,
    } as const;
    await write(final);
    await write(final);
    expect(countReport(await detail(c.id)).missing).toHaveLength(0);
    expect(store.verifyRecovery()).toEqual({ counts: 1, events: "3" });
  });
  it("authenticates read-only uncommitted and committed recovery without proposing another record", async () => {
    const out = await start(),
      command = {
        operation: "finalize",
        retryId: randomUUID(),
        countId: out.countId,
        reviewed: true,
      } as const;
    const before = store.verifyRecovery();
    const uncommitted = await request("pos-stocktaking:recover", () =>
      store.recover(command),
    );
    expect(uncommitted).toMatchObject({
      status: "uncommitted",
      count: { id: out.countId, finalizedAtUtc: null },
    });
    expect(store.verifyRecovery()).toEqual(before);
    await write(command);
    const saved = store.verifyRecovery();
    expect(
      await request("pos-stocktaking:recover", () => store.recover(command)),
    ).toMatchObject({
      status: "committed",
      outcome: { countId: out.countId, replayed: true },
    });
    expect(store.verifyRecovery()).toEqual(saved);
    await expect(
      request("pos-stocktaking:recover", () =>
        store.recover({ ...command, operation: "scan", code: "altered" }),
      ),
    ).rejects.toThrow();
  });
  it("retains large exact grams, Myanmar source text and separate pricing equivalents", async () => {
    const draft = fixtureInventoryDraft({
      measurements: {
        gross: null,
        stone: null,
        netGold: {
          unit: "traditional",
          components: { kyattha: "9007199254740993", pae: "၀", yway: "၁.၁" },
        },
      },
      makingYway: "၃.၂၅",
      profitYway: "၁.၂",
    });
    const registered = await request("pos-inventory:register", () =>
      f.inventory.register(
        { operation: "register_inventory", retryId: randomUUID(), draft },
        "",
      ),
    );
    const out = await start(),
      count = await detail(out.countId),
      snapshot = count.expected.find((i) => i.id === registered.itemId)!;
    expect(snapshot).toEqual(f.inventory.detail(registered.itemId).item);
    expect(snapshot.draft.measurements.netGold).toEqual(
      draft.measurements.netGold,
    );
    expect(snapshot.makingEquivalentYway).toEqual({
      numerator: "13",
      denominator: "4",
    });
    expect(snapshot.profitEquivalentYway).toEqual({
      numerator: "6",
      denominator: "5",
    });
    expect(
      BigInt(countReport(count).expectedTotals.knownGrams.numerator),
    ).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
  });
  it("counts under disabled posting without enabling any financial operation", async () => {
    const posting = new OperationalPostingStore(
      f.db,
      f.rates.owner,
      protection,
      {
        namespace: "disabled",
        profile: root,
        verifyArtifact: () => {
          throw Error("not_authorized");
        },
      },
    );
    expect(posting.canPost()).toBe(false);
    const before = effects();
    await start();
    expect(posting.canPost()).toBe(false);
    await expect(
      request("pos-sale:finalize", () =>
        f.sales.finalize(f.sales.protect(command), ""),
      ),
    ).rejects.toThrow();
    expect(effects()).toEqual(before);
  });
  it("rejects an oversized population without creating a partial baseline", async () => {
    const item = store.inventory.availableItems()[0]!,
      spy = vi
        .spyOn(store.inventory, "availableItems")
        .mockReturnValue(Array.from({ length: 100001 }, () => item));
    try {
      await expect(start()).rejects.toThrow("stocktaking_limit");
      expect(store.verifyRecovery()).toEqual({ counts: 0, events: "0" });
    } finally {
      spy.mockRestore();
    }
  });
  it("retains old observations and rejects finalization after a new registration", async () => {
    const out = await start();
    await scan(out.countId, command.review.item.lookupCode);
    await request("pos-inventory:register", () =>
      f.inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft(),
        },
        "",
      ),
    );
    await expect(finalize(out.countId)).rejects.toThrow("stocktaking_stale");
    expect((await detail(out.countId)).observations).toHaveLength(1);
    expect((await detail((await start()).countId)).expected).toHaveLength(2);
  });
  it("records repeated unknown and out-of-scope codes as duplicates without finding a piece", async () => {
    const out = await start();
    await scan(out.countId, " Unknown မြန်မာ ");
    await scan(out.countId, "UNKNOWN မြန်မာ");
    const saved = await detail(out.countId);
    expect(saved.observations.map((o) => o.kind)).toEqual([
      "unexpected",
      "duplicate",
    ]);
    expect(countReport(saved).found).toHaveLength(0);
  });
  it("detects intervening real sale and reversal even when available stock returns to the same list", async () => {
    const out = await start(),
      before = (await detail(out.countId)).expected.map((i) => i.id);
    const sale = await request("pos-sale:finalize", () =>
      f.sales.finalize(f.sales.protect(command), ""),
    );
    const corrections = new OwnerCorrectionsStore(
      f.db,
      f.rates.owner,
      f.sales,
      new PawnStore(f.db, f.rates.owner, protection, true),
      protection,
      true,
    );
    const w = await request("pos-corrections:read", () =>
      corrections.read(
        { kind: "sale", reference: sale.sale.id, pendingId: null },
        "",
      ),
    );
    const p = await request("pos-corrections:prepare", () =>
      corrections.prepare(
        {
          retryId: randomUUID(),
          kind: "sale",
          targetId: sale.sale.id,
          date: w.today,
          expectedBasis: w.basis!,
          operation: "reverse",
          reason: "TEST stocktaking movement",
          field: null,
          replacement: null,
          sameCustomer: false,
          cashHandedOver: true,
          originalItemReceived: true,
        },
        fixtureOwner,
      ),
    );
    await request("pos-corrections:commit", () =>
      corrections.commit(p.id, true, fixtureOwner),
    );
    expect(store.inventory.availableItems().map((i) => i.id)).toEqual(before);
    await expect(finalize(out.countId)).rejects.toThrow("stocktaking_stale");
  });
  it("distinguishes known pawn and used-gold holding without treating them as retail pieces", async () => {
    const pawns = new PawnStore(f.db, f.rates.owner, protection, true),
      p = pawnFixtureCommand();
    await request("pos-pawn:prepare", () => pawns.prepare(p, ""));
    await request("pos-pawn:commit", () => pawns.commit(p.retryId, true, ""));
    const pawn = (
      await request("pos-pawn:detail", () => pawns.detail(p.contractId, ""))
    ).state.contract;
    await request("pos-rates:write", () =>
      f.rates.write(
        {
          ...f.rateRequest,
          retryId: randomUUID(),
          purpose: "SHOP_BUY",
          amountText: "7500000",
          expectedCurrent: null,
        },
        fixtureOwner,
      ),
    );
    const buybacks = new CustomerBuybackStore(
      f.db,
      f.rates.owner,
      f.rates,
      f.sales,
      protection,
      true,
    );
    const review = buybacks.review(fixtureBuybackEntry());
    const b = captureBuybackCommand({
      retryId: randomUUID(),
      review,
      customer: { name: "TEST", address: "TEST", phone: null },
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
    await request("pos-buyback:prepare", () => buybacks.prepare(b, ""));
    const bought = await request("pos-buyback:commit", () =>
      buybacks.commit(b.retryId, true, ""),
    );
    const out = await start();
    await scan(out.countId, pawn.reference);
    await scan(out.countId, bought.reference);
    await scan(out.countId, "PAWN-999999");
    const count = await detail(out.countId);
    expect(count.expected).toHaveLength(1);
    expect(count.observations.map((o) => o.kind)).toEqual([
      "pawn",
      "used_holding",
      "unexpected",
    ]);
    expect(countReport(count).found).toHaveLength(0);
  });
  it("rejects locked/expired requests and rolls back a final trusted authority change", async () => {
    sessions.lock();
    await expect(start()).rejects.toThrow("authorization_denied");
    await sessions.signIn(fixtureOwner);
    mono = 600000;
    await expect(start()).rejects.toThrow("authorization_denied");
    await sessions.signIn(fixtureOwner);
    f.db.run(
      "CREATE TRIGGER revoke_count BEFORE INSERT ON stocktaking_events BEGIN UPDATE rate_identity SET owner_active=0; END",
    );
    await expect(start()).rejects.toThrow("authorization_denied");
    expect(f.db.get("SELECT count(*) n FROM stocktaking_counts")!.n).toBe(0n);
    expect(
      f.db.get("SELECT owner_active FROM rate_identity")!.owner_active,
    ).toBe(1n);
  });
  it("rolls back expected snapshot/event if durable retry insertion fails", async () => {
    const before = effects();
    f.db.run(
      "CREATE TRIGGER fail_count BEFORE INSERT ON stocktaking_retries BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END",
    );
    await expect(start()).rejects.toThrow("synthetic_failure");
    for (const t of [
      "stocktaking_counts",
      "stocktaking_expected",
      "stocktaking_events",
      "stocktaking_retries",
    ])
      expect(f.db.get(`SELECT count(*) n FROM ${t}`)!.n).toBe(0n);
    expect(effects()).toEqual(before);
  });
  it("protects complete and unfinished counts through archive restore and requires continuity reconciliation", async () => {
    const out = await start();
    await scan(out.countId, command.review.item.lookupCode);
    await finalize(out.countId);
    const unfinished = await start();
    await scan(unfinished.countId, "unknown");
    const service = new ProtectedRecoveryService(
        f.db,
        f.rates,
        protection,
        root,
      ),
      archive = path.join(root, "test.posbackup"),
      target = path.join(root, "restored");
    const inspected = await request("pos-recovery:inspect", async () => {
      await f.rates.owner.run(
        "read_jewelry_sales",
        "",
        () => undefined,
        () => false,
      );
      return service.status();
    });
    const pending = {
      operation: "finalize",
      retryId: randomUUID(),
      countId: unfinished.countId,
      reviewed: true,
    } as const;
    await request("pos-recovery:backup", () =>
      service.backup(archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
        stocktaking: JSON.stringify(pending),
      }),
    );
    const summary = await restoreProtectedArchive(
      archive,
      target,
      fixtureKey,
      fixtureOwner,
      protection,
      inspected.ownerFingerprint,
    );
    expect(summary.stocktaking).toEqual({ counts: 2, events: "5" });
    expect(summary.locked).toBe(true);
    expect(summary.pendingCount).toBe(1);
    const db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
    try {
      const rates = new GoldRateStore(db, undefined, APP_MIGRATIONS),
        restored = new StocktakingStore(
          db,
          rates.owner,
          new InventoryStore(db, rates.owner),
        );
      expect(restored.verifyRecovery()).toEqual({ counts: 2, events: "5" });
      expect(verifyRecoveryDatabase(db, protection).stocktaking).toEqual(
        inspected.stocktaking,
      );
      const targetService = new ProtectedRecoveryService(
        db,
        rates,
        protection,
        target,
      );
      const pendingState = await targetService.restoredPending();
      expect(pendingState?.state.stocktaking).toBe(JSON.stringify(pending));
      expect(() =>
        targetService.assertPendingPreserved(pendingState!.state, {
          sale: null,
          inventory: null,
          stocktaking: null,
        }),
      ).toThrow("recovery_continuity_required");
      targetService.assertPendingPreserved(pendingState!.state, {
        sale: null,
        inventory: null,
        stocktaking: JSON.stringify(pending),
      });
      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      const installed = await targetService.restoredPending();
      expect(installed?.installed).toBe(true);
      expect(() =>
        targetService.assertPendingPreserved(installed!.state, {
          sale: null,
          inventory: null,
          stocktaking: null,
        }),
      ).toThrow("recovery_continuity_required");
    } finally {
      db.close();
    }
  });
  it("verifies a V7 archive before upgrading only the target, preserving rates and original archive bytes", async () => {
    const service = new ProtectedRecoveryService(
        f.db,
        f.rates,
        protection,
        root,
      ),
      archive = path.join(root, "modern.posbackup"),
      legacy = path.join(root, "legacy.posbackup");
    await request("pos-recovery:backup", () =>
      service.backup(archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      }),
    );
    const payload = JSON.parse(
      await decryptArchive(readFileSync(archive), fixtureKey),
    ) as {
      version: string;
      migrations: unknown[];
      data: Record<string, unknown>;
      summary: Record<string, unknown>;
    };
    payload.version = "GOLD-PROTECTED-BACKUP-V7";
    payload.migrations = payload.migrations.slice(0, 10);
    delete payload.summary.stocktaking;
    for (const key of Object.keys(payload.data))
      if (
        key.startsWith("stocktaking_") ||
        key.startsWith("shop_profile") ||
        key.startsWith("inventory_tag") ||
        key.startsWith("expense_") ||
        key === "shop_expenses" ||
        key === "media_attachments"
      )
        delete payload.data[key];
    writeFileSync(
      legacy,
      await encryptArchive(JSON.stringify(payload), fixtureKey),
    );
    const original = readFileSync(legacy),
      target = path.join(root, "legacy-target");
    const summary = await restoreProtectedArchive(
      legacy,
      target,
      fixtureKey,
      fixtureOwner,
      protection,
      service.status().ownerFingerprint,
    );
    expect(readFileSync(legacy)).toEqual(original);
    expect(summary.stocktaking).toEqual({ counts: 0, events: "0" });
    const db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
    try {
      expect(db.get("SELECT count(*) n FROM _pos_migrations")?.n).toBe(12n);
      expect(db.all("SELECT * FROM rate_publications")).toEqual(
        f.db.all("SELECT * FROM rate_publications"),
      );
      expect(db.get("SELECT count(*) n FROM stocktaking_counts")?.n).toBe(0n);
    } finally {
      db.close();
    }
  });
});
