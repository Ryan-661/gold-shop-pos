import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import expensePolicy from "../../src/config/expense-categories.json";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay";
import {
  captureExpenseCommand,
  EXPENSE_POLICY_VERSION,
  type ExpenseCommand,
} from "../../src/core/operations/shopExpenses";
import { APP_MIGRATIONS } from "../appMigrations";
import { DailyBooksStore } from "../books/store";
import { CustomerBuybackStore } from "../buyback/store";
import { OwnerCorrectionsStore } from "../corrections/store";
import { PawnStore } from "../pawn/store";
import { OperationalPostingStore } from "../posting/store";
import { GoldRateStore } from "../rates/store";
import { decryptArchive, encryptArchive } from "../recovery/archive";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "../recovery/service";
import { SqliteConnection } from "../storage/sqlite";
import {
  fixtureKey,
  fixtureOwner,
  independentTestProtection,
  recoveryFixture,
} from "../testing/recovery-fixtures";
import { ShopExpenseStore } from "./store";

describe(
  "ShopExpenseStore, Migration 12, Daily Books, Corrections & V9 Recovery",
  { timeout: 30000 },
  () => {
    let dir: string;
    let f: Awaited<ReturnType<typeof recoveryFixture>>;
    let expenses: ShopExpenseStore;
    let pawns: PawnStore;
    let buybacks: CustomerBuybackStore;
    let books: DailyBooksStore;
    let corrections: OwnerCorrectionsStore;
    let recovery: ProtectedRecoveryService;
    const protection = independentTestProtection();

    beforeEach(async () => {
      dir = mkdtempSync(path.join(tmpdir(), "pos-expenses-store-"));
      f = await recoveryFixture(dir, protection);
      pawns = new PawnStore(f.db, f.rates.owner, protection, true);
      buybacks = new CustomerBuybackStore(
        f.db,
        f.rates.owner,
        f.rates,
        f.sales,
        protection,
        true,
      );
      expenses = new ShopExpenseStore(f.db, f.rates.owner, protection, true);
      books = new DailyBooksStore(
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
      corrections = new OwnerCorrectionsStore(
        f.db,
        f.rates.owner,
        f.sales,
        pawns,
        protection,
        true,
        false,
        expenses,
      );
      recovery = new ProtectedRecoveryService(f.db, f.rates, protection, dir);
    });

    afterEach(() => {
      f.db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    function today() {
      return myanmarRateDate(
        String(f.rates.owner.identity(f.db)!.clock_highwater),
      );
    }

    function makeCommand(
      overrides: Record<string, unknown> = {},
    ): ExpenseCommand {
      return captureExpenseCommand({
        policyVersion: EXPENSE_POLICY_VERSION,
        categoryPolicyVersion: expensePolicy.version,
        retryId: randomUUID(),
        date: today(),
        category: "utilities",
        payee: "TEST YESC ရန်ကုန်လျှပ်စစ်",
        description: "TEST December electricity voucher",
        totalMmk: "120000",
        payment: {
          cash: "120000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicVerified: false,
        },
        ...overrides,
      });
    }

    it("prepares, commits EXP-000001/EXP-000002 atomically, replays idempotently, blocks conflicts, and enforces immutability", async () => {
      const first = makeCommand();
      const prepared1 = await expenses.prepare(first, fixtureOwner);
      expect(prepared1.id).toBe(first.retryId);
      // Idempotent prepare retry returns identical prepared record
      expect(await expenses.prepare(first, fixtureOwner)).toEqual(prepared1);

      // Different concurrent pending expense is rejected while first is unresolved
      await expect(
        expenses.prepare(
          makeCommand({ description: "TEST concurrent conflict" }),
          fixtureOwner,
        ),
      ).rejects.toThrow("expense_conflict");

      // Commit requires reviewed === true
      await expect(
        expenses.commit(first.retryId, false, fixtureOwner),
      ).rejects.toThrow("invalid_expense");

      const saved1 = await expenses.commit(first.retryId, true, fixtureOwner);
      expect(saved1.reference).toBe("EXP-000001");
      expect(saved1.counter).toBe("1");
      // Idempotent commit replay returns same EXP-000001 without advancing sequence
      expect(await expenses.commit(first.retryId, true, fixtureOwner)).toEqual(
        saved1,
      );
      expect(expenses.verifyRecovery().nextCounter).toBe("2");

      // Prepare & abandon does not consume EXP-000002
      const abandonedCmd = makeCommand({
        category: "transport",
        payee: "TEST Taxi",
        description: "TEST Cancelled courier",
        totalMmk: "15000",
        payment: {
          cash: "15000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicVerified: false,
        },
      });
      await expenses.prepare(abandonedCmd, fixtureOwner);
      expect(
        await expenses.abandon(abandonedCmd.retryId, fixtureOwner),
      ).toEqual({
        abandoned: true,
      });
      expect(
        await expenses.recover(abandonedCmd.retryId, fixtureOwner),
      ).toEqual({ status: "abandoned" });

      // Next committed expense gets EXP-000002 with mixed Cash + MMQR
      const second = makeCommand({
        category: "packaging_supplies",
        payee: "TEST Velvet Box Co",
        description: "TEST Ring boxes",
        totalMmk: "200000",
        payment: {
          cash: "80000",
          mmqr: "120000",
          bank: "0",
          provider: "KBZPay",
          electronicVerified: true,
        },
      });
      await expenses.prepare(second, fixtureOwner);
      const saved2 = await expenses.commit(second.retryId, true, fixtureOwner);
      expect(saved2.reference).toBe("EXP-000002");

      // SQLite immutability triggers reject UPDATE and DELETE on committed expense tables
      expect(() =>
        f.db.run("UPDATE expense_records SET category='other' WHERE id=?", [
          saved1.id,
        ]),
      ).toThrow(/expense_history_immutable/);
      expect(() =>
        f.db.run("DELETE FROM expense_payments WHERE record_id=?", [saved1.id]),
      ).toThrow(/expense_history_immutable/);
      expect(() =>
        f.db.run("DELETE FROM expense_resolutions WHERE id=?", [first.retryId]),
      ).toThrow(/expense_history_immutable/);
    });

    it("enforces OperationalPostingStore financial gate when posting is disabled", async () => {
      const gatedDir = mkdtempSync(path.join(tmpdir(), "pos-expenses-gated-"));
      try {
        const gf = await recoveryFixture(gatedDir, protection);
        try {
          new OperationalPostingStore(gf.db, gf.rates.owner, protection, {
            namespace: "operational",
            profile: gatedDir,
            verifyArtifact: () => {
              throw new Error("unused_artifact_check");
            },
          });
          const gated = new ShopExpenseStore(
            gf.db,
            gf.rates.owner,
            protection,
            false,
          );
          expect(gated.enabled).toBe(false);

          // Non-financial read fails closed until profile is designated/readable
          await expect(
            gated.read(
              { search: "", category: "", pendingId: null },
              fixtureOwner,
            ),
          ).rejects.toThrow("expense_disabled");

          // Financial prepare fails closed while posting is disabled
          await expect(
            gated.prepare(makeCommand(), fixtureOwner),
          ).rejects.toThrow("expense_disabled");
        } finally {
          gf.db.close();
        }
      } finally {
        rmSync(gatedDir, { recursive: true, force: true });
      }
    });

    it("integrates with DailyBooksStore (cash deduction + stale close) and OwnerCorrectionsStore (annotations + all-cash reversal)", async () => {
      const d = today();
      // Open Daily Books with 500,000 MMK
      const initialBook = await books.read(
        { date: d, search: "", pendingId: null },
        fixtureOwner,
      );
      const openId = randomUUID();
      await books.prepare(
        {
          retryId: openId,
          date: d,
          operation: "open",
          amount: "500000",
          reason: "TEST morning float",
          expectedBasis: initialBook.day.snapshot.basis,
          expectedRevision: initialBook.day.snapshot.revision,
        },
        fixtureOwner,
      );
      await books.commit(openId, true, fixtureOwner);

      // Commit cash expense EXP-000001 (120,000 MMK) and mixed expense EXP-000002 (50,000 cash + 30,000 MMQR)
      const cashCmd = makeCommand();
      await expenses.prepare(cashCmd, fixtureOwner);
      const savedCash = await expenses.commit(
        cashCmd.retryId,
        true,
        fixtureOwner,
      );

      const mixedCmd = makeCommand({
        category: "rent_maintenance",
        payee: "TEST AC Technician",
        description: "TEST Shop AC servicing",
        totalMmk: "80000",
        payment: {
          cash: "50000",
          mmqr: "30000",
          bank: "0",
          provider: "KBZPay",
          electronicVerified: true,
        },
      });
      await expenses.prepare(mixedCmd, fixtureOwner);
      const savedMixed = await expenses.commit(
        mixedCmd.retryId,
        true,
        fixtureOwner,
      );

      // Daily Books expected cash = 500,000 - 120,000 - 50,000 = 330,000; mmqrOut = 30,000
      const afterExpensesBook = await books.read(
        { date: d, search: "", pendingId: null },
        fixtureOwner,
      );
      expect(afterExpensesBook.day.snapshot.expected).toBe("330000");
      expect(afterExpensesBook.day.snapshot.totals.cashExpensePayouts).toBe(
        "170000",
      );
      expect(afterExpensesBook.day.snapshot.totals.expensePayouts).toBe(
        "200000",
      );
      expect(afterExpensesBook.day.snapshot.totals.mmqrOut).toBe("30000");

      // Close the day at 330,000 MMK
      const closeId = randomUUID();
      await books.prepare(
        {
          retryId: closeId,
          date: d,
          operation: "close",
          amount: "330000",
          reason: "TEST evening count",
          expectedBasis: afterExpensesBook.day.snapshot.basis,
          expectedRevision: afterExpensesBook.day.snapshot.revision,
        },
        fixtureOwner,
      );
      await books.commit(closeId, true, fixtureOwner);
      expect(
        (
          await books.read(
            { date: d, search: "", pendingId: null },
            fixtureOwner,
          )
        ).day.closeStale,
      ).toBe(false);

      // Descriptive correction on EXP-000001 payee
      const corrWs1 = await corrections.read(
        { kind: "expense", reference: savedCash.reference, pendingId: null },
        fixtureOwner,
      );
      const descId = randomUUID();
      await corrections.prepare(
        {
          retryId: descId,
          kind: "expense",
          targetId: savedCash.id,
          date: corrWs1.today,
          expectedBasis: corrWs1.basis,
          operation: "describe",
          reason: "TEST clarify township office",
          field: "customer_name",
          replacement: "TEST YESC Latha Office",
          sameCustomer: true,
          cashHandedOver: false,
          originalItemReceived: false,
        },
        fixtureOwner,
      );
      await corrections.commit(descId, true, fixtureOwner);

      // Mixed expense reversal is rejected
      const mixedWs = await corrections.read(
        { kind: "expense", reference: savedMixed.reference, pendingId: null },
        fixtureOwner,
      );
      await expect(
        corrections.prepare(
          {
            retryId: randomUUID(),
            kind: "expense",
            targetId: savedMixed.id,
            date: mixedWs.today,
            expectedBasis: mixedWs.basis,
            operation: "reverse",
            reason: "TEST mixed reversal blocked",
            field: null,
            replacement: null,
            sameCustomer: false,
            cashHandedOver: true,
            originalItemReceived: false,
          },
          fixtureOwner,
        ),
      ).rejects.toThrow("correction_unavailable");

      // All-cash expense EXP-000001 reversal restores 120,000 MMK to drawer and marks prior close stale
      const corrWs2 = await corrections.read(
        { kind: "expense", reference: savedCash.reference, pendingId: null },
        fixtureOwner,
      );
      const revId = randomUUID();
      await corrections.prepare(
        {
          retryId: revId,
          kind: "expense",
          targetId: savedCash.id,
          date: corrWs2.today,
          expectedBasis: corrWs2.basis,
          operation: "reverse",
          reason: "TEST vendor returned cash",
          field: null,
          replacement: null,
          sameCustomer: false,
          cashHandedOver: true,
          originalItemReceived: false,
        },
        fixtureOwner,
      );
      await corrections.commit(revId, true, fixtureOwner);

      const wsAfter = await expenses.read(
        { search: "Latha", category: "", pendingId: null },
        fixtureOwner,
      );
      expect(wsAfter.records).toHaveLength(1);
      expect(wsAfter.records[0]).toMatchObject({
        effectivePayee: "TEST YESC Latha Office",
        hasDescriptiveCorrection: true,
        reversed: true,
        refundMmk: "120000",
      });
      // Only EXP-000002 (80,000 MMK) remains active
      expect(wsAfter.activeTotalMmk).toBe("80000");

      const bookAfterReversal = await books.read(
        { date: d, search: "", pendingId: null },
        fixtureOwner,
      );
      expect(bookAfterReversal.day.snapshot.expected).toBe("450000");
      expect(bookAfterReversal.day.snapshot.totals.cashExpenseReversals).toBe(
        "120000",
      );
      expect(bookAfterReversal.day.closeStale).toBe(true);
    });

    it("upgrades a Migration 11 database with existing sale correction rows cleanly to Migration 12", async () => {
      const upgDir = mkdtempSync(path.join(tmpdir(), "pos-expenses-mig11-"));
      try {
        const m11 = await recoveryFixture(
          upgDir,
          protection,
          false,
          APP_MIGRATIONS.slice(0, 11),
        );
        try {
          const saleCmd = await m11.command();
          const savedSale = (
            await m11.sales.finalize(m11.sales.protect(saleCmd), fixtureOwner)
          ).sale;
          const m11Pawns = new PawnStore(
            m11.db,
            m11.rates.owner,
            protection,
            true,
          );
          const m11Corr = new OwnerCorrectionsStore(
            m11.db,
            m11.rates.owner,
            m11.sales,
            m11Pawns,
            protection,
            true,
          );
          const ws = await m11Corr.read(
            { kind: "sale", reference: savedSale.reference, pendingId: null },
            fixtureOwner,
          );
          const cid = randomUUID();
          await m11Corr.prepare(
            {
              retryId: cid,
              kind: "sale",
              targetId: savedSale.id,
              date: ws.today,
              expectedBasis: ws.basis,
              operation: "describe",
              reason: "TEST pre-M12 annotation",
              field: "customer_name",
              replacement: "TEST Updated Customer",
              sameCustomer: true,
              cashHandedOver: false,
              originalItemReceived: false,
            },
            fixtureOwner,
          );
          await m11Corr.commit(cid, true, fixtureOwner);

          // Apply full catalog through Migration 12 via GoldRateStore
          new GoldRateStore(m11.db, m11.clock, APP_MIGRATIONS);

          // Existing sale correction row and triggers survive intact
          expect(m11Corr.verifyRecovery().events).toBe(1);
          expect(() => m11.db.run("DELETE FROM correction_records")).toThrow(
            /correction_history_immutable/,
          );

          // And new expense records + expense corrections now work
          const upgExpenses = new ShopExpenseStore(
            m11.db,
            m11.rates.owner,
            protection,
            true,
          );
          expect(upgExpenses.verifyRecovery()).toMatchObject({
            count: 0,
            nextCounter: "1",
          });
        } finally {
          m11.db.close();
        }
      } finally {
        rmSync(upgDir, { recursive: true, force: true });
      }
    });

    it("exports GOLD-PROTECTED-BACKUP-V9, restores history + pending expense locked, reconciles continuity, and upgrades V8 archives", async () => {
      const first = makeCommand();
      await expenses.prepare(first, fixtureOwner);
      const saved = await expenses.commit(first.retryId, true, fixtureOwner);

      const pending = makeCommand({
        category: "staff_refreshments",
        payee: "TEST Tea Shop",
        description: "TEST Afternoon tea",
        totalMmk: "18000",
        payment: {
          cash: "18000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicVerified: false,
        },
      });
      await expenses.prepare(pending, fixtureOwner);

      const archive = path.join(dir, "v9.posbackup");
      await recovery.backup(archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const rawJson = JSON.parse(
        await decryptArchive(readFileSync(archive), fixtureKey),
      ) as {
        version: string;
        migrations: unknown[];
        data: Record<string, unknown>;
        summary: Record<string, unknown>;
      };
      expect(rawJson.version).toBe("GOLD-PROTECTED-BACKUP-V9");

      const target = path.join(dir, "restored");
      const targetProtection = independentTestProtection();
      const summary = await restoreProtectedArchive(
        archive,
        target,
        fixtureKey,
        fixtureOwner,
        targetProtection,
        recovery.status().ownerFingerprint,
      );
      expect(summary.locked).toBe(true);
      expect(summary.expenses).toMatchObject({
        count: 1,
        lastReference: "EXP-000001",
        nextCounter: "2",
        pendingCount: 1,
      });

      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      const db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
      try {
        const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS);
        const restoredExpenses = new ShopExpenseStore(
          db,
          rates.owner,
          targetProtection,
          true,
          true,
        );
        const targetRecovery = new ProtectedRecoveryService(
          db,
          rates,
          targetProtection,
          target,
        );

        expect(await restoredExpenses.detail(saved.id, fixtureOwner)).toEqual(
          saved,
        );
        await expect(
          restoredExpenses.commit(pending.retryId, true, fixtureOwner),
        ).rejects.toThrow("authorization_denied");

        // Missing expense continuity evidence is rejected
        const baseConfirm = {
          lastReference: summary.lastReference,
          lastAtUtc: summary.lastAtUtc,
          nextCounter: summary.nextCounter,
          complete: true,
          pendingReviewed: true,
        };
        await expect(
          targetRecovery.confirm(baseConfirm, fixtureOwner, {
            sale: null,
            inventory: null,
          }),
        ).rejects.toThrow("recovery_continuity_required");

        await targetRecovery.confirm(
          {
            ...baseConfirm,
            expenseCount: "1",
            expenseLastReference: summary.expenses!.lastReference,
            expenseLastAtUtc: summary.expenses!.lastAtUtc,
            expenseNextCounter: "2",
          },
          fixtureOwner,
          { sale: null, inventory: null },
        );

        const resumed = await restoredExpenses.commit(
          pending.retryId,
          true,
          fixtureOwner,
        );
        expect(resumed.reference).toBe("EXP-000002");
        expect(restoredExpenses.verifyRecovery().nextCounter).toBe("3");
        verifyRecoveryDatabase(db, targetProtection);
      } finally {
        db.close();
      }

      // Legacy GOLD-PROTECTED-BACKUP-V8 archive restores cleanly and upgrades target to Migration 12
      const legacyV8 = structuredClone(rawJson);
      legacyV8.version = "GOLD-PROTECTED-BACKUP-V8";
      legacyV8.migrations = legacyV8.migrations.slice(0, 11);
      delete legacyV8.summary.expenses;
      for (const k of Object.keys(legacyV8.data)) {
        if (k.startsWith("expense_")) delete legacyV8.data[k];
      }
      const v8Path = path.join(dir, "legacy-v8.posbackup");
      writeFileSync(
        v8Path,
        await encryptArchive(JSON.stringify(legacyV8), fixtureKey),
      );
      const v8Summary = await restoreProtectedArchive(
        v8Path,
        path.join(dir, "restored-v8"),
        fixtureKey,
        fixtureOwner,
        independentTestProtection(),
        recovery.status().ownerFingerprint,
      );
      expect(v8Summary.expenses).toMatchObject({
        count: 0,
        nextCounter: "1",
        pendingCount: 0,
      });
    });
  },
);
