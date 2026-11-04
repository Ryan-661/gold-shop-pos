import { exchangeLegContext } from "../exchange/evidence.js";
import type { ExchangeBinding } from "../../src/core/gold/exchangeBinding.js";
import { createHash, randomUUID } from "node:crypto";
import {
  calculateBuyback,
  captureBuybackCommand,
  captureBuybackEntry,
  buybackFail,
  BuybackError,
  type BuybackCommand,
} from "../../src/core/gold/customerBuyback.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import {
  saleId,
  saleFields,
  saleText,
  wholeSaleMmk,
} from "../../src/core/gold/jewelryCheckout.js";
import {
  instant,
  later,
  sameContent,
} from "../../src/core/gold/shopRateEvidence.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { formatDocumentReference } from "../../src/core/documentReference.js";
import { canonicalEvidence } from "../../src/core/operations/canonicalEvidence.js";
import type { BookTransaction } from "../../src/core/operations/dailyBooks.js";
import type {
  PreparedBuyback,
  SavedBuyback,
  BuybackRecovery,
  BuybackWorkspace,
} from "../../src/services/customerBuyback.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { GoldRateStore } from "../rates/store.js";
import type {
  JewelrySaleStore,
  SaleEvidenceProtection,
} from "../sales/store.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteTransaction,
} from "../storage/sqlite.js";
const MAX_ROWS = 10000;
const hash = (v: unknown) =>
  createHash("sha256").update(canonicalEvidence(v)).digest("hex");
