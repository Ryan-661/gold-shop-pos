import { createHash, randomUUID } from "node:crypto";
import { formatDocumentReference } from "../../src/core/documentReference.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { saleFields, saleId } from "../../src/core/gold/jewelryCheckout.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import {
  instant,
  later,
  sameContent,
} from "../../src/core/gold/shopRateEvidence.js";
import { canonicalEvidence } from "../../src/core/operations/canonicalEvidence.js";
import {
  bookFields,
  bookId,
  bookMoney,
  bookText,
  type BookTransaction,
} from "../../src/core/operations/dailyBooks.js";
import type { CorrectionContext } from "../../src/core/operations/ownerCorrections.js";
import {
  captureExpenseCommand,
  captureExpensePayment,
  ExpenseError,
  expenseFail,
  isExpenseCategory,
} from "../../src/core/operations/shopExpenses.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import type {
  ExpenseRecovery,
  ExpenseViewItem,
  ExpenseWorkspace,
  PreparedExpense,
  SavedExpense,
} from "../../src/services/shopExpenses.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  correctionRecords,
  verifyCorrectionContext,
} from "../corrections/evidence.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteTransaction,
} from "../storage/sqlite.js";

const MAX_ROWS = 100000;
const hash = (v: unknown) =>
  createHash("sha256").update(canonicalEvidence(v)).digest("hex");
type Sync<T> = T extends PromiseLike<unknown> ? never : T;

