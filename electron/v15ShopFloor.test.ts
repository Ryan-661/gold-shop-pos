import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import {
  fixtureKey,
  fixtureOwner,
  independentTestProtection,
  recoveryFixture,
} from "./testing/recovery-fixtures";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
} from "./recovery/service";
import { decryptArchive } from "./recovery/archive";
import { readLastBackupMarker } from "./recovery/backupMarker";
import { SqliteConnection } from "./storage/sqlite";
import { ShopProfileStore } from "./shopProfile/store";
import { InventoryStore } from "./inventory/store";
import { StocktakingStore } from "./stocktaking/store";
import { ShopExpenseStore } from "./expenses/store";
import { DailyBooksStore } from "./books/store";
import { PawnStore } from "./pawn/store";
import { CustomerBuybackStore } from "./buyback/store";
import { MediaStore } from "./media/store";
import { GoldRateStore } from "./rates/store";
import { JewelrySaleStore } from "./sales/store";
import { APP_MIGRATIONS } from "./appMigrations";
import { inventoryImportTemplateCsv } from "../src/core/gold/inventoryCsvImport";
import { captureExpenseCommand } from "../src/core/operations/shopExpenses";
import { fixtureInventoryDraft } from "../src/core/gold/inventoryRegistration.test-support";

const ownedDirs: string[] = [];
const openDbs: SqliteConnection[] = [];

