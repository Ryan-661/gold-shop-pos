import {
  captureExchangeCommand,
  exchangeReview,
  exchangeLegs,
  exchangeFail,
  ExchangeError,
  type ExchangeCommand,
} from "../../src/core/gold/goldExchange.js";
import {
  saleFields,
  saleData,
  saleId,
  saleText,
  serializeSale,
} from "../../src/core/gold/jewelryCheckout.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import {
  instant,
  later,
  sameContent,
} from "../../src/core/gold/shopRateEvidence.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import type {
  PreparedExchange,
  SavedExchange,
  ExchangeRecovery,
  ExchangeWorkspace,
} from "../../src/services/goldExchange.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteTransaction,
} from "../storage/sqlite.js";
import type {
  JewelrySaleStore,
  SaleEvidenceProtection,
} from "../sales/store.js";
import type { CustomerBuybackStore } from "../buyback/store.js";
import { exchangeHash, preparedExchange, savedExchange } from "./evidence.js";
export class GoldExchangeStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly sales: JewelrySaleStore,
    readonly buybacks: CustomerBuybackStore,
    readonly protection: SaleEvidenceProtection,
    readonly lab: boolean,
    readonly restoredReadOnly = false,
  ) {}
  #enabled(tx: SqliteExecutor = this.db) {
    return this.owner.posting?.canPost(tx) ?? this.lab;
  }
  get enabled() {
    return this.#enabled();
  }
  #write() {
    if (!this.enabled) return exchangeFail("exchange_disabled");
  }
  #read() {
    if (!this.lab && !this.restoredReadOnly && !this.owner.posting?.canRead())
      return exchangeFail("exchange_disabled");
  }
  async #run<T>(
    op:
      | "write_exchange"
      | "read_exchanges"
      | "abandon_exchange"
      | "print_exchange",
    credential: string,
    work: (
      tx: SqliteTransaction,
      actor: Parameters<Parameters<LocalOwnerAuthority["run"]>[2]>[1],
      at: string,
    ) => T,
    final?: (v: T, at: string, tx: SqliteTransaction) => boolean,
  ): Promise<T> {
    try {
      return await this.owner.run(
        op,
        credential,
        work as (
          tx: SqliteTransaction,
          a: Parameters<typeof work>[1],
          at: string,
        ) => T extends PromiseLike<unknown> ? never : T,
        final,
      );
    } catch (e) {
      if (e instanceof ExchangeError || e instanceof AuthorizationDeniedError)
        throw e;
      if (e instanceof LocalOwnerFailure)
        return exchangeFail("authorization_denied");
      return exchangeFail("exchange_storage_unavailable");
    }
  }
  review(input: unknown) {
    this.#write();
    const d = saleFields(input, ["itemId", "pricing", "entry"]),
      s = this.sales.review({ itemId: d.itemId, pricing: d.pricing }),
      b = this.buybacks.review(d.entry);
    return exchangeReview(s, b, this.owner.now(this.owner.identity()));
  }
  #current(
    tx: SqliteExecutor,
    c: ExchangeCommand,
    at: string,
    savedId?: string,
  ) {
    if (
      myanmarRateDate(at) !== myanmarRateDate(c.review.atUtc) ||
      later(instant(c.review.atUtc), instant(at))
    )
      return exchangeFail("exchange_stale");
    try {
      this.sales.validateExchangeReview(tx, c.review.sale, at, savedId);
      this.buybacks.validateExchangeReview(tx, c.review.buyback, at);
    } catch {
      return exchangeFail("exchange_stale");
    }
  }
  validatedExchanges(tx: SqliteExecutor = this.db): readonly SavedExchange[] {
    const records = tx.all(
      "SELECT id FROM exchange_records ORDER BY at_utc DESC, id DESC",
    );
    if (records.length > 10000)
      return exchangeFail("exchange_storage_unavailable");
    return freezeInventory(
      records.map((row) => savedExchange(tx, this.protection, saleId(row.id))),
    );
  }
  verifyRecovery(tx: SqliteExecutor = this.db) {
    const sales = this.sales.validatedSales(tx),
      buybacks = this.buybacks.validatedBuybacks(tx);
    const records = tx.all("SELECT id FROM exchange_records ORDER BY rowid");
    if (records.length > 10000)
      return exchangeFail("exchange_storage_unavailable");
    for (const row of records) {
      const r = savedExchange(tx, this.protection, saleId(row.id));
      const a = sales.find((x) => x.sale.id === r.saleId),
        b = buybacks.find((b) => b.id === r.buybackId),
        legs = exchangeLegs(r.prepared.command);
      if (
        !a ||
        a.reversed ||
        !b ||
        !sameContent(a.sale.command, legs.sale) ||
        !sameContent(b.prepared.command, legs.buyback) ||
        later(
          instant(r.atUtc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      )
        return exchangeFail("exchange_storage_unavailable");
    }
    const pending = tx.all("SELECT id FROM exchange_pending");
    if (pending.length > 10000)
      return exchangeFail("exchange_storage_unavailable");
    let count = 0;
    for (const row of pending) {
      const p = preparedExchange(tx, this.protection, saleId(row.id)),
        r = tx.get("SELECT * FROM exchange_resolutions WHERE id=?", [p.id]);
      if (!r) {
        count++;
        continue;
      }
      if (
        r.actor_id !== p.actorId ||
        later(instant(p.preparedAtUtc), instant(r.at_utc)) ||
        later(
          instant(r.at_utc),
          instant(this.owner.identity(tx)?.clock_highwater),
        ) ||
        !(
          (r.operation === "abandoned" &&
            !records.some((x) => x.id === p.id)) ||
          (r.operation === "committed" && records.some((x) => x.id === p.id))
        )
      )
        return exchangeFail("exchange_storage_unavailable");
    }
    if (
      count > 1 ||
      tx.get("SELECT count(*) n FROM exchange_audit")?.n !==
        BigInt(records.length) ||
      tx.get("SELECT count(*) n FROM exchange_resolutions")?.n !==
        BigInt(pending.length - count)
    )
      return exchangeFail("exchange_storage_unavailable");
    return freezeInventory({
      count: records.length,
      pendingCount: count,
      lastId: (records.at(-1)?.id as string) ?? null,
    });
  }
  #recover(tx: SqliteExecutor, id: string, at: string): ExchangeRecovery {
    if (!tx.get("SELECT id FROM exchange_pending WHERE id=?", [id])) {
      const control = tx.get(
        "SELECT archive_id,locked FROM recovery_control WHERE singleton=1",
      );
      if (
        control?.archive_id !== null ||
        control.locked !== 0n ||
        tx.get("SELECT id FROM exchange_records WHERE id=?", [id]) ||
        tx.get("SELECT id FROM jewelry_sale_retries WHERE id=?", [id]) ||
        tx.get("SELECT id FROM buyback_pending WHERE id=?", [id])
      )
        return exchangeFail("exchange_storage_unavailable");
      return Object.freeze({ status: "not_prepared", id });
    }
    const p = preparedExchange(tx, this.protection, id),
      r = tx.get("SELECT operation FROM exchange_resolutions WHERE id=?", [id]);
    if (r?.operation === "committed")
      return {
        status: "committed",
        record: savedExchange(tx, this.protection, id),
      };
    if (r?.operation === "abandoned") return { status: "abandoned" };
    let available =
      this.#enabled(tx) &&
      tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
        ?.locked === 0n;
    try {
      this.#current(tx, p.command, at);
    } catch {
      available = false;
    }
    return freezeInventory({ status: "prepared", prepared: p, available });
  }
  async read(input: unknown, credential: string): Promise<ExchangeWorkspace> {
    this.#read();
    const captured = saleData(input) as Record<string, unknown>;
    const raw = saleFields(
        captured,
        Object.hasOwn(captured, "pendingId")
          ? ["search", "after", "pendingId"]
          : ["search", "after"],
      ),
      d = raw,
      pointer =
        d.pendingId === undefined || d.pendingId === null
          ? null
          : saleId(d.pendingId),
      search = d.search === "" ? "" : saleText(d.search, 160),
      after = d.after === null ? null : saleId(d.after);
    return this.#run(
      "read_exchanges",
      credential,
      (tx, _a, at) => {
        this.verifyRecovery(tx);
        const rows = tx
          .all("SELECT id FROM exchange_records ORDER BY rowid DESC")
          .map((r) => savedExchange(tx, this.protection, saleId(r.id)))
          .filter((r) =>
            serializeSale(r).toLowerCase().includes(search.toLowerCase()),
          );
        const start =
          after === null ? 0 : rows.findIndex((r) => r.id === after) + 1;
        if (after !== null && !start) return exchangeFail();
        const page = rows.slice(start, start + 50),
          pending = tx.get(
            "SELECT p.id FROM exchange_pending p LEFT JOIN exchange_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          );
        return freezeInventory({
          enabled: this.#enabled(tx),
          locked:
            tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
              ?.locked !== 0n,
          records: page,
          nextAfter: start + 50 < rows.length ? page.at(-1)!.id : null,
          pending:
            pending || pointer
              ? this.#recover(tx, pending ? saleId(pending.id) : pointer!, at)
              : null,
        });
      },
      () => false,
    );
  }
  async prepare(input: unknown, credential: string) {
    this.#write();
    const c = captureExchangeCommand(input);
    let replayed = false;
    return this.#run(
      "write_exchange",
      credential,
      (tx, a, at) => {
        this.verifyRecovery(tx);
        if (tx.get("SELECT id FROM exchange_pending WHERE id=?", [c.retryId])) {
          const p = preparedExchange(tx, this.protection, c.retryId);
          if (!sameContent(p.command, c))
            return exchangeFail("exchange_conflict");
          replayed = true;
          return p;
        }
        if (
          tx.get(
            "SELECT p.id FROM exchange_pending p LEFT JOIN exchange_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          )
        )
          return exchangeFail("exchange_conflict");
        if (
          (tx.get("SELECT count(*) n FROM exchange_pending")!.n as bigint) >=
          10000n
        )
          return exchangeFail("exchange_storage_unavailable");
        this.#current(tx, c, at);
        if (c.review.sale.item.branchId !== a.branchId) return exchangeFail();
        const p: PreparedExchange = freezeInventory({
          id: c.retryId,
          command: c,
          actorId: a.staffId,
          branchId: a.branchId,
          deviceId: a.deviceId,
          preparedAtUtc: at,
        });
        tx.run("INSERT INTO exchange_pending VALUES(?,?,?,?,?,?,?)", [
          p.id,
          p.actorId,
          p.branchId,
          p.deviceId,
          at,
          exchangeHash(c),
          this.protection.seal(serializeSale(p)),
        ]);
        return p;
      },
      (p, at, tx) => {
        if (!replayed) this.#current(tx, p.command, at);
        return !replayed;
      },
    );
  }
  async commit(input: unknown, reviewed: unknown, credential: string) {
    this.#write();
    const id = saleId(input);
    if (reviewed !== true) return exchangeFail();
    let replayed = false;
    let priorSource: import("../../src/services/customerBuyback.js").PreparedBuyback["linkedSale"] =
      null;
    return this.#run(
      "write_exchange",
      credential,
      (tx, a, at) => {
        this.verifyRecovery(tx);
        const status = this.#recover(tx, id, at);
        if (status.status === "committed") {
          replayed = true;
          return status.record;
        }
        if (status.status !== "prepared" || !status.available)
          return exchangeFail("exchange_stale");
        const p = status.prepared,
          legs = exchangeLegs(p.command);
        this.#current(tx, p.command, at);
        const b = this.buybacks.persistExchangeLeg(
            tx,
            legs.buyback,
            a,
            at,
            legs.binding,
          ),
          s = this.sales.persistExchangeLeg(tx, legs.sale, a, at, legs.binding);
        priorSource = b.prepared.linkedSale;
        const r: SavedExchange = freezeInventory({
          id,
          prepared: p,
          saleId: s.id,
          buybackId: b.id,
          saleReference: s.reference,
          buybackReference: b.reference,
          atUtc: at,
        });
        tx.run("INSERT INTO exchange_records VALUES(?,?,?,?,?)", [
          id,
          s.id,
          b.id,
          at,
          this.protection.seal(serializeSale(r)),
        ]);
        tx.run("INSERT INTO exchange_audit VALUES(?,?,?)", [
          id,
          a.staffId,
          exchangeHash(p.command),
        ]);
        tx.run("INSERT INTO exchange_resolutions VALUES(?,'committed',?,?)", [
          id,
          a.staffId,
          at,
        ]);
        return r;
      },
      (r, at, tx) => {
        if (!replayed) {
          this.#current(tx, r.prepared.command, at, r.saleId);
          this.buybacks.validateExchangeSource(
            tx,
            exchangeLegs(r.prepared.command).buyback,
            priorSource,
          );
        }
        return !replayed;
      },
    );
  }
  async recover(input: unknown, credential: string) {
    this.#read();
    const id = saleId(input);
    return this.#run(
      "read_exchanges",
      credential,
      (tx, _a, at) => {
        this.verifyRecovery(tx);
        return this.#recover(tx, id, at);
      },
      () => false,
    );
  }
  async abandon(input: unknown, credential: string) {
    this.#read();
    const id = saleId(input);
    return this.#run("abandon_exchange", credential, (tx, a, at) => {
      this.verifyRecovery(tx);
      preparedExchange(tx, this.protection, id);
      const r = tx.get(
        "SELECT operation FROM exchange_resolutions WHERE id=?",
        [id],
      );
      if (r?.operation === "committed")
        return exchangeFail("exchange_conflict");
      if (!r)
        tx.run("INSERT INTO exchange_resolutions VALUES(?,'abandoned',?,?)", [
          id,
          a.staffId,
          at,
        ]);
    });
  }
  async detail(input: unknown, credential: string, print = false) {
    this.#read();
    const id = saleId(input);
    return this.#run(
      print ? "print_exchange" : "read_exchanges",
      credential,
      (tx) => {
        this.verifyRecovery(tx);
        return savedExchange(tx, this.protection, id);
      },
      () => false,
    );
  }
}
