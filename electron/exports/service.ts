import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { dialog, type BrowserWindow } from "electron";
import { bookDate, bookFields } from "../../src/core/operations/dailyBooks.js";
import {
  serializeCsv,
  type CsvCell,
} from "../../src/core/operations/csvExport.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { formatExactPreviewValue } from "../../src/app/jewelryPreviewModel.js";
import { buildOperationsInspection } from "../../src/core/operations/operationsDesk.js";
import type {
  CsvExportDataset,
  CsvExportErrorCode,
  CsvExportOutcome,
  CsvExportRequest,
} from "../../src/services/csvExport.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type { DailyBooksStore } from "../books/store.js";
import type { CustomerBuybackStore } from "../buyback/store.js";
import type { OwnerCorrectionsStore } from "../corrections/store.js";
import type { GoldExchangeStore } from "../exchange/store.js";
import type { ShopExpenseStore } from "../expenses/store.js";
import type { InventoryStore } from "../inventory/store.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { PawnStore } from "../pawn/store.js";
import type { JewelrySaleStore } from "../sales/store.js";
import type { SqliteExecutor } from "../storage/sqlite.js";
import type { InventoryRegistration } from "../../src/core/gold/inventoryRegistration.js";

const DATASETS: ReadonlySet<string> = new Set<CsvExportDataset>([
  "inventory",
  "sales",
  "pawns",
  "buybacks",
  "exchanges",
  "daily_books",
  "customers",
  "expenses",
]);

export class CsvExportError extends Error {
  constructor(readonly code: CsvExportErrorCode = "invalid_export_request") {
    super(code);
  }
}

export function captureCsvExportRequest(input: unknown): CsvExportRequest {
  try {
    const raw = bookFields(input, ["dataset", "fromDate", "toDate"]);
    if (typeof raw.dataset !== "string" || !DATASETS.has(raw.dataset))
      throw new CsvExportError("invalid_export_request");
    const fromDate = raw.fromDate === null ? null : bookDate(raw.fromDate);
    const toDate = raw.toDate === null ? null : bookDate(raw.toDate);
    if (fromDate && toDate && fromDate > toDate)
      throw new CsvExportError("invalid_export_request");
    return Object.freeze({
      dataset: raw.dataset as CsvExportDataset,
      fromDate,
      toDate,
    });
  } catch (error) {
    if (error instanceof CsvExportError) throw error;
    throw new CsvExportError("invalid_export_request");
  }
}

function inDateRange(
  date: string,
  fromDate: string | null,
  toDate: string | null,
): boolean {
  if (fromDate && date < fromDate) return false;
  if (toDate && date > toDate) return false;
  return true;
}

function gramsCell(m: InventoryRegistration["measurements"]["gross"]): CsvCell {
  if (!m) return "";
  return { numeric: formatExactPreviewValue(m.conversion.exactValue) };
}

function num(v: string | number | bigint): CsvCell {
  return { numeric: String(v) };
}

export function isUnsafeExportPath(
  targetPath: string,
  profileDir: string,
): boolean {
  const normalizedTarget = resolve(targetPath).toLowerCase();
  const normalizedProfile = resolve(profileDir).toLowerCase();
  const sep =
    normalizedProfile.endsWith("\\") || normalizedProfile.endsWith("/")
      ? ""
      : "\\";
  if (
    normalizedTarget === normalizedProfile ||
    normalizedTarget.startsWith(normalizedProfile + sep) ||
    normalizedTarget.startsWith(normalizedProfile + "/")
  ) {
    return true;
  }
  if (
    /\.(sqlite|sqlite-wal|sqlite-shm|posbackup|db|exe|cmd|bat)$/i.test(
      normalizedTarget,
    )
  ) {
    return true;
  }
  return false;
}