export class ShopExpenseStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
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
    if (!this.enabled) return expenseFail("expense_disabled");
  }

  #readable() {
    if (!this.lab && !this.restoredReadOnly && !this.owner.posting?.canRead())
      return expenseFail("expense_disabled");
  }

  #seal(v: unknown) {
    const s = canonicalEvidence(v);
    if (Buffer.byteLength(s) > 131072) return expenseFail();
    return this.protection.seal(s);
  }

  #open(v: unknown): unknown {
    if (!(v instanceof Uint8Array) || v.length > 262144)
      return expenseFail("expense_storage_unavailable");
    const s = this.protection.open(v);
    if (Buffer.byteLength(s) > 131072)
      return expenseFail("expense_storage_unavailable");
    return JSON.parse(s) as unknown;
  }

  async #run<T>(
    operation:
      "read_expenses" | "write_expense" | "abandon_expense" | "print_expense",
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
      if (e instanceof ExpenseError || e instanceof AuthorizationDeniedError)
        throw e;
      if (e instanceof LocalOwnerFailure)
        return expenseFail("authorization_denied");
      return expenseFail("expense_storage_unavailable");
    }
  }

  #prepared(tx: SqliteExecutor, id: string): PreparedExpense {
    const row = tx.get("SELECT * FROM expense_pending WHERE id=?", [id]);
    const identity = this.owner.identity(tx);
    if (!row || !identity) return expenseFail("expense_conflict");
    const p = saleFields(this.#open(row.evidence), [
      "id",
      "command",
      "actorId",
      "branchId",
      "deviceId",
      "preparedAtUtc",
    ]) as unknown as PreparedExpense;
    const c = captureExpenseCommand(p.command);
    if (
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
      myanmarRateDate(p.preparedAtUtc) !== c.date
    ) {
      return expenseFail("expense_storage_unavailable");
    }
    return freezeInventory({ ...p, command: c });
  }

  #record(tx: SqliteExecutor, id: string): SavedExpense {
    const row = tx.get("SELECT * FROM expense_records WHERE id=?", [id]);
    if (!row) return expenseFail("expense_storage_unavailable");
    const r = saleFields(this.#open(row.evidence), [
      "id",
      "reference",
      "counter",
      "prepared",
      "atUtc",
    ]) as unknown as SavedExpense;
    const p = this.#prepared(tx, String(row.retry_id));
    const payment = tx.get("SELECT * FROM expense_payments WHERE record_id=?", [
      id,
    ]);
    const audit = tx.get("SELECT * FROM expense_audit WHERE record_id=?", [id]);
    const resolution = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [
      p.id,
    ]);
    if (
      !payment ||
      !audit ||
      !resolution ||
      r.id !== saleId(row.id) ||
      r.reference !== row.reference ||
      typeof r.counter !== "string" ||
      !/^([1-9][0-9]{0,29})$/.test(r.counter) ||
      r.reference !== formatDocumentReference("expense", BigInt(r.counter)) ||
      r.counter !== row.counter ||
      r.atUtc !== row.at_utc ||
      row.branch_id !== p.branchId ||
      row.category !== p.command.category ||
      !sameContent(r.prepared, p) ||
      later(instant(p.preparedAtUtc), instant(r.atUtc)) ||
      myanmarRateDate(r.atUtc) !== p.command.date ||
      audit.retry_id !== p.id ||
      audit.payload_hash !== hash(p.command) ||
      resolution.operation !== "committed" ||
      resolution.record_id !== id ||
      resolution.actor_id !== p.actorId ||
      resolution.at_utc !== r.atUtc ||
      !sameContent(
        captureExpensePayment(this.#open(payment.evidence), p.command.totalMmk),
        p.command.payment,
      )
    ) {
      return expenseFail("expense_storage_unavailable");
    }
    return freezeInventory({ ...r, prepared: p });
  }

  #recovery(tx: SqliteExecutor, id: string, at: string): ExpenseRecovery {
    const p = this.#prepared(tx, id);
    const res = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [id]);
    const row = tx.get("SELECT * FROM expense_pending WHERE id=?", [id])!;
    if (res) {
      if (
        res.actor_id !== row.actor_id ||
        later(instant(row.at_utc), instant(res.at_utc)) ||
        later(
          instant(res.at_utc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      ) {
        return expenseFail("expense_storage_unavailable");
      }
      if (res.operation === "abandoned" && res.record_id === null)
        return freezeInventory({ status: "abandoned" });
      if (res.operation !== "committed" || typeof res.record_id !== "string")
        return expenseFail("expense_storage_unavailable");
      return freezeInventory({
        status: "committed",
        record: this.#record(tx, res.record_id),
      });
    }
    return freezeInventory({
      status: "prepared",
      prepared: p,
      available:
        p.command.date === myanmarRateDate(at) &&
        tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
          ?.locked === 0n,
    });
  }

  verifyRecovery(tx: SqliteExecutor = this.db) {
    const rows = tx.all(
      "SELECT id,counter,at_utc FROM expense_records ORDER BY rowid",
    );
    if (rows.length > MAX_ROWS)
      return expenseFail("expense_storage_unavailable");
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
      ) {
        return expenseFail("expense_storage_unavailable");
      }
      previous = r.atUtc;
      return r;
    });
    const seq = tx.get(
      "SELECT next_counter FROM expense_sequence WHERE singleton=1",
    );
    if (!seq || seq.next_counter !== (BigInt(rows.length) + 1n).toString())
      return expenseFail("expense_storage_unavailable");
    for (const t of ["expense_payments", "expense_audit"])
      if (tx.get("SELECT count(*) n FROM " + t)?.n !== BigInt(rows.length))
        return expenseFail("expense_storage_unavailable");
    const pending = tx.all("SELECT id,at_utc FROM expense_pending");
    if (pending.length > MAX_ROWS)
      return expenseFail("expense_storage_unavailable");
    let unresolved = 0;
    let committed = 0;
    for (const row of pending) {
      const id = String(row.id);
      this.#prepared(tx, id);
      if (
        later(
          instant(row.at_utc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      ) {
        return expenseFail("expense_storage_unavailable");
      }
      const res = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [id]);
      if (!res) {
        unresolved++;
        continue;
      }
      const recovered = this.#recovery(
        tx,
        id,
        String(this.owner.identity(tx)?.clock_highwater),
      );
      if (recovered.status === "committed") committed++;
    }
    if (
      unresolved > 1 ||
      committed !== rows.length ||
      tx.get("SELECT count(*) n FROM expense_resolutions")?.n !==
        BigInt(pending.length - unresolved)
    ) {
      return expenseFail("expense_storage_unavailable");
    }
    const last = records.at(-1);
    return freezeInventory({
      count: records.length,
      lastReference: last?.reference ?? null,
      lastAtUtc: last?.atUtc ?? null,
      nextCounter: String(seq.next_counter),
      pendingCount: unresolved,
    });
  }

  correctionContext(
    tx: SqliteExecutor,
    id: string,
    through?: string,
  ): CorrectionContext {
    const expense = this.#record(tx, id);
    const records = correctionRecords(tx, this.protection, "expense", id);
    let context: CorrectionContext = freezeInventory({
      kind: "expense",
      targetId: expense.id,
      reference: expense.reference,
      revision: "0",
      lastCorrectionId: null,
      expense,
      reversed: false,
    });
    if (through === "0") return context;
    for (const r of records) {
      verifyCorrectionContext(r, context);
      context = freezeInventory({
        kind: "expense",
        targetId: expense.id,
        reference: expense.reference,
        revision: r.plan.revision,
        lastCorrectionId: r.id,
        expense,
        reversed: context.reversed || r.command.operation === "reverse",
      });
      if (through && r.plan.revision === through) return context;
    }
    if (through && context.revision !== through)
      return expenseFail("expense_storage_unavailable");
    return context;
  }

  #viewItem(tx: SqliteExecutor, record: SavedExpense): ExpenseViewItem {
    this.correctionContext(tx, record.id);
    const corrections = correctionRecords(
      tx,
      this.protection,
      "expense",
      record.id,
    );
    let effectivePayee = record.prepared.command.payee;
    let effectiveDescription = record.prepared.command.description;
    let hasDescriptiveCorrection = false;
    let reversed = false;
    let reversedAtUtc: string | null = null;
    let refundMmk = "0";
    for (const c of corrections) {
      if (c.command.operation === "describe") {
        hasDescriptiveCorrection = true;
        if (c.command.field === "customer_name" && c.command.replacement)
          effectivePayee = c.command.replacement;
        else if (
          c.command.field === "item_description" &&
          c.command.replacement
        )
          effectiveDescription = c.command.replacement;
      } else if (c.command.operation === "reverse") {
        reversed = true;
        reversedAtUtc = c.atUtc;
        refundMmk = bookMoney(c.plan.refund);
      }
    }
    return freezeInventory({
      record,
      effectivePayee,
      effectiveDescription,
      hasDescriptiveCorrection,
      reversed,
      reversedAtUtc,
      refundMmk,
    });
  }

  async read(input: unknown, credential: string): Promise<ExpenseWorkspace> {
    this.#readable();
    let search: string;
    let category: string;
    let pointer: string | null;
    try {
      const d = bookFields(input, ["search", "category", "pendingId"]);
      search = bookText(d.search, 160, true).trim();
      category = bookText(d.category, 64, true).trim();
      if (category !== "" && !isExpenseCategory(category)) return expenseFail();
      pointer = d.pendingId === null ? null : bookId(d.pendingId);
    } catch (e) {
      if (e instanceof ExpenseError) throw e;
      return expenseFail();
    }
    return this.#run(
      "read_expenses",
      credential,
      (tx, _actor, at) => {
        this.verifyRecovery(tx);
        const today = myanmarRateDate(at);
        const rows = tx.all(
          "SELECT id FROM expense_records ORDER BY rowid DESC",
        );
        const allItems = rows.map((row) =>
          this.#viewItem(tx, this.#record(tx, String(row.id))),
        );
        let activeTotal = 0n;
        let todayActiveTotal = 0n;
        for (const item of allItems) {
          if (!item.reversed) {
            const amount = BigInt(item.record.prepared.command.totalMmk);
            activeTotal += amount;
            if (item.record.prepared.command.date === today)
              todayActiveTotal += amount;
          }
        }
        const query = search.toLocaleLowerCase();
        const filtered = allItems.filter((item) => {
          if (
            category !== "" &&
            item.record.prepared.command.category !== category
          )
            return false;
          if (!query) return true;
          const haystack = [
            item.record.reference,
            item.record.prepared.command.payee,
            item.record.prepared.command.description,
            item.effectivePayee,
            item.effectiveDescription,
          ]
            .join(" ")
            .toLocaleLowerCase();
          return haystack.includes(query);
        });
        const unresolved = tx.get(
          "SELECT p.id FROM expense_pending p LEFT JOIN expense_resolutions r ON r.id=p.id WHERE r.id IS NULL",
        );
        const id = unresolved ? String(unresolved.id) : pointer;
        return freezeInventory({
          today,
          postingEnabled: this.#canPost(tx),
          locked:
            tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
              ?.locked !== 0n,
          totalCount: allItems.length,
          activeTotalMmk: activeTotal.toString(),
          todayActiveTotalMmk: todayActiveTotal.toString(),
          records: filtered.slice(0, 100),
          pending: id ? this.#recovery(tx, id, at) : null,
        });
      },
      () => false,
    );
  }

  async prepare(input: unknown, credential: string): Promise<PreparedExpense> {
    this.#enabled();
    const c = captureExpenseCommand(input);
    return this.#run(
      "write_expense",
      credential,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        if (c.date !== myanmarRateDate(at)) return expenseFail("expense_stale");
        if (tx.get("SELECT id FROM expense_pending WHERE id=?", [c.retryId])) {
          const existing = this.#prepared(tx, c.retryId);
          if (!sameContent(existing.command, c))
            return expenseFail("expense_stale");
          return existing;
        }
        if (
          tx.get(
            "SELECT p.id FROM expense_pending p LEFT JOIN expense_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          )
        ) {
          return expenseFail("expense_conflict");
        }
        if (
          (tx.get("SELECT count(*) AS n FROM expense_pending")?.n as bigint) >=
          BigInt(MAX_ROWS)
        ) {
          return expenseFail("expense_storage_unavailable");
        }
        const p: PreparedExpense = freezeInventory({
          id: c.retryId,
          command: c,
          actorId: actor.staffId,
          branchId: actor.branchId,
          deviceId: actor.deviceId,
          preparedAtUtc: at,
        });
        tx.run("INSERT INTO expense_pending VALUES(?,?,?,?,?,?,?)", [
          p.id,
          p.actorId,
          p.branchId,
          p.deviceId,
          at,
          hash(c),
          this.#seal(p),
        ]);
        return p;
      },
      (p, at) => {
        if (p.command.date !== myanmarRateDate(at))
          return expenseFail("expense_stale");
        return true;
      },
    );
  }

  async commit(
    input: unknown,
    reviewed: unknown,
    credential: string,
  ): Promise<SavedExpense> {
    this.#enabled();
    const id = saleId(input);
    if (reviewed !== true) return expenseFail();
    let replayed = false;
    return this.#run(
      "write_expense",
      credential,
      (tx, _actor, at) => {
        const summary = this.verifyRecovery(tx);
        const r = this.#recovery(tx, id, at);
        if (r.status === "committed") {
          replayed = true;
          return r.record;
        }
        if (r.status !== "prepared" || !r.available)
          return expenseFail("expense_stale");
        const p = r.prepared;
        const counter = BigInt(summary.nextCounter);
        if ((counter + 1n).toString().length > 30 || summary.count >= MAX_ROWS)
          return expenseFail("expense_storage_unavailable");
        const saved: SavedExpense = freezeInventory({
          id: randomUUID(),
          reference: formatDocumentReference("expense", counter),
          counter: counter.toString(),
          prepared: p,
          atUtc: at,
        });
        tx.run("UPDATE expense_sequence SET next_counter=? WHERE singleton=1", [
          (counter + 1n).toString(),
        ]);
        tx.run("INSERT INTO expense_records VALUES(?,?,?,?,?,?,?,?)", [
          saved.id,
          id,
          saved.reference,
          saved.counter,
          p.branchId,
          p.command.category,
          at,
          this.#seal(saved),
        ]);
        tx.run("INSERT INTO expense_payments VALUES(?,?)", [
          saved.id,
          this.#seal(p.command.payment),
        ]);
        tx.run("INSERT INTO expense_audit VALUES(?,?,?)", [
          saved.id,
          id,
          hash(p.command),
        ]);
        tx.run("INSERT INTO expense_resolutions VALUES(?,'committed',?,?,?)", [
          id,
          saved.id,
          p.actorId,
          at,
        ]);
        return saved;
      },
      (r, at) => {
        if (!replayed && r.prepared.command.date !== myanmarRateDate(at))
          return expenseFail("expense_stale");
        return !replayed;
      },
    );
  }

  async recover(input: unknown, credential: string): Promise<ExpenseRecovery> {
    this.#readable();
    const id = saleId(input);
    return this.#run(
      "read_expenses",
      credential,
      (tx, _actor, at) => {
        this.verifyRecovery(tx);
        return this.#recovery(tx, id, at);
      },
      () => false,
    );
  }

  async abandon(input: unknown, credential: string) {
    this.#readable();
    const id = saleId(input);
    return this.#run("abandon_expense", credential, (tx, actor, at) => {
      this.verifyRecovery(tx);
      this.#prepared(tx, id);
      const r = tx.get("SELECT operation FROM expense_resolutions WHERE id=?", [
        id,
      ]);
      if (r?.operation === "committed") return expenseFail("expense_conflict");
      if (!r)
        tx.run(
          "INSERT INTO expense_resolutions VALUES(?,'abandoned',NULL,?,?)",
          [id, actor.staffId, at],
        );
      return { abandoned: true as const };
    });
  }

  async detail(input: unknown, credential: string, printing = false) {
    this.#readable();
    const id = saleId(input);
    return this.#run(
      printing ? "print_expense" : "read_expenses",
      credential,
      (tx) => {
        this.verifyRecovery(tx);
        return this.#record(tx, id);
      },
      () => false,
    );
  }

  validatedExpenses(tx: SqliteExecutor = this.db) {
    this.verifyRecovery(tx);
    return freezeInventory(
      tx
        .all("SELECT id FROM expense_records ORDER BY rowid")
        .map((row) => this.#record(tx, String(row.id))),
    );
  }

  bookTransactions(tx: SqliteExecutor = this.db): readonly BookTransaction[] {
    this.verifyRecovery(tx);
    return tx
      .all("SELECT id FROM expense_records ORDER BY rowid")
      .flatMap((row) => {
        const r = this.#record(tx, String(row.id));
        const c = r.prepared.command;
        const original: BookTransaction = freezeInventory({
          id: r.id,
          recordId: r.id,
          reference: r.reference,
          atUtc: r.atUtc,
          customer: c.payee,
          item: c.description,
          kind: "expense_out",
          cash: bookMoney(c.payment.cash),
          mmqr: bookMoney(c.payment.mmqr),
          bank: bookMoney(c.payment.bank),
          total: bookMoney(c.totalMmk, true),
          principal: "0",
          interest: "0",
        });
        this.correctionContext(tx, r.id);
        return [
          original,
          ...correctionRecords(tx, this.protection, "expense", r.id)
            .filter((corr) => corr.command.operation === "reverse")
            .map((corr) =>
              freezeInventory({
                ...original,
                id: corr.id,
                atUtc: corr.atUtc,
                kind: "expense_reversal" as const,
                cash: corr.plan.refund,
                mmqr: "0",
                bank: "0",
                total: corr.plan.refund,
              }),
            ),
        ];
      });
  }
}
