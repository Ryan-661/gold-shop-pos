import { exchangeLegContext } from "../exchange/evidence.js";
import type { ExchangeBinding } from "../../src/core/gold/exchangeBinding.js";
import { exactDecimal } from "../../src/core/common.js";
import { createHash, randomUUID } from "node:crypto";
import {
  correctionRecords,
  verifyCorrectionContext,
} from "../corrections/evidence.js";
import type { CorrectionContext } from "../../src/core/operations/ownerCorrections.js";
import type { OperationsSaleInput } from "../../src/core/operations/operationsDesk.js";
import {
  captureInventoryRegistration,
  freezeInventory,
} from "../../src/core/gold/inventoryRegistration.js";
import {
  calculateSaleCheckout,
  captureSaleCommand,
  captureSalePricing,
  saleFail,
  saleFields,
  saleId,
  SaleError,
  serializeSale,
  validateSalePayment,
} from "../../src/core/gold/jewelryCheckout.js";
import type {
  SaleCommand,
  SaleReview,
} from "../../src/core/gold/jewelryCheckout.js";
import {
  sameContent,
  instant,
  later,
} from "../../src/core/gold/shopRateEvidence.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { formatDocumentReference } from "../../src/core/documentReference.js";
import type {
  SavedJewelrySale,
  SaleOutcome,
  SaleHistoryPage,
  SaleRecovery,
} from "../../src/services/jewelrySale.js";
import type { RatePurityId } from "../../src/services/goldRateManagement.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { GoldRateStore } from "../rates/store.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
  SqliteTransaction,
} from "../storage/sqlite.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import {
  bookMoney,
  type BookTransaction,
} from "../../src/core/operations/dailyBooks.js";
type Sync<T> = T extends PromiseLike<unknown> ? never : T;

export interface SaleEvidenceProtection {
  seal(text: string): Uint8Array;
  open(bytes: Uint8Array): string;
}
const digest = (command: SaleCommand) =>
  createHash("sha256").update(serializeSale(command)).digest("hex");
function readJson(text: string): unknown {
  if (typeof text !== "string" || Buffer.byteLength(text) > 65536)
    return saleFail("sale_storage_unavailable");
  return JSON.parse(text);
}

