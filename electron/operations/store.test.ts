import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_MIGRATIONS } from "../appMigrations";
import { DailyBooksStore } from "../books/store";
import { OwnerCorrectionsStore } from "../corrections/store";
import { InventoryStore } from "../inventory/store";
import { PawnStore } from "../pawn/store";
import { OperationalPostingStore } from "../posting/store";
import {
  fixtureOwner,
  independentTestProtection,
  recoveryFixture,
} from "../testing/recovery-fixtures";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import { ywayToGrams } from "../../src/core/gold/weightConversion";
import { pawnFixtureCommand } from "../../src/core/pawn/desk.test-support";
import { OperationsDeskStore } from "./store";

describe(
  "OperationsDeskStore trusted SQLite projections",
  { timeout: 30000 },
  () => {
    let dir: string,
      f: Awaited<ReturnType<typeof recoveryFixture>>,
      inventory: InventoryStore,
      pawns: PawnStore,
      books: DailyBooksStore,
      corrections: OwnerCorrectionsStore,
      posting: OperationalPostingStore,
      operations: OperationsDeskStore;

    const protection = independentTestProtection();

    beforeEach(async () => {
      dir = mkdtempSync(path.join(tmpdir(), "pos-operations-test-"));
      f = await recoveryFixture(
        dir,
        protection,
        false,
        APP_MIGRATIONS,
        Date.parse("2026-01-15T04:00:00Z"),
      );
      posting = new OperationalPostingStore(f.db, f.rates.owner, protection, {
        namespace: "lab",
        profile: dir,
        verifyArtifact: () => {
          throw new Error("lab_no_artifact");
        },
      });
      inventory = new InventoryStore(f.db, f.rates.owner, (tx, id) =>
        f.sales.currentItemSale(tx, id),
      );
      pawns = new PawnStore(f.db, f.rates.owner, protection, true);
      books = new DailyBooksStore(
        f.db,
        f.rates.owner,
        f.sales,
        pawns,
        protection,
        true,
      );
      corrections = new OwnerCorrectionsStore(
        f.db,
        f.rates.owner,
        f.sales,
        pawns,
        protection,
        true,
      );
      operations = new OperationsDeskStore(
        f.db,
        f.rates.owner,
        f.rates,
        inventory,
        f.sales,
        pawns,
        books,
        corrections,
        posting,
        true,
      );
    });

    afterEach(() => {
      f.db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    it("serves unauthenticated morning readiness with zero customer/financial leakage and tracks stock sale & reversal", async () => {
      // Register one known-net piece (1 Pae 3 Yway = 11 Yway) and one gross-only stone piece (unknown net gold).
      await inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft({
            title: "15P Bangle",
            measurements: {
              gross: { unit: "gram", enteredText: "3.000" },
              stone: null,
              netGold: {
                unit: "traditional",
                components: { kyattha: "0", pae: "1", yway: "3" },
              },
            },
          }),
        },
        fixtureOwner,
      );
      await inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft({
            title: "Jade Ring (gross only)",
            measurements: {
              gross: { unit: "gram", enteredText: "5.250" },
              stone: null,
              netGold: null,
            },
          }),
        },
        fixtureOwner,
      );

      const beforeSale = operations.readiness();
      expect(Object.keys(beforeSale).sort()).toEqual([
        "canInspectProtected",
        "clockBlocked",
        "confirmedRateCount",
        "enrolled",
        "postingActive",
        "postingBlockedReason",
        "postingPurpose",
        "rates",
        "recoveryLocked",
        "shopOwnedStock",
        "today",
      ]);
      expect(beforeSale.enrolled).toBe(true);
      expect(beforeSale.confirmedRateCount).toBe(1);
      expect(beforeSale.shopOwnedStock).toMatchObject({
        ownership: "shop",
        itemCount: 2,
        knownNetGoldCount: 1,
        unknownNetGoldCount: 1,
        complete: false,
        knownNetGoldGrams: ywayToGrams("11"),
      });

      // Complete a sale of a newly registered 11-Yway ring and confirm only unsold items remain in shopOwnedStock.
      const saleCmd = await f.command();
      const saleOut = await f.sales.finalize(
        f.sales.protect(saleCmd),
        fixtureOwner,
      );
      const afterSale = operations.readiness();
      expect(afterSale.shopOwnedStock.itemCount).toBe(2);

      // Reverse that sale and confirm stock returns to shopOwnedStock (3 items, 22 Yway known net gold).
      const cw = await corrections.read(
        { kind: "sale", reference: saleOut.sale.id, pendingId: null },
        fixtureOwner,
      );
      const reverseCmd = {
        retryId: randomUUID(),
        kind: "sale" as const,
        targetId: saleOut.sale.id,
        date: cw.today,
        expectedBasis: cw.basis!,
        operation: "reverse" as const,
        reason: "Customer cancelled immediately",
        field: null,
        replacement: null,
        sameCustomer: false,
        cashHandedOver: true,
        originalItemReceived: true,
      };
      const prep = await corrections.prepare(reverseCmd, fixtureOwner);
      await corrections.commit(prep.id, true, fixtureOwner);

      const afterReversal = operations.readiness();
      expect(afterReversal.shopOwnedStock).toMatchObject({
        itemCount: 3,
        knownNetGoldCount: 2,
        unknownNetGoldCount: 1,
        complete: false,
        knownNetGoldGrams: ywayToGrams("22"),
      });
    });

    it("enforces owner passphrase, readable-profile gating, recovery-lock read safety, and cross-store reconciliation", async () => {
      // Non-lab, non-restored profile whose posting policy cannot read must reject inspect before scrypt.
      const disabledOps = new OperationsDeskStore(
        f.db,
        f.rates.owner,
        f.rates,
        inventory,
        f.sales,
        pawns,
        books,
        corrections,
        posting,
        false,
        false,
      );
      await expect(
        disabledOps.inspect(
          { date: null, customerSearch: "", customerId: null },
          fixtureOwner,
        ),
      ).rejects.toThrow("operations_unavailable");

      // Restored read-only profile remains inspectable with valid owner passphrase.
      const restoredOps = new OperationsDeskStore(
        f.db,
        f.rates.owner,
        f.rates,
        inventory,
        f.sales,
        pawns,
        books,
        corrections,
        posting,
        false,
        true,
      );
      const emptyRestored = await restoredOps.inspect(
        { date: null, customerSearch: "", customerId: null },
        fixtureOwner,
      );
      expect(emptyRestored.totalCustomerCount).toBe(0);

      // Wrong passphrase fails closed.
      await expect(
        operations.inspect(
          { date: null, customerSearch: "", customerId: null },
          "wrong-owner-passphrase",
        ),
      ).rejects.toThrow("authorization_denied");

      // Seed a completed sale, a descriptive customer correction, two pawn contracts (one held, one redeemed & returned), and Daily Books open + close + post-close cash_in.
      const saleCmd = await f.command();
      const saleOut = await f.sales.finalize(
        f.sales.protect(saleCmd),
        fixtureOwner,
      );

      const corrWorkspace = await corrections.read(
        { kind: "sale", reference: saleOut.sale.id, pendingId: null },
        fixtureOwner,
      );
      const describeCmd = {
        retryId: randomUUID(),
        kind: "sale" as const,
        targetId: saleOut.sale.id,
        date: corrWorkspace.today,
        expectedBasis: corrWorkspace.basis!,
        operation: "describe" as const,
        reason: "Corrected customer Burmese spelling",
        field: "customer_name" as const,
        replacement: "ဒေါ်မြမြ",
        sameCustomer: true,
        cashHandedOver: false,
        originalItemReceived: false,
      };
      const preparedCorr = await corrections.prepare(describeCmd, fixtureOwner);
      await corrections.commit(preparedCorr.id, true, fixtureOwner);

      // Pawn 1: held collateral for the same customer ("ဒေါ်မြမြ", address "စမ်းသပ် ရွာ", phone null), netGold 16 Yway.
      const today = operations.readiness().today;
      const pawnCreate1 = pawnFixtureCommand("create", 1, "0", "400000", {
        retryId: randomUUID(),
        contractId: randomUUID(),
        date: today,
        draft: {
          customer: { name: "ဒေါ်မြမြ", address: "စမ်းသပ် ရွာ", phone: null },
          description: "16P Gold Chain",
          location: "Pouch A1",
          purityId: "16-pae",
          principal: "400000",
          measurements: {
            gross: { unit: "gram" as const, enteredText: "5.000" },
            stone: null,
            netGold: {
              unit: "traditional" as const,
              components: { kyattha: "0", pae: "2", yway: "0" },
            },
          },
        },
      });
      const p1Prep = await pawns.prepare(pawnCreate1, fixtureOwner);
      await pawns.commit(p1Prep.id, true, fixtureOwner);

      // Pawn 2: redeemed & physically returned collateral for another customer (must be excluded from heldPawnCollateral).
      const pawnCreate2 = pawnFixtureCommand("create", 2, "0", "200000", {
        retryId: randomUUID(),
        contractId: randomUUID(),
        date: today,
        draft: {
          customer: {
            name: "ဦးအောင်",
            address: "မန္တလေး",
            phone: "0912345678",
          },
          description: "16P Pendant",
          location: "Pouch B2",
          purityId: "16-pae",
          principal: "200000",
          measurements: {
            gross: { unit: "gram" as const, enteredText: "4.000" },
            stone: null,
            netGold: {
              unit: "traditional" as const,
              components: { kyattha: "0", pae: "1", yway: "0" },
            },
          },
        },
      });
      const p2Prep = await pawns.prepare(pawnCreate2, fixtureOwner);
      await pawns.commit(p2Prep.id, true, fixtureOwner);
      const p2Detail = await pawns.detail(pawnCreate2.contractId, fixtureOwner);
      const payoff = (
        BigInt(p2Detail.state.principal) +
        BigInt(p2Detail.assessment.roundedInterest)
      ).toString();
      const redeemPrep = await pawns.prepare(
        pawnFixtureCommand("redeem", 3, p2Detail.state.revision, payoff, {
          retryId: randomUUID(),
          contractId: pawnCreate2.contractId,
          date: today,
        }),
        fixtureOwner,
      );
      await pawns.commit(redeemPrep.id, true, fixtureOwner);
      const p2AfterRedeem = await pawns.detail(
        pawnCreate2.contractId,
        fixtureOwner,
      );
      const returnPrep = await pawns.prepare(
        pawnFixtureCommand("return", 4, p2AfterRedeem.state.revision, "0", {
          retryId: randomUUID(),
          contractId: pawnCreate2.contractId,
          date: today,
        }),
        fixtureOwner,
      );
      await pawns.commit(returnPrep.id, true, fixtureOwner);

      // Open Daily Books with 1,000,000 MMK, close at expected cash, then add a 50,000 MMK cash_in so close becomes stale.
      let bw = await books.read(
        { date: null, search: "", pendingId: null },
        fixtureOwner,
      );
      const openBook = await books.prepare(
        {
          retryId: randomUUID(),
          date: bw.today,
          operation: "open",
          amount: "1000000",
          reason: "",
          expectedBasis: bw.day.snapshot.basis,
          expectedRevision: bw.day.snapshot.revision,
        },
        fixtureOwner,
      );
      await books.commit(openBook.id, true, fixtureOwner);

      bw = await books.read(
        { date: null, search: "", pendingId: null },
        fixtureOwner,
      );
      const closeBook = await books.prepare(
        {
          retryId: randomUUID(),
          date: bw.today,
          operation: "close",
          amount: bw.day.snapshot.expected!,
          reason: "Midday count",
          expectedBasis: bw.day.snapshot.basis,
          expectedRevision: bw.day.snapshot.revision,
        },
        fixtureOwner,
      );
      await books.commit(closeBook.id, true, fixtureOwner);

      bw = await books.read(
        { date: null, search: "", pendingId: null },
        fixtureOwner,
      );
      const cashInBook = await books.prepare(
        {
          retryId: randomUUID(),
          date: bw.today,
          operation: "cash_in",
          amount: "50000",
          reason: "Safe top-up",
          expectedBasis: bw.day.snapshot.basis,
          expectedRevision: bw.day.snapshot.revision,
        },
        fixtureOwner,
      );
      await books.commit(cashInBook.id, true, fixtureOwner);

      // Lock recovery_control and verify read-only inspection still succeeds without advancing clock_highwater.
      f.db.run("UPDATE recovery_control SET locked=1 WHERE singleton=1");
      const highwaterBefore = f.db.get(
        "SELECT clock_highwater FROM rate_identity WHERE singleton=1",
      )?.clock_highwater;

      // Search customer directory by ORIGINAL uncorrected Burmese name ("စမ်းသပ် ဝယ်သူ") and verify linking!
      const inspection = await operations.inspect(
        { date: null, customerSearch: "စမ်းသပ် ဝယ်သူ", customerId: null },
        fixtureOwner,
      );
      const highwaterAfter = f.db.get(
        "SELECT clock_highwater FROM rate_identity WHERE singleton=1",
      )?.clock_highwater;
      expect(highwaterAfter).toBe(highwaterBefore);
      expect(inspection.recoveryLocked).toBe(true);

      // Physical gold ownership separation: 0 shop stock left (the 1 registered ring was sold), 1 held pawn (2 Pae = 16 Yway; redeemed/returned Pawn 2 excluded!).
      expect(inspection.goldOwnership.shopOwnedStock.itemCount).toBe(0);
      expect(inspection.goldOwnership.heldPawnCollateral).toMatchObject({
        ownership: "customer",
        itemCount: 1,
        knownNetGoldCount: 1,
        unknownNetGoldCount: 0,
        complete: true,
        knownNetGoldGrams: ywayToGrams("16"),
      });

      // Customer directory linked both SALE-000001 (via corrected name ဒေါ်မြမြ) and PAWN-000001!
      expect(inspection.totalCustomerCount).toBe(2);
      expect(inspection.matchingCustomerCount).toBe(1);
      const matched = inspection.customers[0]!;
      expect(matched.customer.name).toBe("ဒေါ်မြမြ");
      expect(matched.activeSaleCount).toBe(1);
      expect(matched.openPawnCount).toBe(1);
      expect(matched.outstandingPawnPrincipalMmk).toBe("400000");
      expect(matched.annotationCount).toBe(1);

      // Fetch customer detail by opaque customerId and verify retained original customer name & correction annotation.
      const withDetail = await operations.inspect(
        { date: today, customerSearch: "", customerId: matched.id },
        fixtureOwner,
      );
      expect(withDetail.selectedCustomer?.sales[0]).toMatchObject({
        reference: "SALE-000001",
        effectiveCustomer: { name: "ဒေါ်မြမြ" },
        originalCustomer: { name: "စမ်းသပ် ဝယ်သူ" },
        hasDescriptiveCorrection: true,
      });
      expect(withDetail.selectedCustomer?.annotations).toHaveLength(1);
      expect(withDetail.selectedCustomer?.pawns[0]?.reference).toBe(
        "PAWN-000001",
      );

      // Verify Daily Books stale close detection and exact cash channel reconciliation.
      expect(withDetail.selectedDailyBook.openingCashMmk).toBe("1000000");
      expect(withDetail.selectedPaymentChannels.cash.manualInMmk).toBe("50000");
      expect(withDetail.selectedDailyBook.closeStale).toBe(true);
    });
  },
);
