import type { CustomerBuybackStore } from "../buyback/store.js";
import type { ShopExpenseStore } from "../expenses/store.js";
import { readLastBackupMarker } from "../recovery/backupMarker.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import {
  buildOperationsInspection,
  captureOperationsInspectRequest,
  OperationsDeskError,
  operationsFail,
  summarizePhysicalGoldPool,
  type OperationsInspection,
} from "../../src/core/operations/operationsDesk.js";
import type {
  OperationsRateReadinessSlot,
  OperationsReadiness,
} from "../../src/services/operationsDesk.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type { DailyBooksStore } from "../books/store.js";
import type { OwnerCorrectionsStore } from "../corrections/store.js";
import type { InventoryStore } from "../inventory/store.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { PawnStore } from "../pawn/store.js";
import type { OperationalPostingStore } from "../posting/store.js";
import type { GoldRateStore } from "../rates/store.js";
import type { JewelrySaleStore } from "../sales/store.js";
import type { SqliteConnection } from "../storage/sqlite.js";

export class OperationsDeskStore {
  constructor(
    readonly connection: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly rates: GoldRateStore,
    readonly inventory: InventoryStore,
    readonly sales: JewelrySaleStore,
    readonly pawns: PawnStore,
    readonly books: DailyBooksStore,
    readonly corrections: OwnerCorrectionsStore,
    readonly posting: OperationalPostingStore | undefined,
    readonly lab: boolean,
    readonly restoredReadOnly = false,
    readonly buybacks?: CustomerBuybackStore,
    readonly expenses?: ShopExpenseStore,
    readonly profileDir?: string,
  ) {}

  #readable() {
    if (!this.lab && !this.restoredReadOnly && !this.owner.posting?.canRead())
      return operationsFail("operations_unavailable");
  }

  /**
   * Unauthenticated morning readiness snapshot.
   * Exposes rate confirmation status, posting/recovery state, and aggregate shop-owned physical stock only.
   */
  readiness(): OperationsReadiness {
    try {
      return this.connection.transaction((tx) => {
        const board = this.rates.readBoard(tx);
        const shopItems = this.inventory.availableItems(tx);
        const shopOwnedStock = summarizePhysicalGoldPool(shopItems);
        const recoveryLocked =
          tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
            ?.locked !== 0n;
        const postingStatus = this.posting?.status(tx);
        const canInspectProtected =
          this.lab ||
          this.restoredReadOnly ||
          Boolean(this.owner.posting?.canRead(tx));
        const rates: OperationsRateReadinessSlot[] = board.rates.map(
          (entry) => ({
            purityGradeId: entry.purityGradeId,
            purpose: entry.purpose,
            validToday: entry.valid,
            mmkPerKyattha: entry.current
              ? entry.current.quote.mmkPerKyattha
              : null,
            confirmedRateDate: entry.confirmation
              ? entry.confirmation.rateDate
              : null,
          }),
        );
        const backupMarker = this.profileDir
          ? readLastBackupMarker(this.profileDir)
          : null;
        return freezeInventory({
          today: board.rateDate,
          enrolled: board.enrolled,
          clockBlocked: board.clockBlocked,
          postingPurpose:
            postingStatus?.purpose ?? (this.lab ? "synthetic" : "unclassified"),
          postingActive: Boolean(postingStatus?.effective ?? this.lab),
          postingBlockedReason: postingStatus
            ? postingStatus.blocked
            : this.lab
              ? null
              : "disabled",
          canInspectProtected,
          recoveryLocked,
          confirmedRateCount: rates.filter((slot) => slot.validToday).length,
          rates,
          shopOwnedStock,
          ...(this.profileDir
            ? {
                lastBackupAtUtc: backupMarker?.atUtc ?? null,
                lastBackupDate: backupMarker?.date ?? null,
                backedUpToday: backupMarker?.date === board.rateDate,
              }
            : {}),
        });
      });
    } catch (error) {
      if (error instanceof OperationsDeskError) throw error;
      return operationsFail("operations_storage_unavailable");
    }
  }

  /**
   * Owner-authenticated cross-store read-only inspection for Dashboard metrics,
   * Customer Directory/History, Payment Channels, and Reconciled Shop Reports.
   */
  async inspect(
    input: unknown,
    passphrase: string,
  ): Promise<OperationsInspection> {
    this.#readable();
    const request = captureOperationsInspectRequest(input);
    try {
      return await this.owner.run(
        "read_operations_desk",
        passphrase,
        (tx, _actor, at) => {
          if (
            !this.lab &&
            !this.restoredReadOnly &&
            !this.owner.posting?.canRead(tx)
          )
            return operationsFail("operations_unavailable");
          const today = myanmarRateDate(at);
          const selectedDate = request.date ?? today;
          this.corrections.verifyRecovery(tx);
          const shopItems = this.inventory.availableItems(tx);
          const sales = this.sales.validatedSales(tx);
          const pawns = this.pawns.validatedPawns(tx, today, true);
          const bookDates =
            selectedDate === today ? [today] : [today, selectedDate];
          const summaries = this.books.daySummaries(tx, bookDates, today);
          const todayBook = summaries[0]!;
          const selectedBook = summaries[selectedDate === today ? 0 : 1]!;
          const postingEnabled = this.owner.posting
            ? this.owner.posting.canPost(tx)
            : this.lab;
          const recoveryLocked =
            tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
              ?.locked !== 0n;
          return buildOperationsInspection({
            today,
            postingEnabled,
            recoveryLocked,
            shopItems,
            buybacks: this.buybacks?.validatedBuybacks(tx) ?? [],
            expenses: this.expenses?.validatedExpenses(tx) ?? [],
            sales,
            pawns,
            todayBook,
            selectedBook,
            request,
          });
        },
        () => false,
      );
    } catch (error) {
      if (error instanceof OperationsDeskError) throw error;
      if (error instanceof AuthorizationDeniedError)
        return operationsFail("authorization_denied");
      if (error instanceof LocalOwnerFailure)
        return operationsFail(
          error.code === "clock_blocked"
            ? "operations_clock_blocked"
            : "authorization_denied",
        );
      return operationsFail("operations_storage_unavailable");
    }
  }
}
