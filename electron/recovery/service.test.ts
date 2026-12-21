import { afterEach, describe, expect, it } from "vitest";
import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
  rename,
} from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  independentTestProtection,
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "../testing/recovery-fixtures";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "./service";
import { encryptArchive, decryptArchive } from "./archive";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { JewelrySaleStore } from "../sales/store";
import { APP_MIGRATIONS } from "../appMigrations";
import { createOwnerCredential } from "../rates/credentials";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import { randomUUID } from "node:crypto";
const owned: string[] = [];
const connections: SqliteConnection[] = [];
afterEach(async () => {
  for (const db of connections.splice(0)) db.close();
  for (const dir of owned.splice(0))
    await rm(dir, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "pos-protected-unit-"));
  owned.push(root);
  const protection = independentTestProtection(),
    f = await recoveryFixture(root, protection);
  connections.push(f.db);
  const service = new ProtectedRecoveryService(
    f.db,
    f.rates,
    protection,
    root,
    (code) => console.info("recovery-stage", code),
  );
  return {
    ...f,
    service,
    root,
    protection,
    archive: path.join(root, "backup.posbackup"),
    target: path.join(root, "restored"),
  };
}
describe(
  "protected portable backup and supervised restore",
  { timeout: 30000 },
  () => {
    it("preserves exact Unicode/fraction strings and authenticates header/content/key without coercion", async () => {
      const input = JSON.stringify({
        value: "9007199254740993123456789/653173",
        text: "မြန်မာ\u0000Unicode",
      });
      const bytes = await encryptArchive(input, fixtureKey);
      expect(bytes.includes(Buffer.from("Unicode"))).toBe(false);
      expect(await decryptArchive(bytes, fixtureKey)).toBe(input);
      for (const index of [0, 12, 48, 62, bytes.length - 1]) {
        const altered = Buffer.from(bytes);
        altered[index] = altered[index]! ^ 1;
        await expect(decryptArchive(altered, fixtureKey)).rejects.toThrow(
          "recovery_failed",
        );
      }
      await expect(
        decryptArchive(bytes, "different-synthetic-backup-key"),
      ).rejects.toThrow("recovery_failed");
      await expect(
        decryptArchive(bytes.subarray(0, 60), fixtureKey),
      ).rejects.toThrow("recovery_failed");
      let called = false;
      await expect(
        encryptArchive(input, {
          toString() {
            called = true;
            return fixtureKey;
          },
        } as unknown as string),
      ).rejects.toThrow("recovery_failed");
      expect(called).toBe(false);
    });
    it("round-trips source-key A to independent key B, locks writes, retains historical retries and continues exactly once", async () => {
      const f = await fixture(),
        command = await f.command();
      const outcome = await f.sales.finalize(
        f.sales.protect(command),
        fixtureOwner,
      );
      verifyRecoveryDatabase(f.db, f.protection);
      const pending = await f.command();
      const before = f.db.all("SELECT * FROM _pos_migrations");
      const sourceIdentity = f.rates.owner.identity()!;
      await f.service.backup(f.archive, fixtureOwner, fixtureKey, {
        sale: f.sales.protect(pending),
        inventory: null,
      });
      const bytes = await readFile(f.archive),
        targetProtection = independentTestProtection();
      const summary = await restoreProtectedArchive(
        f.archive,
        f.target,
        fixtureKey,
        fixtureOwner,
        targetProtection,
        f.service.status().ownerFingerprint,
        (code) => console.info("restore-stage", code),
      );
      expect(summary).toMatchObject({
        sales: 1,
        nextCounter: "2",
        lastReference: "SALE-000001",
        pendingCount: 1,
        locked: true,
      });
      expect(await readFile(f.archive)).toEqual(bytes);
      const restoredBrowserState = JSON.parse(
        targetProtection.open(
          await readFile(path.join(f.target, "restored-pending-v1")),
        ),
      ) as { sale: string; inventory: null };
      await rename(
        path.join(f.target, "restored-pending-v1"),
        path.join(f.target, "restored-pending-installed-v1"),
      );
      const db = new SqliteConnection(path.join(f.target, "rates-v1.sqlite"));
      connections.push(db);
      const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS),
        sales = new JewelrySaleStore(
          db,
          rates.owner,
          rates,
          targetProtection,
          true,
        ),
        service = new ProtectedRecoveryService(
          db,
          rates,
          targetProtection,
          f.target,
        );
      expect(db.all("SELECT * FROM _pos_migrations")).toEqual(before);
      for (const key of [
        "branch_id",
        "device_id",
        "owner_id",
        "salt",
        "verifier",
      ])
        expect(rates.owner.identity()![key]).toEqual(sourceIdentity[key]);
      const sale = await sales.detail(outcome.sale.id, fixtureOwner);
      expect(sale).toEqual(outcome.sale);
      expect(() =>
        f.protection.open(
          db.get("SELECT evidence FROM jewelry_sales")!.evidence as Uint8Array,
        ),
      ).toThrow();
      await expect(rates.write(f.rateRequest, fixtureOwner)).rejects.toThrow(
        "authorization_denied",
      );
      expect(() => sales.protect(pending)).toThrow("authorization_denied");
      await expect(
        service.confirm(
          {
            lastReference: "SALE-000002",
            lastAtUtc: summary.lastAtUtc,
            nextCounter: "2",
            complete: true,
            pendingReviewed: true,
          },
          fixtureOwner,
          restoredBrowserState,
        ),
      ).rejects.toThrow("recovery_continuity_required");
      expect(service.status().locked).toBe(true);
      await expect(
        service.confirm(
          {
            lastReference: summary.lastReference,
            lastAtUtc: summary.lastAtUtc,
            nextCounter: summary.nextCounter,
            complete: true,
            pendingReviewed: true,
          },
          "wrong-synthetic-owner-passphrase",
          restoredBrowserState,
        ),
      ).rejects.toThrow("authorization_denied");
      const confirmed = await service.confirm(
        {
          lastReference: summary.lastReference,
          lastAtUtc: summary.lastAtUtc,
          nextCounter: summary.nextCounter,
          complete: true,
          pendingReviewed: true,
        },
        fixtureOwner,
        restoredBrowserState,
      );
      expect(confirmed.locked).toBe(false);
      const replay = await sales.finalize(sales.protect(command), fixtureOwner);
      expect(replay.replayed).toBe(true);
      expect(replay.sale).toEqual(sale);
      const saved = await sales.finalize(sales.protect(pending), fixtureOwner);
      expect(saved.sale.reference).toBe("SALE-000002");
      expect(
        (await sales.finalize(sales.protect(pending), fixtureOwner)).replayed,
      ).toBe(true);
      db.close();
      const reopened = new SqliteConnection(
        path.join(f.target, "rates-v1.sqlite"),
      );
      connections.push(reopened);
      expect(
        verifyRecoveryDatabase(reopened, targetProtection).nextCounter,
      ).toBe("3");
    });
    it("rejects wrong credentials/destination conflicts and preserves all existing artifacts", async () => {
      const f = await fixture();
      verifyRecoveryDatabase(f.db, f.protection);
      await expect(
        f.service.backup(
          f.archive,
          "wrong-synthetic-owner-passphrase",
          fixtureKey,
          { sale: null, inventory: null },
        ),
      ).rejects.toThrow("authorization_denied");
      expect(await readdir(f.root)).not.toContain("backup.posbackup");
      await f.service.backup(f.archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const original = await readFile(f.archive);
      await expect(
        f.service.backup(f.archive, fixtureOwner, fixtureKey, {
          sale: null,
          inventory: null,
        }),
      ).rejects.toThrow("recovery_failed");
      await expect(
        restoreProtectedArchive(
          f.archive,
          f.target,
          fixtureKey,
          "wrong-synthetic-owner-passphrase",
          independentTestProtection(),
          f.service.status().ownerFingerprint,
        ),
      ).rejects.toThrow("authorization_denied");
      expect(await readdir(f.root)).not.toContain("restored");
      await writeFile(f.target, "unrelated-data", { flag: "wx" });
      await expect(
        restoreProtectedArchive(
          f.archive,
          f.target,
          fixtureKey,
          fixtureOwner,
          independentTestProtection(),
          f.service.status().ownerFingerprint,
        ),
      ).rejects.toThrow();
      expect(await readFile(f.target, "utf8")).toBe("unrelated-data");
      expect(await readFile(f.archive)).toEqual(original);
    });
    it("rejects authenticated but contradictory migration, sequence and business evidence and cleans owned staging", async () => {
      const f = await fixture();
      const command = await f.command();
      await f.sales.finalize(f.sales.protect(command), fixtureOwner);
      await f.service.backup(f.archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const original = await readFile(f.archive);
      type Payload = { migrations: unknown[]; data: Record<string, unknown> };
      const plaintext = await decryptArchive(original, fixtureKey);
      const corruptions: ((payload: Payload) => void)[] = [
        (payload) => {
          payload.migrations = [];
        },
        (payload) => {
          payload.data.jewelry_sale_sequence = [[{ integer: "1" }, "5"]];
        },
        ...[
          "rate_retries",
          "rate_audit",
          "inventory_registration_retries",
          "jewelry_sale_payments",
          "jewelry_sale_retries",
        ].map((table) => (payload: Payload) => {
          payload.data[table] = [];
        }),
      ];
      for (const corrupt of corruptions) {
        const payload = JSON.parse(plaintext) as Payload;
        corrupt(payload);
        const invalid = path.join(f.root, "invalid.posbackup");
        await writeFile(
          invalid,
          await encryptArchive(JSON.stringify(payload), fixtureKey),
        );
        await expect(
          restoreProtectedArchive(
            invalid,
            f.target,
            fixtureKey,
            fixtureOwner,
            independentTestProtection(),
            f.service.status().ownerFingerprint,
          ),
        ).rejects.toThrow("recovery_failed");
        expect(await readdir(f.root)).not.toContain("restored");
        expect(
          (await readdir(f.root)).some((name) =>
            name.startsWith(".pos-restore-"),
          ),
        ).toBe(false);
      }
      expect(await readFile(f.archive)).toEqual(original);
    });
    it("rejects an archive-key holder replacing the original owner verifier", async () => {
      const f = await fixture();
      await f.service.backup(f.archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const original = await readFile(f.archive);
      const payload = JSON.parse(
        await decryptArchive(original, fixtureKey),
      ) as {
        data: { rate_identity: unknown[][] };
      };
      const replacement = "synthetic-replacement-owner-passphrase";
      const credential = await createOwnerCredential(replacement);
      payload.data.rate_identity[0]![4] = credential.salt;
      payload.data.rate_identity[0]![5] = credential.verifier;
      const forged = path.join(f.root, "forged.posbackup");
      await writeFile(
        forged,
        await encryptArchive(JSON.stringify(payload), fixtureKey),
      );
      await expect(
        restoreProtectedArchive(
          forged,
          f.target,
          fixtureKey,
          replacement,
          independentTestProtection(),
          f.service.status().ownerFingerprint,
        ),
      ).rejects.toThrow();
      expect(await readdir(f.root)).not.toContain("restored");
      expect(await readFile(f.archive)).toEqual(original);
      expect(f.rates.owner.identity()!.verifier).not.toBe(credential.verifier);
    });
    it("holds a maintenance gate across asynchronous snapshot work and recovers after failure", async () => {
      const f = await fixture();
      let release!: (value: { sale: null; inventory: null }) => void;
      let captured!: () => void;
      const entered = new Promise<void>((resolve) => {
        captured = resolve;
      });
      const work = f.service.backup(f.archive, fixtureOwner, fixtureKey, () => {
        captured();
        return new Promise((resolve) => {
          release = resolve;
        });
      });
      await entered;
      await expect(f.rates.write(f.rateRequest, fixtureOwner)).rejects.toThrow(
        "authorization_denied",
      );
      await expect(
        f.service.backup(
          path.join(f.root, "other.posbackup"),
          fixtureOwner,
          fixtureKey,
          { sale: null, inventory: null },
        ),
      ).rejects.toThrow("recovery_failed");
      release({ sale: null, inventory: null });
      await work;
      expect(f.service.status().sales).toBe(0);
      expect(() =>
        f.db.transaction((tx) => {
          tx.run(
            "UPDATE jewelry_sale_sequence SET next_counter='999' WHERE singleton=1",
          );
          throw new Error("synthetic_rollback");
        }),
      ).toThrow("synthetic_rollback");
      expect(f.service.status().nextCounter).toBe("1");
      await expect(
        f.service.backup(
          path.join(f.root, "invalid.posbackup"),
          fixtureOwner,
          fixtureKey,
          { sale: "invalid", inventory: null },
        ),
      ).rejects.toThrow("recovery_failed");
      await f.service.backup(
        path.join(f.root, "second.posbackup"),
        fixtureOwner,
        fixtureKey,
        { sale: null, inventory: null },
      );
    });
    it("restores and confirms a V8 archive when all 3 browser pending drafts exist (sale + inventory + stocktaking)", async () => {
      const f = await fixture();
      const pendingSale = f.sales.protect(await f.command());
      const pendingInventory = JSON.stringify({
        operation: "register_inventory",
        retryId: randomUUID(),
        draft: fixtureInventoryDraft(),
      });
      const pendingStocktaking = JSON.stringify({
        operation: "start",
        retryId: randomUUID(),
      });
      await f.service.backup(f.archive, fixtureOwner, fixtureKey, {
        sale: pendingSale,
        inventory: pendingInventory,
        stocktaking: pendingStocktaking,
      });
      const targetProtection = independentTestProtection();
      const summary = await restoreProtectedArchive(
        f.archive,
        f.target,
        fixtureKey,
        fixtureOwner,
        targetProtection,
        f.service.status().ownerFingerprint,
      );
      expect(summary.pendingCount).toBe(3);
      await rename(
        path.join(f.target, "restored-pending-v1"),
        path.join(f.target, "restored-pending-installed-v1"),
      );
      const targetDb = new SqliteConnection(
        path.join(f.target, "rates-v1.sqlite"),
      );
      connections.push(targetDb);
      const targetRates = new GoldRateStore(targetDb, f.clock, APP_MIGRATIONS);
      const targetService = new ProtectedRecoveryService(
        targetDb,
        targetRates,
        targetProtection,
        f.target,
      );
      const targetStatus = targetService.status();
      expect(targetStatus.pendingCount).toBe(3);
      const restored = await targetService.restoredPending();
      expect(restored?.installed).toBe(true);
      expect(restored?.state.stocktaking).toBe(pendingStocktaking);
      const confirmed = await targetService.confirm(
        {
          lastReference: targetStatus.lastReference,
          lastAtUtc: targetStatus.lastAtUtc,
          nextCounter: targetStatus.nextCounter,
          complete: true,
          pendingReviewed: true,
        },
        fixtureOwner,
        restored!.state,
      );
      expect(confirmed.locked).toBe(false);
    });
  },
);
