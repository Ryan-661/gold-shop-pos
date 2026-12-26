import { afterEach, beforeEach, describe, it, expect } from "vitest";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { exchangeFixture } from "../testing/exchange-fixtures";
import {
  fixtureOwner,
  fixtureKey,
  independentTestProtection,
} from "../testing/recovery-fixtures";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
} from "../recovery/service";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { JewelrySaleStore } from "../sales/store";
import { CustomerBuybackStore } from "../buyback/store";
import { GoldExchangeStore } from "./store";
import { APP_MIGRATIONS } from "../appMigrations";
import { encryptArchive, decryptArchive } from "../recovery/archive";
describe("complete V7 exchange recovery", { timeout: 30000 }, () => {
  let dir: string,
    f: Awaited<ReturnType<typeof exchangeFixture>>,
    service: ProtectedRecoveryService;
  const protection = independentTestProtection();
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-exchange-recovery-"));
    f = await exchangeFixture(dir, protection);
    service = new ProtectedRecoveryService(f.db, f.rates, protection, dir);
  });
  afterEach(() => {
    f.db.close();
    if (
      path.dirname(dir) !== tmpdir() ||
      !path.basename(dir).startsWith("pos-exchange-recovery-")
    )
      throw Error("unsafe_cleanup");
    rmSync(dir, { recursive: true, force: true });
  });
  async function backup() {
    const archive = path.join(dir, "test.posbackup");
    const summary = await service.backup(archive, fixtureOwner, fixtureKey, {
      sale: null,
      inventory: null,
    });
    return { archive, summary };
  }
  it("restores committed and pending evidence with independent protection, gates continuity and completes/replays once", async () => {
    const first = await f.exchangeCommand();
    await f.exchanges.prepare(first, fixtureOwner);
    const saved = await f.exchanges.commit(first.retryId, true, fixtureOwner),
      pending = await f.exchangeCommand("600000");
    await f.exchanges.prepare(pending, fixtureOwner);
    const { archive, summary } = await backup(),
      bytes = readFileSync(archive),
      target = path.join(dir, "target"),
      other = independentTestProtection();
    const result = await restoreProtectedArchive(
      archive,
      target,
      fixtureKey,
      fixtureOwner,
      other,
      summary.ownerFingerprint,
    );
    expect(result.exchanges).toEqual({
      count: 1,
      pendingCount: 1,
      lastId: saved.id,
    });
    expect(result.locked).toBe(true);
    expect(readFileSync(archive)).toEqual(bytes);
    renameSync(
      path.join(target, "restored-pending-v1"),
      path.join(target, "restored-pending-installed-v1"),
    );
    const filename = path.join(target, "rates-v1.sqlite");
    let db = new SqliteConnection(filename);
    const stores = () => {
      const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS),
        sales = new JewelrySaleStore(db, rates.owner, rates, other, true, true),
        buys = new CustomerBuybackStore(
          db,
          rates.owner,
          rates,
          sales,
          other,
          true,
          true,
        );
      return {
        rates,
        sales,
        buys,
        ex: new GoldExchangeStore(
          db,
          rates.owner,
          sales,
          buys,
          other,
          true,
          true,
        ),
        recovery: new ProtectedRecoveryService(db, rates, other, target),
      };
    };
    try {
      let s = stores();
      expect(await s.ex.detail(saved.id, fixtureOwner)).toEqual(saved);
      expect(await s.ex.recover(pending.retryId, fixtureOwner)).toMatchObject({
        status: "prepared",
        available: false,
        prepared: { command: pending },
      });
      await expect(
        s.ex.commit(pending.retryId, true, fixtureOwner),
      ).rejects.toThrow();
      expect(db.get("SELECT count(*) n FROM exchange_records")?.n).toBe(1n);
      const proof = {
        lastReference: summary.lastReference,
        lastAtUtc: summary.lastAtUtc,
        nextCounter: summary.nextCounter,
        complete: true,
        pendingReviewed: true,
        buybackCount: String(summary.buybacks!.count),
        buybackLastReference: summary.buybacks!.lastReference,
        buybackLastAtUtc: summary.buybacks!.lastAtUtc,
        buybackNextCounter: summary.buybacks!.nextCounter,
      };
      await expect(s.recovery.confirm(proof, fixtureOwner)).rejects.toThrow(
        "recovery_continuity_required",
      );
      await s.recovery.confirm(
        { ...proof, exchangeCount: "1", exchangeLastId: saved.id },
        fixtureOwner,
      );
      expect(db.get("SELECT locked FROM recovery_control")?.locked).toBe(0n);
      const second = await s.ex.commit(pending.retryId, true, fixtureOwner);
      expect([second.saleReference, second.buybackReference]).toEqual([
        "SALE-000002",
        "BUY-000002",
      ]);
      expect(await s.ex.commit(pending.retryId, true, fixtureOwner)).toEqual(
        second,
      );
      db.close();
      db = new SqliteConnection(filename);
      s = stores();
      expect(await s.ex.recover(pending.retryId, fixtureOwner)).toEqual({
        status: "committed",
        record: second,
      });
      expect(s.ex.verifyRecovery()).toEqual({
        count: 2,
        pendingCount: 0,
        lastId: pending.retryId,
      });
      expect(
        db.get("SELECT next_counter FROM jewelry_sale_sequence")?.next_counter,
      ).toBe("3");
      expect(
        db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
      ).toBe("3");
      expect(db.get("SELECT count(*) n FROM buyback_holding")?.n).toBe(2n);
    } finally {
      db.close();
    }
  });
  it.each([
    "exchange_pending",
    "exchange_records",
    "exchange_audit",
    "exchange_resolutions",
  ])(
    "rejects incomplete %s history without modifying source/backup",
    async (table) => {
      const c = await f.exchangeCommand();
      await f.exchanges.prepare(c, fixtureOwner);
      await f.exchanges.commit(c.retryId, true, fixtureOwner);
      const { archive, summary } = await backup(),
        bytes = readFileSync(archive),
        content = JSON.parse(await decryptArchive(bytes, fixtureKey)) as {
          data: Record<string, unknown>;
        };
      content.data[table] = [];
      const forged = path.join(dir, "incomplete.posbackup");
      writeFileSync(
        forged,
        await encryptArchive(JSON.stringify(content), fixtureKey),
      );
      await expect(
        restoreProtectedArchive(
          forged,
          path.join(dir, "invalid"),
          fixtureKey,
          fixtureOwner,
          independentTestProtection(),
          summary.ownerFingerprint,
        ),
      ).rejects.toThrow();
      expect(readFileSync(archive)).toEqual(bytes);
      expect(f.exchanges.verifyRecovery().count).toBe(1);
    },
  );
  it("verifies the V6 input unchanged before upgrading only the target", async () => {
    const { archive, summary } = await backup(),
      bytes = readFileSync(archive),
      legacy = JSON.parse(await decryptArchive(bytes, fixtureKey)) as {
        version: string;
        migrations: unknown[];
        data: Record<string, unknown>;
        summary: Record<string, unknown>;
      };
    legacy.version = "GOLD-PROTECTED-BACKUP-V6";
    legacy.migrations = legacy.migrations.slice(0, 9);
    delete legacy.summary.exchanges;
    delete legacy.summary.stocktaking;
    for (const k of Object.keys(legacy.data))
      if (
        k.startsWith("exchange_") ||
        k.startsWith("stocktaking_") ||
        k.startsWith("shop_profile") ||
        k.startsWith("inventory_tag") ||
        k.startsWith("expense_") ||
        k === "shop_expenses" ||
        k === "media_attachments"
      )
        delete legacy.data[k];
    const file = path.join(dir, "legacy.posbackup");
    writeFileSync(
      file,
      await encryptArchive(JSON.stringify(legacy), fixtureKey),
    );
    const original = readFileSync(file);
    const restored = await restoreProtectedArchive(
      file,
      path.join(dir, "legacy-target"),
      fixtureKey,
      fixtureOwner,
      independentTestProtection(),
      summary.ownerFingerprint,
    );
    expect(restored.exchanges).toEqual({
      count: 0,
      pendingCount: 0,
      lastId: null,
    });
    expect(readFileSync(file)).toEqual(original);
    expect(readFileSync(archive)).toEqual(bytes);
  });
});