type Sync<T> = T extends PromiseLike<unknown> ? never : T;
export class CustomerBuybackStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly rates: GoldRateStore,
    readonly sales: JewelrySaleStore,
    readonly protection: SaleEvidenceProtection,
    readonly lab: boolean,
    readonly restoredReadOnly = false,
  ) {}
  #canPost(tx: SqliteExecutor = this.db) {
    return this.owner.posting?.canPost(tx) ?? this.lab;
  }
  get enabled() {
    return this.#canPost();
  }
  #enabled() {
    if (!this.enabled) return buybackFail("buyback_disabled");
  }
  #readable() {
    if (!this.lab && !this.restoredReadOnly && !this.owner.posting?.canRead())
      return buybackFail("buyback_disabled");
  }
  #seal(v: unknown) {
    const s = canonicalEvidence(v);
    if (Buffer.byteLength(s) > 131072) return buybackFail();
    return this.protection.seal(s);
  }
  #open(v: unknown): unknown {
    if (!(v instanceof Uint8Array) || v.length > 262144)
      return buybackFail("buyback_storage_unavailable");
    const s = this.protection.open(v);
    if (Buffer.byteLength(s) > 131072)
      return buybackFail("buyback_storage_unavailable");
    return JSON.parse(s) as unknown;
  }
  async #run<T>(
    operation:
      "read_buybacks" | "write_buyback" | "abandon_buyback" | "print_buyback",
    credential: string,
    work: (
      tx: SqliteTransaction,
      actor: AuthenticatedContext,
      at: string,
    ) => Sync<T>,
    final?: (value: T, at: string, tx: SqliteTransaction) => boolean,
  ): Promise<T> {
    try {
      return await this.owner.run<T>(operation, credential, work, final);
    } catch (e) {
      if (e instanceof BuybackError || e instanceof AuthorizationDeniedError)
        throw e;
      if (e instanceof LocalOwnerFailure)
        return buybackFail("authorization_denied");
      return buybackFail("buyback_storage_unavailable");
    }
  }
  #rate(tx: SqliteExecutor, purity: "15-pae" | "16-pae", at: string) {
    try {
      return this.rates.currentFor(
        tx,
        { purityGradeId: purity, purpose: "SHOP_BUY" },
        at,
      );
    } catch {
      return buybackFail("buyback_rate_changed");
    }
  }
  review(input: unknown) {
    this.#enabled();
    const entry = captureBuybackEntry(input),
      at = this.owner.now(this.owner.identity());
    return calculateBuyback(entry, this.#rate(this.db, entry.purityId, at), at);
  }
  #link(tx: SqliteExecutor, c: BuybackCommand) {
    const reference = c.review.entry.originalReference;
    if (c.review.entry.source !== "own_voucher" || !reference) return null;
    const row = tx.get("SELECT id FROM jewelry_sales WHERE reference=?", [
      reference,
    ]);
    if (!row) return null;
    const source = this.sales.correctionContext(tx, String(row.id));
    if (source.reversed) return buybackFail("buyback_conflict");
    return {
      id: source.sale.id,
      reference: source.sale.reference,
      digest: hash(source.sale),
    };
  }
  validateExchangeReview(
    tx: SqliteExecutor,
    review: BuybackCommand["review"],
    at: string,
  ) {
    return this.#current(tx, { review }, at);
  }
  validateExchangeSource(
    tx: SqliteExecutor,
    command: BuybackCommand,
    expected: PreparedBuyback["linkedSale"],
  ) {
    if (!sameContent(this.#link(tx, command), expected))
      return buybackFail("buyback_conflict");
  }
  #current(tx: SqliteExecutor, c: Pick<BuybackCommand, "review">, at: string) {
    if (
      c.review.date !== myanmarRateDate(at) ||
      later(instant(c.review.atUtc), instant(at))
    )
      return buybackFail("buyback_rate_changed");
    const rate = this.#rate(tx, c.review.entry.purityId, at);
    if (
      !sameContent(rate.current, c.review.rate.current) ||
      !sameContent(
        calculateBuyback(c.review.entry, rate, at).calculation,
        c.review.calculation,
      )
    )
      return buybackFail("buyback_rate_changed");
  }
  #prepared(tx: SqliteExecutor, id: string): PreparedBuyback {
    const row = tx.get("SELECT * FROM buyback_pending WHERE id=?", [id]),
      identity = this.owner.identity(tx);
    if (!row || !identity) return buybackFail("buyback_conflict");
    const p = saleFields(this.#open(row.evidence), [
      "id",
      "command",
      "linkedSale",
      "actorId",
      "branchId",
      "deviceId",
      "preparedAtUtc",
    ]) as unknown as PreparedBuyback;
    const contextRow = tx.get(
      "SELECT id FROM buyback_records WHERE retry_id=?",
      [id],
    );
    const context = contextRow
      ? exchangeLegContext(
          tx,
          this.protection,
          "buyback",
          String(contextRow.id),
        )
      : null;
    const c = captureBuybackCommand(p.command, context?.binding);
    if (
      (context && !sameContent(c, context.command)) ||
      p.id !== id ||
      c.retryId !== id ||
      row.payload_hash !== hash(c) ||
      p.preparedAtUtc !== row.at_utc ||
      p.actorId !== row.actor_id ||
      p.branchId !== row.branch_id ||
      p.deviceId !== row.device_id ||
      p.actorId !== identity.owner_id ||
      p.branchId !== identity.branch_id ||
      p.deviceId !== identity.device_id ||
      c.review.rate.current?.quote.branchId !== p.branchId ||
      later(instant(c.review.atUtc), instant(p.preparedAtUtc)) ||
      myanmarRateDate(p.preparedAtUtc) !== c.review.date
    )
      return buybackFail("buyback_storage_unavailable");
    if (p.linkedSale) {
      const source = this.sales.correctionContext(tx, p.linkedSale.id);
      if (
        p.linkedSale.reference !== source.reference ||
        p.linkedSale.digest !== hash(source.sale) ||
        c.review.entry.source !== "own_voucher" ||
        c.review.entry.originalReference !== source.reference
      )
        return buybackFail("buyback_storage_unavailable");
    } else if (
      c.review.entry.source === "own_voucher" &&
      c.review.entry.originalReference &&
      tx.get("SELECT id FROM jewelry_sales WHERE reference=?", [
        c.review.entry.originalReference,
      ])
    )
      return buybackFail("buyback_storage_unavailable");
    return freezeInventory({ ...p, command: c });
  }
  #record(tx: SqliteExecutor, id: string): SavedBuyback {
    const row = tx.get("SELECT * FROM buyback_records WHERE id=?", [id]);
    if (!row) return buybackFail("buyback_storage_unavailable");
    const r = saleFields(this.#open(row.evidence), [
      "id",
      "holdingId",
      "reference",
      "counter",
      "prepared",
      "atUtc",
    ]) as unknown as SavedBuyback;
    const p = this.#prepared(tx, String(row.retry_id)),
      payment = tx.get("SELECT * FROM buyback_payments WHERE record_id=?", [
        id,
      ]),
      holding = tx.get("SELECT * FROM buyback_holding WHERE record_id=?", [id]),
      audit = tx.get("SELECT * FROM buyback_audit WHERE record_id=?", [id]),
      resolution = tx.get("SELECT * FROM buyback_resolutions WHERE id=?", [
        p.id,
      ]);
    if (
      !payment ||
      !holding ||
      !audit ||
      !resolution ||
      r.id !== saleId(row.id) ||
      saleId(r.holdingId) !== holding.id ||
      r.reference !== row.reference ||
      typeof r.counter !== "string" ||
      !/^([1-9][0-9]{0,29})$/.test(r.counter) ||
      r.reference !==
        formatDocumentReference("gold_purchase", BigInt(r.counter)) ||
      r.counter !== row.counter ||
      r.atUtc !== row.at_utc ||
      row.branch_id !== p.branchId ||
      row.linked_sale_id !== (p.linkedSale?.id ?? null) ||
      !sameContent(r.prepared, p) ||
      later(instant(p.preparedAtUtc), instant(r.atUtc)) ||
      myanmarRateDate(r.atUtc) !== p.command.review.date ||
      audit.retry_id !== p.id ||
      audit.payload_hash !== hash(p.command) ||
      resolution.operation !== "committed" ||
      resolution.record_id !== id ||
      resolution.actor_id !== p.actorId ||
      resolution.at_utc !== r.atUtc ||
      holding.ownership !== "shop" ||
      holding.state !== "used_holding" ||
      !sameContent(this.#open(payment.evidence), p.command.payment) ||
      !sameContent(this.#open(holding.evidence), {
        measurements: p.command.review.measurements,
        weightStandard: p.command.review.rate.current!.quote.weightStandard,
      })
    )
      return buybackFail("buyback_storage_unavailable");
    return freezeInventory({ ...r, prepared: p });
  }
  verifyRecovery(tx: SqliteExecutor = this.db) {
    const rows = tx.all(
      "SELECT id,counter,at_utc FROM buyback_records ORDER BY rowid",
    );
    if (rows.length > MAX_ROWS)
      return buybackFail("buyback_storage_unavailable");
    let previous: string | null = null;
    const records = rows.map((row, i) => {
      const r = this.#record(tx, String(row.id));
      if (
        r.counter !== (BigInt(i) + 1n).toString() ||
        (previous && later(instant(previous), instant(r.atUtc))) ||
        later(
          instant(r.atUtc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      )
        return buybackFail("buyback_storage_unavailable");
      previous = r.atUtc;
      return r;
    });
    const seq = tx.get(
      "SELECT next_counter FROM buyback_sequence WHERE singleton=1",
    );
    if (!seq || seq.next_counter !== (BigInt(rows.length) + 1n).toString())
      return buybackFail("buyback_storage_unavailable");
    for (const t of ["buyback_payments", "buyback_holding", "buyback_audit"])
      if (tx.get("SELECT count(*) n FROM " + t)?.n !== BigInt(rows.length))
        return buybackFail("buyback_storage_unavailable");
    const pending = tx.all("SELECT id,at_utc FROM buyback_pending");
    if (pending.length > MAX_ROWS)
      return buybackFail("buyback_storage_unavailable");
    let unresolved = 0;
    for (const row of pending) {
      const p = this.#prepared(tx, saleId(row.id)),
        r = tx.get("SELECT * FROM buyback_resolutions WHERE id=?", [p.id]);
      if (
        later(
          instant(row.at_utc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      )
        return buybackFail("buyback_storage_unavailable");
      if (!r) {
        unresolved++;
        continue;
      }
      if (
        r.actor_id !== p.actorId ||
        later(instant(p.preparedAtUtc), instant(r.at_utc)) ||
        later(
          instant(r.at_utc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      )
        return buybackFail("buyback_storage_unavailable");
      if (r.operation === "committed") {
        if (
          !records.some(
            (record) =>
              record.id === r.record_id && record.prepared.id === p.id,
          )
        )
          return buybackFail("buyback_storage_unavailable");
      } else if (r.operation !== "abandoned" || r.record_id !== null)
        return buybackFail("buyback_storage_unavailable");
    }
    if (
      unresolved > 1 ||
      tx.get("SELECT count(*) n FROM buyback_resolutions")?.n !==
        BigInt(pending.length - unresolved)
    )
      return buybackFail("buyback_storage_unavailable");
    return freezeInventory({
      count: records.length,
      lastReference: records.at(-1)?.reference ?? null,
      lastAtUtc: records.at(-1)?.atUtc ?? null,
      nextCounter: String(seq.next_counter),
      pendingCount: unresolved,
    });
  }
  #recover(tx: SqliteExecutor, id: string, at: string): BuybackRecovery {
    const p = this.#prepared(tx, id),
      r = tx.get("SELECT * FROM buyback_resolutions WHERE id=?", [id]);
    if (r?.operation === "committed")
      return freezeInventory({
        status: "committed",
        record: this.#record(tx, String(r.record_id)),
      });
    if (r?.operation === "abandoned")
      return freezeInventory({ status: "abandoned" });
    if (r) return buybackFail("buyback_storage_unavailable");
    let available =
      this.#canPost(tx) &&
      tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
        ?.locked === 0n;
    try {
      this.#current(tx, p.command, at);
      if (!sameContent(p.linkedSale, this.#link(tx, p.command)))
        available = false;
    } catch {
      available = false;
    }
    return freezeInventory({ status: "prepared", prepared: p, available });
  }
  async read(input: unknown, credential: string): Promise<BuybackWorkspace> {
    this.#readable();
    const d = saleFields(input, ["search", "after", "pendingId"]);
    const search = d.search === "" ? "" : saleText(d.search, 160),
      after = d.after === null ? null : saleId(d.after),
      pointer = d.pendingId === null ? null : saleId(d.pendingId);
    return this.#run(
      "read_buybacks",
      credential,
      (tx, _a, at) => {
        this.verifyRecovery(tx);
        const rows = tx.all(
          "SELECT id FROM buyback_records ORDER BY rowid DESC",
        );
        const records = rows
          .map((r) => this.#record(tx, String(r.id)))
          .filter((r) =>
            canonicalEvidence({
              reference: r.reference,
              customer: r.prepared.command.customer,
              entry: r.prepared.command.review.entry,
            })
              .toLowerCase()
              .includes(search.toLowerCase()),
          );
        const start =
          after === null ? 0 : records.findIndex((r) => r.id === after) + 1;
        if (after !== null && start === 0) return buybackFail();
        const page = records.slice(start, start + 50),
          pending = tx.get(
            "SELECT p.id FROM buyback_pending p LEFT JOIN buyback_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          );
        const id = pending ? String(pending.id) : pointer;
        return freezeInventory({
          today: myanmarRateDate(at),
          enabled: this.#canPost(tx),
          locked:
            tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
              ?.locked !== 0n,
          records: page,
          count: records.length,
          nextAfter: start + 50 < records.length ? page.at(-1)!.id : null,
          pending: id ? this.#recover(tx, id, at) : null,
        });
      },
      () => false,
    );
  }
  async prepare(input: unknown, credential: string): Promise<PreparedBuyback> {
    this.#enabled();
    const c = captureBuybackCommand(input);
    return this.#run(
      "write_buyback",
      credential,
      (tx, a, at) => {
        this.verifyRecovery(tx);
        if (tx.get("SELECT id FROM buyback_pending WHERE id=?", [c.retryId])) {
          const p = this.#prepared(tx, c.retryId);
          if (hash(p.command) !== hash(c))
            return buybackFail("buyback_conflict");
          return p;
        }
        if (
          tx.get(
            "SELECT p.id FROM buyback_pending p LEFT JOIN buyback_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          ) ||
          (tx.get("SELECT count(*) n FROM buyback_pending")!.n as bigint) >=
            BigInt(MAX_ROWS)
        )
          return buybackFail("buyback_conflict");
        this.#current(tx, c, at);
        if (c.review.rate.current!.quote.branchId !== a.branchId)
          return buybackFail();
        const linkedSale = this.#link(tx, c);
        if (
          linkedSale &&
          tx.get("SELECT id FROM buyback_records WHERE linked_sale_id=?", [
            linkedSale.id,
          ])
        )
          return buybackFail("buyback_conflict");
        const p = freezeInventory({
          id: c.retryId,
          command: c,
          linkedSale,
          actorId: a.staffId,
          branchId: a.branchId,
          deviceId: a.deviceId,
          preparedAtUtc: at,
        });
        tx.run("INSERT INTO buyback_pending VALUES(?,?,?,?,?,?,?)", [
          p.id,
          a.staffId,
          a.branchId,
          a.deviceId,
          at,
          hash(c),
          this.#seal(p),
        ]);
        return p;
      },
      (p, at, tx) => {
        this.#current(tx, p.command, at);
        return true;
      },
    );
  }
  async recover(input: unknown, credential: string) {
    this.#readable();
    const id = saleId(input);
    return this.#run(
      "read_buybacks",
      credential,
      (tx, _a, at) => {
        this.verifyRecovery(tx);
        return this.#recover(tx, id, at);
      },
      () => false,
    );
  }
  async commit(
    input: unknown,
    reviewed: unknown,
    credential: string,
  ): Promise<SavedBuyback> {
    this.#enabled();
    const id = saleId(input);
    if (reviewed !== true) return buybackFail();
    let replayed = false;
    return this.#run(
      "write_buyback",
      credential,
      (tx, _a, at) => {
        const summary = this.verifyRecovery(tx),
          status = this.#recover(tx, id, at);
        if (status.status === "committed") {
          replayed = true;
          return status.record;
        }
        if (status.status !== "prepared" || !status.available)
          return buybackFail("buyback_rate_changed");
        const p = status.prepared;
        this.#current(tx, p.command, at);
        if (
          p.linkedSale &&
          tx.get("SELECT id FROM buyback_records WHERE linked_sale_id=?", [
            p.linkedSale.id,
          ])
        )
          return buybackFail("buyback_conflict");
        return this.#persist(tx, p, at, summary);
      },
      (r, at, tx) => {
        if (!replayed) this.#current(tx, r.prepared.command, at);
        return !replayed;
      },
    );
  }
  /** Main-process only; invoked within the coordinator's single owner transaction. */
  persistExchangeLeg(
    tx: SqliteTransaction,
    input: unknown,
    actor: AuthenticatedContext,
    at: string,
    binding: ExchangeBinding,
  ) {
    const c = captureBuybackCommand(input, binding),
      summary = this.verifyRecovery(tx);
    this.#current(tx, c, at);
    if (
      c.review.rate.current!.quote.branchId !== actor.branchId ||
      tx.get("SELECT id FROM buyback_pending WHERE id=?", [c.retryId])
    )
      return buybackFail("buyback_conflict");
    const linkedSale = this.#link(tx, c);
    if (
      linkedSale &&
      tx.get("SELECT id FROM buyback_records WHERE linked_sale_id=?", [
        linkedSale.id,
      ])
    )
      return buybackFail("buyback_conflict");
    const p = freezeInventory({
      id: c.retryId,
      command: c,
      linkedSale,
      actorId: actor.staffId,
      branchId: actor.branchId,
      deviceId: actor.deviceId,
      preparedAtUtc: at,
    });
    tx.run("INSERT INTO buyback_pending VALUES(?,?,?,?,?,?,?)", [
      p.id,
      p.actorId,
      p.branchId,
      p.deviceId,
      at,
      hash(c),
      this.#seal(p),
    ]);
    return this.#persist(tx, p, at, summary);
  }
  #persist(
    tx: SqliteTransaction,
    p: PreparedBuyback,
    at: string,
    summary: ReturnType<CustomerBuybackStore["verifyRecovery"]>,
  ): SavedBuyback {
    const id = p.id;
    const counter = BigInt(summary.nextCounter);
    if ((counter + 1n).toString().length > 30 || summary.count >= MAX_ROWS)
      return buybackFail("buyback_storage_unavailable");
    const r: SavedBuyback = freezeInventory({
      id: randomUUID(),
      holdingId: randomUUID(),
      reference: formatDocumentReference("gold_purchase", counter),
      counter: counter.toString(),
      prepared: p,
      atUtc: at,
    });
    tx.run("UPDATE buyback_sequence SET next_counter=? WHERE singleton=1", [
      (counter + 1n).toString(),
    ]);
    tx.run("INSERT INTO buyback_records VALUES(?,?,?,?,?,?,?,?)", [
      r.id,
      id,
      r.reference,
      r.counter,
      p.branchId,
      at,
      p.linkedSale?.id ?? null,
      this.#seal(r),
    ]);
    tx.run("INSERT INTO buyback_payments VALUES(?,?)", [
      r.id,
      this.#seal(p.command.payment),
    ]);
    tx.run("INSERT INTO buyback_holding VALUES(?,?,'shop','used_holding',?)", [
      r.holdingId,
      r.id,
      this.#seal({
        measurements: p.command.review.measurements,
        weightStandard: p.command.review.rate.current!.quote.weightStandard,
      }),
    ]);
    tx.run("INSERT INTO buyback_audit VALUES(?,?,?)", [
      r.id,
      id,
      hash(p.command),
    ]);
    tx.run("INSERT INTO buyback_resolutions VALUES(?,'committed',?,?,?)", [
      id,
      r.id,
      p.actorId,
      at,
    ]);
    return r;
  }
  async abandon(input: unknown, credential: string) {
    this.#readable();
    const id = saleId(input);
    return this.#run("abandon_buyback", credential, (tx, a, at) => {
      this.verifyRecovery(tx);
      this.#prepared(tx, id);
      const r = tx.get("SELECT operation FROM buyback_resolutions WHERE id=?", [
        id,
      ]);
      if (r?.operation === "committed") return buybackFail("buyback_conflict");
      if (!r)
        tx.run(
          "INSERT INTO buyback_resolutions VALUES(?,'abandoned',NULL,?,?)",
          [id, a.staffId, at],
        );
    });
  }
  async detail(input: unknown, credential: string, printing = false) {
    this.#readable();
    const id = saleId(input);
    return this.#run(
      printing ? "print_buyback" : "read_buybacks",
      credential,
      (tx) => {
        this.verifyRecovery(tx);
        return this.#record(tx, id);
      },
      () => false,
    );
  }
  validatedBuybacks(tx: SqliteExecutor = this.db) {
    this.verifyRecovery(tx);
    return freezeInventory(
      tx
        .all("SELECT id FROM buyback_records ORDER BY rowid")
        .map((row) => this.#record(tx, String(row.id))),
    );
  }
  bookTransactions(tx: SqliteExecutor): readonly BookTransaction[] {
    this.verifyRecovery(tx);
    return tx
      .all("SELECT id FROM buyback_records ORDER BY rowid")
      .map((row) => {
        const r = this.#record(tx, String(row.id)),
          c = r.prepared.command;
        return freezeInventory({
          id: r.id,
          recordId: r.id,
          reference: r.reference,
          atUtc: r.atUtc,
          customer: c.customer.name,
          item: c.review.entry.description,
          kind: "buyback_out",
          ...(c.exchange
            ? { exchangeOffset: c.exchange.offset, exchangeId: c.exchange.id }
            : {}),
          cash: wholeSaleMmk(c.payment.cash).numerator,
          mmqr: wholeSaleMmk(c.payment.mmqr).numerator,
          bank: wholeSaleMmk(c.payment.bank).numerator,
          total: c.review.calculation.payableMmk.numerator,
          principal: "0",
          interest: "0",
        });
      });
  }
}