export function writeFileAtomically(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmpPath, content, "utf8");
    renameSync(tmpPath, targetPath);
  } finally {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

export class CsvExportService {
  constructor(
    readonly owner: LocalOwnerAuthority,
    readonly profileDir: string,
    readonly inventory: InventoryStore,
    readonly sales: JewelrySaleStore,
    readonly pawns: PawnStore,
    readonly buybacks: CustomerBuybackStore,
    readonly exchanges: GoldExchangeStore,
    readonly books: DailyBooksStore,
    readonly corrections: OwnerCorrectionsStore,
    readonly expenses: ShopExpenseStore,
  ) {}

  #buildCsv(
    tx: SqliteExecutor,
    request: CsvExportRequest,
    today: string,
  ): { readonly csv: string; readonly rowCount: number } {
    if (request.dataset === "inventory") {
      const items = this.inventory.availableItems(tx);
      const tags = this.inventory.tagMap(tx);
      const headers = [
        "Tag Code",
        "Lookup Code",
        "Item ID",
        "Title",
        "Source",
        "Purity",
        "Gross (g)",
        "Stone (g)",
        "Net Gold (g)",
        "Location",
        "Registered At (UTC)",
        "Note",
      ];
      const rows: CsvCell[][] = items.map((item) => [
        tags[item.id] ?? "",
        item.lookupCode,
        item.id,
        item.draft.title,
        item.draft.source,
        item.purity?.displayCode ?? "",
        gramsCell(item.measurements.gross),
        gramsCell(item.measurements.stone),
        gramsCell(item.measurements.netGold),
        item.draft.location ?? "",
        item.registeredAtUtc,
        item.draft.note ?? "",
      ]);
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    if (request.dataset === "sales") {
      const sales = this.sales.validatedSales(tx);
      const headers = [
        "Sale Reference",
        "Sale Date",
        "At (UTC)",
        "Item Lookup Code",
        "Item Title",
        "Purity",
        "Net Gold (g)",
        "Customer Name",
        "Customer Phone",
        "Payable (MMK)",
        "Cash (MMK)",
        "MMQR (MMK)",
        "Bank (MMK)",
        "Exchange Offset (MMK)",
        "Reversed",
      ];
      const rows: CsvCell[][] = [];
      for (const entry of sales) {
        const date = myanmarRateDate(entry.sale.atUtc);
        if (!inDateRange(date, request.fromDate, request.toDate)) continue;
        const c = entry.sale.command;
        const saleItem = c.review.item;
        rows.push([
          entry.sale.reference,
          date,
          entry.sale.atUtc,
          saleItem.lookupCode,
          saleItem.draft.title,
          saleItem.purity?.displayCode ?? "",
          gramsCell(saleItem.measurements.netGold),
          c.customer.name,
          c.customer.phone ?? "",
          num(entry.sale.checkout.payable.numerator),
          num(c.payment.cash),
          num(c.payment.mmqr),
          num(c.payment.bank),
          num(c.exchange?.offset ?? "0"),
          entry.reversed ? "YES" : "NO",
        ]);
      }
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    if (request.dataset === "pawns") {
      const pawns = this.pawns.validatedPawns(tx, today, true);
      const headers = [
        "Pawn Reference",
        "Issue Date",
        "Due Date",
        "Status",
        "Customer Name",
        "Customer Phone",
        "Description",
        "Location",
        "Purity",
        "Original Principal (MMK)",
        "Current Principal (MMK)",
        "Interest Due (MMK)",
        "Collateral Returned At (UTC)",
      ];
      const rows: CsvCell[][] = [];
      for (const entry of pawns) {
        const contract = entry.state.contract;
        if (!inDateRange(contract.issueDate, request.fromDate, request.toDate))
          continue;
        rows.push([
          contract.reference,
          contract.issueDate,
          entry.state.dueDate,
          entry.assessment.status,
          contract.draft.customer.name,
          contract.draft.customer.phone ?? "",
          contract.draft.description,
          contract.draft.location,
          contract.draft.purityId ?? "",
          num(contract.draft.principal),
          num(entry.state.principal),
          num(entry.assessment.roundedInterest),
          entry.state.returnedAtUtc ?? "",
        ]);
      }
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    if (request.dataset === "buybacks") {
      const buybacks = this.buybacks.validatedBuybacks(tx);
      const headers = [
        "Buyback Reference",
        "Date",
        "At (UTC)",
        "Source",
        "Original Reference",
        "Seller Name",
        "Seller Phone",
        "Description",
        "Purity",
        "Net Gold (g)",
        "Final Payout (MMK)",
        "Cash (MMK)",
        "MMQR (MMK)",
        "Bank (MMK)",
      ];
      const rows: CsvCell[][] = [];
      for (const record of buybacks) {
        const date = myanmarRateDate(record.atUtc);
        if (!inDateRange(date, request.fromDate, request.toDate)) continue;
        const c = record.prepared.command;
        rows.push([
          record.reference,
          date,
          record.atUtc,
          c.review.entry.source,
          c.review.entry.originalReference ?? "",
          c.customer.name,
          c.customer.phone ?? "",
          c.review.entry.description,
          c.review.entry.purityId,
          gramsCell(c.review.measurements.netGold),
          num(c.review.calculation.payableMmk.numerator),
          num(c.payment.cash),
          num(c.payment.mmqr),
          num(c.payment.bank),
        ]);
      }
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    if (request.dataset === "exchanges") {
      const exchanges = this.exchanges.validatedExchanges(tx);
      const headers = [
        "Exchange ID",
        "Date",
        "At (UTC)",
        "Sale Reference",
        "Buyback Reference",
        "Direction",
        "Sale Total (MMK)",
        "Buyback Total (MMK)",
        "Offset (MMK)",
        "Customer Pays (MMK)",
        "Shop Pays (MMK)",
        "Cash (MMK)",
        "MMQR (MMK)",
        "Bank (MMK)",
      ];
      const rows: CsvCell[][] = [];
      for (const record of exchanges) {
        const date = myanmarRateDate(record.atUtc);
        if (!inDateRange(date, request.fromDate, request.toDate)) continue;
        const c = record.prepared.command;
        rows.push([
          record.id,
          date,
          record.atUtc,
          record.saleReference,
          record.buybackReference,
          c.review.amounts.direction,
          num(c.review.amounts.sale),
          num(c.review.amounts.buyback),
          num(c.review.amounts.offset),
          num(c.review.amounts.customerPays),
          num(c.review.amounts.shopPays),
          num(c.payment.cash),
          num(c.payment.mmqr),
          num(c.payment.bank),
        ]);
      }
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    if (request.dataset === "expenses") {
      const expenses = this.expenses.validatedExpenses(tx);
      const headers = [
        "Reference",
        "Date",
        "At (UTC)",
        "Category Code",
        "Category (EN)",
        "Category (MY)",
        "Payee",
        "Note",
        "Total (MMK)",
        "Cash (MMK)",
        "MMQR (MMK)",
        "Bank (MMK)",
        "Provider",
      ];
      const rows: CsvCell[][] = [];
      for (const exp of expenses) {
        if (!inDateRange(exp.date, request.fromDate, request.toDate)) continue;
        rows.push([
          exp.reference,
          exp.date,
          exp.atUtc,
          exp.command.categoryCode,
          exp.command.categoryLabelEn,
          exp.command.categoryLabelMy,
          exp.command.payee,
          exp.command.note,
          num(exp.command.totalMmk),
          num(exp.command.payment.cash),
          num(exp.command.payment.mmqr),
          num(exp.command.payment.bank),
          exp.command.payment.provider ?? "",
        ]);
      }
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    if (request.dataset === "daily_books") {
      const targetDate = request.fromDate ?? today;
      const summary = this.books.daySummaries(tx, [targetDate], today)[0]!;
      const headers = [
        "Date",
        "At (UTC)",
        "Type",
        "Reference",
        "Party",
        "Description",
        "Total (MMK)",
        "Cash (MMK)",
        "MMQR (MMK)",
        "Bank (MMK)",
      ];
      const rows: CsvCell[][] = [];
      for (const entry of summary.entries) {
        rows.push([
          targetDate,
          entry.atUtc,
          entry.kind,
          entry.reference,
          entry.customer,
          entry.item,
          num(entry.total),
          num(entry.cash),
          num(entry.mmqr),
          num(entry.bank),
        ]);
      }
      for (const ev of summary.events) {
        rows.push([
          targetDate,
          ev.atUtc,
          `book:${ev.command.operation}`,
          ev.id,
          ev.actorId,
          ev.command.reason,
          num(ev.command.amount),
          num(ev.command.amount),
          num(0),
          num(0),
        ]);
      }
      return { csv: serializeCsv(headers, rows), rowCount: rows.length };
    }

    // customers
    this.corrections.verifyRecovery(tx);
    const shopItems = this.inventory.availableItems(tx);
    const sales = this.sales.validatedSales(tx);
    const pawns = this.pawns.validatedPawns(tx, today, true);
    const buybacks = this.buybacks.validatedBuybacks(tx);
    const todayBook = this.books.daySummaries(tx, [today], today)[0]!;
    const inspection = buildOperationsInspection({
      today,
      postingEnabled: Boolean(this.owner.posting?.canPost(tx)),
      recoveryLocked: false,
      request: {
        date: today,
        customerSearch: "",
        customerId: null,
        customerOffset: 0,
        customerLimit: 200,
      },
      shopItems,
      buybacks,
      sales,
      pawns,
      todayBook,
      selectedBook: todayBook,
    });
    const allCustomers = [...inspection.customers];
    let offset = inspection.nextCustomerOffset;
    while (offset < inspection.matchingCustomerCount) {
      const nextPage = buildOperationsInspection({
        today,
        postingEnabled: false,
        recoveryLocked: false,
        request: {
          date: today,
          customerSearch: "",
          customerId: null,
          customerOffset: offset,
          customerLimit: 200,
        },
        shopItems,
        buybacks,
        sales,
        pawns,
        todayBook,
        selectedBook: todayBook,
      });
      if (nextPage.customers.length === 0) break;
      allCustomers.push(...nextPage.customers);
      offset = nextPage.nextCustomerOffset;
    }
    const headers = [
      "Customer ID",
      "Name",
      "Phone",
      "Address",
      "Active Sales",
      "Net Sales (MMK)",
      "Buybacks",
      "Buyback Total (MMK)",
      "Open Pawns",
      "Overdue Pawns",
      "Outstanding Principal (MMK)",
      "Latest Activity (UTC)",
    ];
    const rows = allCustomers.map((c) => [
      c.id,
      c.customer.name,
      c.customer.phone ?? "",
      c.customer.address,
      num(c.activeSaleCount),
      num(c.netSalesAppliedMmk),
      num(c.buybackCount),
      num(c.buybackTotalMmk),
      num(c.openPawnCount),
      num(c.overduePawnCount),
      num(c.outstandingPawnPrincipalMmk),
      c.latestActivityAtUtc,
    ]);
    return { csv: serializeCsv(headers, rows), rowCount: rows.length };
  }

  async exportCsv(
    window: BrowserWindow,
    input: unknown,
    credential: string,
    destinationOverride?: string,
  ): Promise<CsvExportOutcome> {
    const request = captureCsvExportRequest(input);
    let generated: {
      readonly csv: string;
      readonly rowCount: number;
      readonly today: string;
    };
    try {
      generated = await this.owner.run(
        "export_csv",
        credential,
        (tx, _actor, at) => {
          const today = myanmarRateDate(at);
          const built = this.#buildCsv(tx, request, today);
          return { ...built, today };
        },
        () => false,
      );
    } catch (error) {
      if (
        error instanceof CsvExportError ||
        error instanceof AuthorizationDeniedError
      )
        throw error;
      if (error instanceof LocalOwnerFailure)
        throw new CsvExportError("authorization_denied");
      throw new CsvExportError("export_storage_unavailable");
    }

    let filePath = destinationOverride ?? "";
    if (!destinationOverride) {
      const dateSuffix = request.fromDate ?? generated.today;
      const defaultName = `goldshop-${request.dataset}-${dateSuffix}.csv`;
      const result = await dialog.showSaveDialog(window, {
        title: "Export CSV",
        defaultPath: defaultName,
        filters: [{ name: "CSV (UTF-8)", extensions: ["csv"] }],
      });
      if (result.canceled || !result.filePath) {
        return Object.freeze({
          status: "cancelled" as const,
          rowCount: generated.rowCount,
          fileName: null,
        });
      }
      filePath = result.filePath;
    }

    if (isUnsafeExportPath(filePath, this.profileDir)) {
      throw new CsvExportError("export_unsafe_destination");
    }

    try {
      writeFileAtomically(filePath, generated.csv);
      return Object.freeze({
        status: "saved" as const,
        rowCount: generated.rowCount,
        fileName: basename(filePath),
      });
    } catch {
      throw new CsvExportError("export_storage_unavailable");
    }
  }
}