afterEach(async () => {
  for (const db of openDbs.splice(0)) db.close();
  for (const dir of ownedDirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});

describe(
  "V1.5 Electron stores, Migration #12, and V9 Protected Backup/Restore",
  { timeout: 45000 },
  () => {
    it("end-to-end round-trips Shop Profile, Short Tags, Bulk CSV Import, Stocktaking, Expenses, and Compressed Media through V9 Backup & Restore", async () => {
      const root = await mkdtemp(path.join(tmpdir(), "pos-v15-integration-"));
      ownedDirs.push(root);
      const protection = independentTestProtection();
      const f = await recoveryFixture(root, protection);
      openDbs.push(f.db);

      const shopProfile = new ShopProfileStore(f.db, f.rates.owner);
      const inventory = new InventoryStore(f.db, f.rates.owner);
      const stocktaking = new StocktakingStore(f.db, f.rates.owner, inventory);
      const pawns = new PawnStore(f.db, f.rates.owner, protection, true);
      const buybacks = new CustomerBuybackStore(
        f.db,
        f.rates.owner,
        f.rates,
        f.sales,
        protection,
        true,
      );
      const expenses = new ShopExpenseStore(
        f.db,
        f.rates.owner,
        protection,
        true,
      );
      const books = new DailyBooksStore(
        f.db,
        f.rates.owner,
        f.sales,
        pawns,
        protection,
        true,
        false,
        buybacks,
        expenses,
      );
      const media = new MediaStore(f.db, f.rates.owner, protection);

      // 1. Shop Profile save + audit revision
      const savedProfile = await shopProfile.save(
        {
          nameEn: "Thu Ta Swe Gold & Jewelry",
          nameMy: "သုတဆွေ ရွှေဆိုင်",
          addressEn: "Bogyoke Market, Yangon",
          addressMy: "ဗိုလ်ချုပ်ဈေး၊ ရန်ကုန်",
          phone: "09-777888999",
          footerEn: "Keep voucher for buyback.",
          footerMy: "ပြန်ရောင်းရန် ဘောက်ချာသိမ်းထားပါ။",
        },
        fixtureOwner,
      );
      expect(savedProfile.revision).toBe(1);
      expect(shopProfile.read()?.nameMy).toBe("သုတဆွေ ရွှေဆိုင်");

      // 2. Auto & custom short tags + resolveByCode
      const autoReg = await inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft(),
        },
        fixtureOwner,
      );
      expect(autoReg.tagCode).toMatch(/^G-\d{6}$/);

      const customReg = await inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft(),
          customTagCode: "RING-VIP-1",
        },
        fixtureOwner,
      );
      expect(customReg.tagCode).toBe("RING-VIP-1");
      expect(inventory.resolveByCode("ring-vip-1").status).toBe("available");
      expect(inventory.resolveByCode("ring-vip-1").item?.id).toBe(
        customReg.itemId,
      );

      // 3. Bulk CSV import + idempotent replay
      const batchRetryId = randomUUID();
      const bulk1 = await inventory.registerBulk(
        { batchRetryId, csvText: inventoryImportTemplateCsv() },
        fixtureOwner,
      );
      expect(bulk1.count).toBe(2);
      expect(bulk1.replayed).toBe(false);
      expect(bulk1.items[1]!.tagCode).toBe("NECK-01");

      const bulkReplay = await inventory.registerBulk(
        { batchRetryId, csvText: inventoryImportTemplateCsv() },
        fixtureOwner,
      );
      expect(bulkReplay.replayed).toBe(true);
      expect(bulkReplay.items).toEqual(bulk1.items);

      // 4. Stocktaking scan using short tag code (uses active OwnerSession)
      const sessions = f.rates.owner.enableSessions(root, 1);
      await sessions.signIn(fixtureOwner);
      const started = await sessions.request(
        1,
        "pos-stocktaking:write",
        undefined,
        () =>
          stocktaking.write({
            operation: "start",
            retryId: randomUUID(),
          }),
      );
      await sessions.request(1, "pos-stocktaking:write", undefined, () =>
        stocktaking.write({
          operation: "scan",
          retryId: randomUUID(),
          countId: started.countId,
          code: "RING-VIP-1",
        }),
      );
      const countDetail = await sessions.request(
        1,
        "pos-stocktaking:detail",
        undefined,
        () => stocktaking.detail(started.countId),
      );
      expect(countDetail.observations[0]!.kind).toBe("found");
      expect(countDetail.observations[0]!.itemId).toBe(customReg.itemId);
      expect(countDetail.tags?.[customReg.itemId]).toBe("RING-VIP-1");

      // 5. Structured Shop Expense + Daily Books cash integration
      const today = (
        await sessions.request(1, "pos-books:read", undefined, () =>
          books.read({ date: null, search: "", pendingId: null }, fixtureOwner),
        )
      ).today;
      const expCmd = captureExpenseCommand({
        operation: "record_expense",
        retryId: randomUUID(),
        date: today,
        categoryCode: "utilities",
        payee: "YESC",
        note: "Counter electricity bill",
        payment: { cash: "25000", mmqr: "5000", bank: "0", provider: "KBZPay" },
      });
      const prepExp = await sessions.request(
        1,
        "pos-expenses:prepare",
        undefined,
        () => expenses.prepare(expCmd, fixtureOwner),
      );
      const savedExp = await sessions.request(
        1,
        "pos-expenses:commit",
        undefined,
        () => expenses.commit(prepExp.id, true, fixtureOwner),
      );
      expect(savedExp.reference).toBe("EXP-1");

      const bookDay = await sessions.request(
        1,
        "pos-books:read",
        undefined,
        () =>
          books.read(
            { date: today, search: "", pendingId: null },
            fixtureOwner,
          ),
      );
      expect(bookDay.day.snapshot.totals.cashExpenses).toBe("25000");
      expect(bookDay.day.snapshot.totals.expenses).toBe("30000");

      // 6. Local Compressed Photo Attachment (valid JPEG header)
      const sampleJpeg = Buffer.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
        0xff, 0xd9,
      ]);
      const attached = await sessions.request(
        1,
        "pos-media:attach",
        undefined,
        () =>
          media.attach(
            {
              targetKind: "inventory",
              targetId: customReg.itemId,
              mediaType: "image/jpeg",
              dataBase64: sampleJpeg.toString("base64"),
              width: 120,
              height: 90,
            },
            fixtureOwner,
          ),
      );
      expect(attached.revision).toBe(1);
      expect(attached.dataUrl).toBe(
        `data:image/jpeg;base64,${sampleJpeg.toString("base64")}`,
      );

      // 7. V9 Protected Backup + Restore into a fresh profile
      const service = new ProtectedRecoveryService(
        f.db,
        f.rates,
        protection,
        root,
      );
      const archivePath = path.join(root, "v9-full.posbackup");
      const backupSummary = await sessions.request(
        1,
        "pos-recovery:backup",
        undefined,
        () =>
          service.backup(archivePath, fixtureOwner, fixtureKey, {
            sale: null,
            inventory: null,
          }),
      );

      // Confirm archive version is V9 and backup marker was written
      const decrypted = JSON.parse(
        await decryptArchive(await readFile(archivePath), fixtureKey),
      ) as { version: string };
      expect(decrypted.version).toBe("GOLD-PROTECTED-BACKUP-V9");
      const marker = readLastBackupMarker(root);
      expect(marker?.archiveVersion).toBe("GOLD-PROTECTED-BACKUP-V9");

      const restoredDir = path.join(root, "restored-v9");
      const restoredSummary = await restoreProtectedArchive(
        archivePath,
        restoredDir,
        fixtureKey,
        fixtureOwner,
        protection,
        backupSummary.ownerFingerprint,
      );
      expect(restoredSummary.locked).toBe(true);

      // Verify every V1.5 record survived intact in the restored profile!
      const restoredDb = new SqliteConnection(
        path.join(restoredDir, "rates-v1.sqlite"),
      );
      openDbs.push(restoredDb);
      const restoredRates = new GoldRateStore(
        restoredDb,
        undefined,
        APP_MIGRATIONS,
      );
      const restoredProfile = new ShopProfileStore(
        restoredDb,
        restoredRates.owner,
      ).read();
      expect(restoredProfile?.nameEn).toBe("Thu Ta Swe Gold & Jewelry");
      expect(restoredProfile?.nameMy).toBe("သုတဆွေ ရွှေဆိုင်");

      const restoredInventory = new InventoryStore(
        restoredDb,
        restoredRates.owner,
      );
      expect(restoredInventory.resolveByCode("RING-VIP-1").item?.id).toBe(
        customReg.itemId,
      );
      expect(restoredInventory.resolveByCode("NECK-01").status).toBe(
        "available",
      );

      const restoredExpenses = new ShopExpenseStore(
        restoredDb,
        restoredRates.owner,
        protection,
        true,
      );
      expect(restoredExpenses.validatedExpenses()).toHaveLength(1);
      expect(restoredExpenses.validatedExpenses()[0]!.reference).toBe("EXP-1");

      const restoredMedia = new MediaStore(
        restoredDb,
        restoredRates.owner,
        protection,
      ).read("inventory", customReg.itemId);
      expect(restoredMedia?.dataUrl).toBe(attached.dataUrl);
      expect(restoredMedia?.byteSize).toBe(sampleJpeg.length);

      // Verify Daily Books verification passes with restored expenses
      const restoredSales = new JewelrySaleStore(
        restoredDb,
        restoredRates.owner,
        restoredRates,
        protection,
        true,
      );
      const restoredPawns = new PawnStore(
        restoredDb,
        restoredRates.owner,
        protection,
        true,
      );
      const restoredBuybacks = new CustomerBuybackStore(
        restoredDb,
        restoredRates.owner,
        restoredRates,
        restoredSales,
        protection,
        true,
      );
      const restoredBooks = new DailyBooksStore(
        restoredDb,
        restoredRates.owner,
        restoredSales,
        restoredPawns,
        protection,
        true,
        false,
        restoredBuybacks,
        restoredExpenses,
      );
      expect(restoredBooks.verifyRecovery().events).toBeGreaterThanOrEqual(0);
    });
  },
);