/** No caller profile/enable flag enters IPC. Normal profiles never construct an enabled store. */
export class JewelrySaleStore {
  constructor(
    readonly connection: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly rates: GoldRateStore,
    readonly protection: SaleEvidenceProtection,
    readonly developmentLab: boolean,
    readonly restoredReadOnly = false,
  ) {}
  get enabled() {
    return this.owner.posting?.canPost() ?? this.developmentLab;
  }
  #enabled() {
    if (!this.enabled) saleFail("sale_disabled");
  }
  #readable() {
    if (
      !this.developmentLab &&
      !this.restoredReadOnly &&
      !this.owner.posting?.canRead()
    )
      saleFail("sale_disabled");
  }
  #seal(value: unknown) {
    return this.protection.seal(serializeSale(value));
  }
  #open(value: unknown): unknown {
    if (!(value instanceof Uint8Array) || value.byteLength > 131072)
      return saleFail("sale_storage_unavailable");
    return readJson(this.protection.open(value));
  }
  #item(tx: SqliteExecutor, itemId: string) {
    const row = tx.get("SELECT evidence FROM inventory_items WHERE id=?", [
      itemId,
    ]);
    if (!row || typeof row.evidence !== "string")
      return saleFail("sale_unavailable");
    return captureInventoryRegistration(
      readJson(row.evidence) as ReturnType<typeof captureInventoryRegistration>,
    );
  }
  #available(tx: SqliteExecutor, itemId: string) {
    if (this.currentItemSale(tx, itemId)) return saleFail("sale_unavailable");
  }
  /** Original immutable sale plus a validated correction prefix; no timestamp-based selection. */
  correctionContext(
    tx: SqliteExecutor,
    id: string,
    through?: string,
  ): Extract<CorrectionContext, { kind: "sale" }> {
    const identity = this.owner.identity(tx),
      row = tx.get("SELECT * FROM jewelry_sales WHERE id=?", [id]);
    if (!identity || !row) return saleFail("sale_unavailable");
    const sale = this.#detail(
      tx,
      row,
      String(identity.owner_id),
      String(identity.branch_id),
      String(identity.device_id),
    );
    let context: Extract<CorrectionContext, { kind: "sale" }> = {
        kind: "sale",
        targetId: id,
        reference: sale.reference,
        revision: "0",
        lastCorrectionId: null,
        sale,
        reversed: false,
      },
      previous = sale.atUtc;
    for (const r of correctionRecords(tx, this.protection, "sale", id)) {
      if (through !== undefined && BigInt(context.revision) >= BigInt(through))
        break;
      if (later(instant(previous), instant(r.atUtc)))
        return saleFail("sale_storage_unavailable");
      verifyCorrectionContext(r, context);
      context = {
        ...context,
        revision: r.plan.revision,
        lastCorrectionId: r.id,
        reversed: context.reversed || r.plan.stockRestored,
      };
      previous = r.atUtc;
    }
    if (through !== undefined && context.revision !== through)
      return saleFail("sale_storage_unavailable");
    return freezeInventory(context);
  }
  currentItemSale(tx: SqliteExecutor, itemId: string) {
    const rows = tx.all(
      "SELECT * FROM jewelry_sales WHERE item_id=? ORDER BY length(counter),counter",
      [itemId],
    );
    let previous: ReturnType<JewelrySaleStore["correctionContext"]> | null =
      null;
    for (const row of rows) {
      if (previous) {
        const reversal = correctionRecords(
          tx,
          this.protection,
          "sale",
          previous.targetId,
        ).find((r) => r.plan.stockRestored);
        if (
          !previous.reversed ||
          !reversal ||
          later(instant(reversal.atUtc), instant(row.at_utc))
        )
          return saleFail("sale_storage_unavailable");
      }
      previous = this.correctionContext(tx, String(row.id));
    }
    return previous && !previous.reversed
      ? {
          id: previous.sale.id,
          reference: previous.sale.reference,
          at_utc: previous.sale.atUtc,
        }
      : undefined;
  }
  #sequence(tx: SqliteExecutor): bigint {
    const row = tx.get(
      "SELECT next_counter FROM jewelry_sale_sequence WHERE singleton=1",
    );
    const count = tx.get("SELECT count(*) AS n FROM jewelry_sales")?.n;
    if (
      !row ||
      typeof row.next_counter !== "string" ||
      !/^[1-9][0-9]{0,29}$/.test(row.next_counter) ||
      typeof count !== "bigint" ||
      count > 100000n
    )
      return saleFail("sale_storage_unavailable");
    const counter = BigInt(row.next_counter);
    // This implementation issues contiguous atomic counters. Missing history is never reconstructed.
    const highest = tx.get(
      "SELECT counter FROM jewelry_sales ORDER BY length(counter) DESC,counter DESC LIMIT 1",
    )?.counter;
    if (counter !== count + 1n || (count && highest !== count.toString()))
      return saleFail("sale_storage_unavailable");
    if (
      tx.get(
        "SELECT s.id FROM jewelry_sales s LEFT JOIN jewelry_sale_retries r ON r.sale_id=s.id LEFT JOIN jewelry_sale_audit a ON a.sale_id=s.id LEFT JOIN jewelry_sale_movements m ON m.sale_id=s.id LEFT JOIN jewelry_sale_payments p ON p.sale_id=s.id WHERE r.id IS NULL OR a.sale_id IS NULL OR m.item_id IS NULL OR p.sale_id IS NULL LIMIT 1",
      )
    )
      return saleFail("sale_storage_unavailable");
    return counter;
  }
  review(input: unknown): SaleReview {
    this.#enabled();
    this.owner.assertWritable();
    const data = saleFields(input, ["itemId", "pricing"]),
      itemId = saleId(data.itemId),
      pricing = captureSalePricing(data.pricing);
    return this.connection.transaction((tx) => {
      this.#available(tx, itemId);
      const item = this.#item(tx, itemId);
      const atUtc = this.owner.now(this.owner.identity(tx));
      if (!item.purity) return saleFail("sale_unavailable");
      const rate = this.#rate(tx, item.purity.id as RatePurityId, atUtc);
      return freezeInventory({
        item,
        rate,
        pricing,
        checkout: calculateSaleCheckout(item, rate, pricing, atUtc),
        atUtc,
      });
    });
  }
  protect(input: unknown): string {
    this.#enabled();
    this.owner.assertWritable();
    const command = captureSaleCommand(input);
    return Buffer.from(
      this.#seal({ version: "SALE-PENDING-V1", command }),
    ).toString("base64");
  }
  #command(envelope: unknown): SaleCommand {
    if (
      typeof envelope !== "string" ||
      envelope.length > 180000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope)
    )
      return saleFail();
    const data = saleFields(this.#open(Buffer.from(envelope, "base64")), [
      "version",
      "command",
    ]);
    if (data.version !== "SALE-PENDING-V1") return saleFail();
    return captureSaleCommand(data.command);
  }
  /** Trusted recovery only; never exposed as a renderer decryption API. */
  recoveryCommand(envelope: unknown): SaleCommand {
    return this.#command(envelope);
  }
  verifyRecovery() {
    return this.connection.transaction((tx) => {
      const identity = this.owner.identity(tx);
      if (!identity) return saleFail("sale_storage_unavailable");
      const next = this.#sequence(tx);
      const rows = tx.all(
        "SELECT * FROM jewelry_sales ORDER BY length(counter),counter",
      );
      for (const row of rows) {
        const sale = this.#detail(
          tx,
          row,
          String(identity.owner_id),
          String(identity.branch_id),
          String(identity.device_id),
        );
        if (
          !sameContent(
            sale.command.review.item,
            this.#item(tx, String(row.item_id)),
          )
        )
          return saleFail("sale_storage_unavailable");
        this.currentItemSale(tx, String(row.item_id));
      }
      for (const table of [
        "jewelry_sale_retries",
        "jewelry_sale_audit",
        "jewelry_sale_movements",
        "jewelry_sale_payments",
      ])
        if (
          tx.get(`SELECT count(*) AS n FROM ${table}`)?.n !==
          BigInt(rows.length)
        )
          return saleFail("sale_storage_unavailable");
      const last = rows.at(-1);
      return {
        nextCounter: next.toString(),
        sales: rows.length,
        lastReference: last ? String(last.reference) : null,
        lastAtUtc: last ? String(last.at_utc) : null,
      };
    });
  }
  /** Trusted transaction-scoped validated sales + corrections for Operations Desk v1. */
  validatedSales(
    tx: SqliteExecutor = this.connection,
  ): readonly OperationsSaleInput[] {
    this.#sequence(tx);
    if (!this.owner.identity(tx)) return saleFail("sale_storage_unavailable");
    const rows = tx.all(
      "SELECT id FROM jewelry_sales ORDER BY length(counter),counter",
    );
    return freezeInventory(
      rows.map((row) => {
        const id = saleId(row.id);
        const context = this.correctionContext(tx, id);
        return {
          sale: context.sale,
          reversed: context.reversed,
          corrections: correctionRecords(tx, this.protection, "sale", id),
        };
      }),
    );
  }
  /** Trusted transaction-scoped read model; never accepts renderer evidence. */
  bookTransactions(
    tx: SqliteExecutor = this.connection,
  ): readonly BookTransaction[] {
    this.#sequence(tx);
    const identity = this.owner.identity(tx);
    if (!identity) return saleFail("sale_storage_unavailable");
    const rows = tx.all("SELECT * FROM jewelry_sales ORDER BY counter");
    return rows.flatMap((row) => {
      const sale = this.#detail(
        tx,
        row,
        String(identity.owner_id),
        String(identity.branch_id),
        String(identity.device_id),
      );
      const p = sale.command.payment,
        cash = bookMoney(p.cash),
        mmqr = bookMoney(p.mmqr),
        bank = bookMoney(p.bank);
      const original: BookTransaction = freezeInventory({
        id: sale.id,
        recordId: sale.id,
        reference: sale.reference,
        atUtc: sale.atUtc,
        customer: sale.command.customer.name,
        item: sale.command.review.item.draft.title,
        kind: "sale" as const,
        cash,
        mmqr,
        bank,
        total: sale.command.exchange
          ? sale.checkout.payable.numerator
          : (BigInt(cash) + BigInt(mmqr) + BigInt(bank)).toString(),
        ...(sale.command.exchange
          ? {
              exchangeOffset: sale.command.exchange.offset,
              exchangeId: sale.command.exchange.id,
            }
          : {}),
        principal: "0",
        interest: "0",
      });
      this.correctionContext(tx, sale.id);
      return [
        original,
        ...correctionRecords(tx, this.protection, "sale", sale.id)
          .filter((r) => r.command.operation === "reverse")
          .map((r) =>
            freezeInventory({
              ...original,
              id: r.id,
              atUtc: r.atUtc,
              kind: "sale_refund" as const,
              cash: r.plan.refund,
              mmqr: "0",
              bank: "0",
              total: r.plan.refund,
            }),
          ),
      ];
    });
  }
  #detail(
    tx: SqliteExecutor,
    row: SqliteRow,
    actorId: string,
    branchId: string,
    deviceId: string,
  ): SavedJewelrySale {
    const raw = saleFields(this.#open(row.evidence), [
      "version",
      "id",
      "counter",
      "reference",
      "actorId",
      "branchId",
      "deviceId",
      "atUtc",
      "command",
      "checkout",
    ]);
    const context = exchangeLegContext(
      tx,
      this.protection,
      "sale",
      String(row.id),
    );
    const command = captureSaleCommand(raw.command, context?.binding),
      counter = raw.counter;
    if (
      typeof counter !== "string" ||
      !/^[1-9][0-9]{0,29}$/.test(counter) ||
      raw.version !== "JEWELRY-SALE-V1" ||
      raw.id !== row.id ||
      raw.reference !== row.reference ||
      raw.counter !== row.counter ||
      raw.reference !== formatDocumentReference("sale", BigInt(counter)) ||
      raw.branchId !== row.branch_id ||
      raw.branchId !== branchId ||
      raw.actorId !== actorId ||
      raw.deviceId !== deviceId ||
      raw.atUtc !== row.at_utc ||
      command.review.item.id !== row.item_id ||
      !sameContent(raw.checkout, command.review.checkout)
    )
      return saleFail("sale_storage_unavailable");
    instant(raw.atUtc);
    const retry = tx.get("SELECT * FROM jewelry_sale_retries WHERE sale_id=?", [
      row.id!,
    ]);
    const audit = tx.get("SELECT * FROM jewelry_sale_audit WHERE sale_id=?", [
      row.id!,
    ]);
    const movement = tx.get(
      "SELECT * FROM jewelry_sale_movements WHERE sale_id=?",
      [row.id!],
    );
    const payment = tx.get(
      "SELECT evidence FROM jewelry_sale_payments WHERE sale_id=?",
      [row.id!],
    );
    const hash = digest(command);
    if (
      (context && !sameContent(command, context.command)) ||
      !retry ||
      retry.id !== command.retryId ||
      retry.actor_id !== actorId ||
      retry.payload_hash !== hash ||
      !audit ||
      audit.retry_id !== command.retryId ||
      audit.actor_id !== actorId ||
      audit.branch_id !== branchId ||
      audit.device_id !== deviceId ||
      audit.at_utc !== raw.atUtc ||
      audit.payload_hash !== hash ||
      !movement ||
      movement.item_id !== row.item_id ||
      movement.operation !== "sale" ||
      !payment ||
      !sameContent(
        this.#open(payment.evidence),
        validateSalePayment(
          command.payment,
          command.review.checkout.payable,
          context ? exactDecimal(context.binding.offset) : undefined,
        ),
      )
    )
      return saleFail("sale_storage_unavailable");
    return freezeInventory({ ...raw, command } as unknown as SavedJewelrySale);
  }
  validateExchangeReview(
    tx: SqliteExecutor,
    review: SaleReview,
    at: string,
    savedId?: string,
  ) {
    return this.#current(tx, { review }, at, savedId);
  }
  #current(
    tx: SqliteExecutor,
    command: Pick<SaleCommand, "review">,
    at: string,
    savedId?: string,
  ) {
    this.#reviewDay(command, at);
    const item = this.#item(tx, command.review.item.id);
    if (savedId) {
      if (this.currentItemSale(tx, item.id)?.id !== savedId)
        return saleFail("sale_conflict");
    } else this.#available(tx, item.id);
    if (!sameContent(item, command.review.item) || !item.purity)
      return saleFail("sale_conflict");
    const rate = this.#rate(tx, item.purity.id as RatePurityId, at);
    if (
      !sameContent(rate.current, command.review.rate.current) ||
      !sameContent(
        calculateSaleCheckout(
          item,
          rate,
          command.review.pricing,
          command.review.atUtc,
        ),
        command.review.checkout,
      )
    )
      return saleFail("sale_rate_changed");
    return item;
  }
  #reviewDay(command: Pick<SaleCommand, "review">, at: string) {
    if (
      later(instant(command.review.atUtc), instant(at)) ||
      command.review.rate.confirmation!.rateDate !== myanmarRateDate(at)
    )
      return saleFail("sale_rate_changed");
  }
  #rate(tx: SqliteExecutor, purityGradeId: RatePurityId, at: string) {
    try {
      return this.rates.currentFor(
        tx,
        { purityGradeId, purpose: "SHOP_SELL" },
        at,
      );
    } catch {
      return saleFail("sale_rate_changed");
    }
  }
  #retry(
    tx: SqliteExecutor,
    command: SaleCommand,
    actor: AuthenticatedContext,
  ) {
    const existing = tx.get("SELECT * FROM jewelry_sale_retries WHERE id=?", [
      command.retryId,
    ]);
    if (!existing) return undefined;
    if (
      existing.actor_id !== actor.staffId ||
      existing.payload_hash !== digest(command)
    )
      return saleFail("sale_conflict");
    const row = tx.get("SELECT * FROM jewelry_sales WHERE id=?", [
      existing.sale_id!,
    ]);
    if (!row) return saleFail("sale_storage_unavailable");
    const sale = this.#detail(
      tx,
      row,
      actor.staffId,
      actor.branchId,
      actor.deviceId,
    );
    if (!sameContent(sale.command, command)) return saleFail("sale_conflict");
    return sale;
  }
  /** Authenticated observation only: no sale writes, allocation or current-rate substitution. */
  async recover(envelope: unknown, credential: string): Promise<SaleRecovery> {
    this.#readable();
    const command = this.#command(envelope);
    return this.#ownerRun<SaleRecovery>(
      "read_jewelry_sales",
      credential,
      (tx, actor) => {
        this.#sequence(tx);
        // Missing/contradictory record groups must not be interpreted as nonexecution.
        for (const row of tx.all("SELECT * FROM jewelry_sales"))
          this.#detail(tx, row, actor.staffId, actor.branchId, actor.deviceId);
        for (const table of [
          "jewelry_sale_retries",
          "jewelry_sale_audit",
          "jewelry_sale_movements",
          "jewelry_sale_payments",
        ])
          if (
            tx.get(`SELECT count(*) AS n FROM ${table}`)?.n !==
            tx.get("SELECT count(*) AS n FROM jewelry_sales")?.n
          )
            return saleFail("sale_storage_unavailable");
        const sale = this.#retry(tx, command, actor);
        if (sale) return freezeInventory({ status: "committed", sale });
        const item = this.#item(tx, command.review.item.id);
        if (
          item.branchId !== actor.branchId ||
          !sameContent(item, command.review.item)
        )
          return saleFail("sale_conflict");
        this.#available(tx, item.id);
        return freezeInventory({ status: "not_committed", command });
      },
      () => false,
    );
  }
  async finalize(envelope: unknown, credential: string): Promise<SaleOutcome> {
    this.#enabled();
    // Complete capture/decrypt precedes the asynchronous credential check.
    const command = this.#command(envelope);
    return this.#ownerRun(
      "finalize_jewelry_sale",
      credential,
      (tx, actor, at) => {
        this.#sequence(tx);
        const saleFromRetry = this.#retry(tx, command, actor);
        if (saleFromRetry) {
          return freezeInventory({
            scope: "committed_jewelry_sale" as const,
            replayed: true,
            sale: saleFromRetry,
          });
        }
        const sale = this.#persist(tx, command, actor, at);
        return freezeInventory({
          scope: "committed_jewelry_sale" as const,
          replayed: false,
          sale,
        });
      },
      (outcome, finished, tx) => {
        if (!outcome.replayed) {
          this.#reviewDay(command, finished);
          // The item's own new sale association is expected; source/rate/day still must match.
          const item = this.#item(tx, command.review.item.id);
          if (!sameContent(item, command.review.item) || !item.purity)
            return saleFail("sale_conflict");
          const rate = this.#rate(tx, item.purity.id as RatePurityId, finished);
          if (!sameContent(rate.current, command.review.rate.current))
            return saleFail("sale_rate_changed");
        }
        return !outcome.replayed;
      },
    );
  }
  /** Main-process transaction helper; the exchange coordinator owns authorization and joint commit. */
  persistExchangeLeg(
    tx: SqliteTransaction,
    input: unknown,
    actor: AuthenticatedContext,
    at: string,
    binding: ExchangeBinding,
  ) {
    return this.#persist(
      tx,
      captureSaleCommand(input, binding),
      actor,
      at,
      binding,
    );
  }
  #persist(
    tx: SqliteTransaction,
    command: SaleCommand,
    actor: AuthenticatedContext,
    at: string,
    binding?: ExchangeBinding,
  ): SavedJewelrySale {
    const counter = this.#sequence(tx),
      hash = digest(command);
    const item = this.#current(tx, command, at);
    if (counter > 100000n) return saleFail("sale_storage_unavailable");
    if (
      item.branchId !== actor.branchId ||
      command.review.rate.current?.quote.branchId !== actor.branchId
    )
      return saleFail("sale_conflict");
    const sale: SavedJewelrySale = freezeInventory({
      version: "JEWELRY-SALE-V1",
      id: randomUUID(),
      reference: formatDocumentReference("sale", counter),
      counter: counter.toString(),
      actorId: actor.staffId,
      branchId: actor.branchId,
      deviceId: actor.deviceId,
      atUtc: at,
      command,
      checkout: command.review.checkout,
    });
    tx.run(
      "UPDATE jewelry_sale_sequence SET next_counter=? WHERE singleton=1 AND next_counter=?",
      [(counter + 1n).toString(), counter.toString()],
    );
    tx.run("INSERT INTO jewelry_sales VALUES(?,?,?,?,?,?,?)", [
      sale.id,
      actor.branchId,
      item.id,
      sale.reference,
      sale.counter,
      at,
      this.#seal(sale),
    ]);
    tx.run("INSERT INTO jewelry_sale_movements VALUES(?,?,'sale')", [
      item.id,
      sale.id,
    ]);
    tx.run("INSERT INTO jewelry_sale_payments VALUES(?,?)", [
      sale.id,
      this.#seal(
        validateSalePayment(
          command.payment,
          sale.checkout.payable,
          binding ? exactDecimal(binding.offset) : undefined,
        ),
      ),
    ]);
    tx.run("INSERT INTO jewelry_sale_audit VALUES(?,?,?,?,?,?,?)", [
      sale.id,
      command.retryId,
      actor.staffId,
      actor.deviceId,
      actor.branchId,
      at,
      hash,
    ]);
    tx.run("INSERT INTO jewelry_sale_retries VALUES(?,?,?,?)", [
      command.retryId,
      sale.id,
      actor.staffId,
      hash,
    ]);
    return sale;
  }
  async #ownerRun<T>(
    operation:
      "finalize_jewelry_sale" | "read_jewelry_sales" | "print_jewelry_sale",
    credential: string,
    body: (
      tx: SqliteTransaction,
      actor: AuthenticatedContext,
      at: string,
    ) => Sync<T>,
    final?: (value: T, at: string, tx: SqliteTransaction) => boolean,
  ): Promise<T> {
    try {
      return await this.owner.run<T>(operation, credential, body, final);
    } catch (error) {
      if (
        error instanceof SaleError ||
        error instanceof AuthorizationDeniedError
      )
        throw error;
      if (error instanceof LocalOwnerFailure)
        return saleFail(
          error.code === "not_enrolled"
            ? "sale_not_enrolled"
            : "sale_clock_blocked",
        );
      return saleFail("sale_storage_unavailable");
    }
  }
  async detail(
    input: unknown,
    credential: string,
    print = false,
  ): Promise<SavedJewelrySale> {
    this.#readable();
    const id = saleId(input);
    return this.#ownerRun(
      print ? "print_jewelry_sale" : "read_jewelry_sales",
      credential,
      (tx, actor) => {
        this.#sequence(tx);
        const row = tx.get(
          "SELECT * FROM jewelry_sales WHERE id=? AND branch_id=?",
          [id, actor.branchId],
        );
        if (!row) return saleFail("sale_unavailable");
        return this.#detail(
          tx,
          row,
          actor.staffId,
          actor.branchId,
          actor.deviceId,
        );
      },
    );
  }
  async history(input: unknown, credential: string): Promise<SaleHistoryPage> {
    this.#readable();
    const d = saleFields(input, ["search", "after"]);
    if (
      typeof d.search !== "string" ||
      d.search.length > 160 ||
      d.search.includes("\0")
    )
      return saleFail();
    const search = d.search,
      after = d.after === null ? "" : saleId(d.after);
    return this.#ownerRun("read_jewelry_sales", credential, (tx, actor) => {
      this.#sequence(tx);
      const rows = tx.all(
        "SELECT * FROM jewelry_sales WHERE branch_id=? AND id>? ORDER BY id LIMIT 51",
        [actor.branchId, after],
      );
      const selected = rows
        .slice(0, 50)
        .map((row) =>
          this.#detail(tx, row, actor.staffId, actor.branchId, actor.deviceId),
        );
      return freezeInventory({
        items: selected.filter((sale) =>
          `${sale.reference} ${sale.command.customer.name} ${sale.command.customer.address} ${sale.command.review.item.draft.title}`
            .toLocaleLowerCase()
            .includes(search.toLocaleLowerCase()),
        ),
        nextAfter: rows.length > 50 ? selected.at(-1)!.id : null,
      });
    });
  }
}
