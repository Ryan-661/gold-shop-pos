import { afterEach, beforeEach, describe, it, expect } from "vitest";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  fixtureOwner,
  fixtureKey,
  independentTestProtection,
  recoveryFixture,
} from "../testing/recovery-fixtures";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "../recovery/service";
import { encryptArchive, decryptArchive } from "../recovery/archive";
import { CustomerBuybackStore } from "./store";
import { fixtureBuybackEntry } from "../../src/core/gold/customerBuyback.test-support";
import { captureBuybackCommand } from "../../src/core/gold/customerBuyback";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { JewelrySaleStore } from "../sales/store";
import { APP_MIGRATIONS } from "../appMigrations";
describe("protected V6 buyback recovery", { timeout: 30000 }, () => {
  let dir: string,
    f: Awaited<ReturnType<typeof recoveryFixture>>,
    store: CustomerBuybackStore,
    service: ProtectedRecoveryService;
  const protection = independentTestProtection();
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-buyback-recovery-"));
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
    service = new ProtectedRecoveryService(f.db, f.rates, protection, dir);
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
  async function backup() {
    const archive = path.join(dir, "test.posbackup");
    await service.backup(archive, fixtureOwner, fixtureKey, {
      sale: null,
      inventory: null,
    });
    return archive;
  }
  it("re-encrypts history and an original pending request, keeps writes locked, and resumes/replays exactly once", async () => {
    const first = command();
    await store.prepare(first, fixtureOwner);
    const saved = await store.commit(first.retryId, true, fixtureOwner);
    const pending = command();
    await store.prepare(pending, fixtureOwner);
    const archive = await backup(),
      bytes = readFileSync(archive),
      target = path.join(dir, "restored"),
      targetProtection = independentTestProtection();
    const summary = await restoreProtectedArchive(
      archive,
      target,
      fixtureKey,
      fixtureOwner,
      targetProtection,
      service.status().ownerFingerprint,
    );
    expect(summary.buybacks).toMatchObject({
      count: 1,
      lastReference: "BUY-000001",
      nextCounter: "2",
      pendingCount: 1,
    });
    expect(summary.locked).toBe(true);
    expect(readFileSync(archive)).toEqual(bytes);
    renameSync(
      path.join(target, "restored-pending-v1"),
      path.join(target, "restored-pending-installed-v1"),
    );
    const db = new SqliteConnection(path.join(target, "rates-v1.sqlite")),
      rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS),
      sales = new JewelrySaleStore(
        db,
        rates.owner,
        rates,
        targetProtection,
        true,
      ),
      restored = new CustomerBuybackStore(
        db,
        rates.owner,
        rates,
        sales,
        targetProtection,
        true,
        true,
      ),
      recovery = new ProtectedRecoveryService(
        db,
        rates,
        targetProtection,
        target,
      );
    try {
      expect(await restored.detail(saved.id, fixtureOwner)).toEqual(saved);
      expect(
        (await restored.recover(pending.retryId, fixtureOwner)).status,
      ).toBe("prepared");
      expect(db.get("SELECT count(*) n FROM buyback_records")!.n).toBe(1n);
      expect(() =>
        protection.open(
          db.get("SELECT evidence FROM buyback_records")!
            .evidence as Uint8Array,
        ),
      ).toThrow();
      await expect(
        restored.commit(pending.retryId, true, fixtureOwner),
      ).rejects.toThrow("authorization_denied");
      const input = {
        lastReference: summary.lastReference,
        lastAtUtc: summary.lastAtUtc,
        nextCounter: summary.nextCounter,
        complete: true,
        pendingReviewed: true,
      };
      await expect(
        recovery.confirm(input, fixtureOwner, { sale: null, inventory: null }),
      ).rejects.toThrow("recovery_continuity_required");
      await recovery.confirm(
        {
          ...input,
          buybackCount: "1",
          buybackLastReference: summary.buybacks!.lastReference,
          buybackLastAtUtc: summary.buybacks!.lastAtUtc,
          buybackNextCounter: "2",
        },
        fixtureOwner,
        { sale: null, inventory: null },
      );
      const second = await restored.commit(pending.retryId, true, fixtureOwner);
      expect(second.reference).toBe("BUY-000002");
      expect(
        await restored.commit(pending.retryId, true, fixtureOwner),
      ).toEqual(second);
      expect(restored.verifyRecovery().nextCounter).toBe("3");
      expect(db.get("SELECT count(*) n FROM buyback_holding")!.n).toBe(2n);
      verifyRecoveryDatabase(db, targetProtection);
    } finally {
      db.close();
    }
  });
  it.each([
    "buyback_pending",
    "buyback_payments",
    "buyback_holding",
    "buyback_audit",
    "buyback_resolutions",
  ])(
    "rejects an archive missing %s without changing source/archive",
    async (table) => {
      const c = command();
      await store.prepare(c, fixtureOwner);
      await store.commit(c.retryId, true, fixtureOwner);
      const archive = await backup(),
        source = readFileSync(archive),
        content = JSON.parse(await decryptArchive(source, fixtureKey)) as {
          data: Record<string, unknown[]>;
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
          path.join(dir, "invalid-target"),
          fixtureKey,
          fixtureOwner,
          independentTestProtection(),
          service.status().ownerFingerprint,
        ),
      ).rejects.toThrow();
      expect(readFileSync(archive)).toEqual(source);
      expect(store.verifyRecovery().count).toBe(1);
    },
  );
  it("verifies a V5 schema before upgrading only the fresh target to migration 9", async () => {
    const archive = await backup(),
      original = readFileSync(archive),
      legacy = JSON.parse(await decryptArchive(original, fixtureKey)) as {
        version: string;
        migrations: unknown[];
        data: Record<string, unknown>;
        summary: Record<string, unknown>;
      };
    legacy.version = "GOLD-PROTECTED-BACKUP-V5";
    legacy.migrations = legacy.migrations.slice(0, 8);
    delete legacy.summary.buybacks;
    delete legacy.summary.exchanges;
    delete legacy.summary.stocktaking;
    for (const key of Object.keys(legacy.data))
      if (
        key.startsWith("buyback_") ||
        key.startsWith("exchange_") ||
        key.startsWith("stocktaking_") ||
        key.startsWith("shop_profile") ||
        key.startsWith("inventory_tag") ||
        key.startsWith("expense_") ||
        key === "shop_expenses" ||
        key === "media_attachments"
      )
        delete legacy.data[key];
    const filename = path.join(dir, "legacy.posbackup");
    writeFileSync(
      filename,
      await encryptArchive(JSON.stringify(legacy), fixtureKey),
    );
    const legacyBytes = readFileSync(filename);
    const summary = await restoreProtectedArchive(
      filename,
      path.join(dir, "legacy-target"),
      fixtureKey,
      fixtureOwner,
      independentTestProtection(),
      service.status().ownerFingerprint,
    );
    expect(summary.buybacks).toMatchObject({ count: 0, nextCounter: "1" });
    expect(readFileSync(filename)).toEqual(legacyBytes);
    expect(readFileSync(archive)).toEqual(original);
  });
});
