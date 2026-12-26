import { createHash, randomUUID } from "node:crypto";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import {
  instant,
  later,
  sameContent,
} from "../../src/core/gold/shopRateEvidence.js";
import {
  bookDate,
  bookId,
  type BookTransaction,
} from "../../src/core/operations/dailyBooks.js";
import { canonicalEvidence } from "../../src/core/operations/canonicalEvidence.js";
import {
  captureExpenseCommand,
  ExpenseError,
  expenseToBookTransaction,
  formatExpenseReference,
  type PreparedExpense,
  type SavedExpense,
} from "../../src/core/operations/shopExpenses.js";
import { saleFields } from "../../src/core/gold/jewelryCheckout.js";
import type {
  ExpenseRecovery,
  ExpenseWorkspace,
} from "../../src/services/shopExpenses.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteTransaction,
} from "../storage/sqlite.js";

const MAX_ROWS = 10000;
const hash = (value: unknown) =>
  createHash("sha256").update(canonicalEvidence(value)).digest("hex");
type Sync<T> = T extends PromiseLike<unknown> ? never : T;

export class ShopExpenseStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly protection: SaleEvidenceProtection,
    readonly lab: boolean,
    readonly restoredReadOnly = false,
  ) {}

  #hasTable(tx: SqliteExecutor): boolean {
    return Boolean(
      tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='shop_expenses'",
      ),
    );
  }

  #canPost(tx: SqliteExecutor = this.db): boolean {
    return this.owner.posting?.canPost(tx) ?? this.lab;
  }

  get enabled(): boolean {
    return this.#canPost();
  }

  #requireEnabled() {
    if (!this.enabled) throw new ExpenseError("expense_disabled");
  }

  #requireReadable() {
    if (!this.lab && !this.restoredReadOnly && !this.owner.posting?.canRead())
      throw new ExpenseError("expense_disabled");
  }

  #seal(value: unknown): Uint8Array {
    const serialized = canonicalEvidence(value);
    if (Buffer.byteLength(serialized) > 32768)
      throw new ExpenseError("invalid_expense_input");
    return this.protection.seal(serialized);
  }

  #open(value: unknown): unknown {
    if (!(value instanceof Uint8Array) || value.length > 65536)
      throw new ExpenseError("expense_storage_unavailable");
    const serialized = this.protection.open(value);
    if (Buffer.byteLength(serialized) > 32768)
      throw new ExpenseError("expense_storage_unavailable");
    return JSON.parse(serialized) as unknown;
  }

  async #run<T>(
    operation: "read_expenses" | "write_expense" | "abandon_expense",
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
    } catch (error) {
      if (
        error instanceof ExpenseError ||
        error instanceof AuthorizationDeniedError
      )
        throw error;
      if (error instanceof LocalOwnerFailure)
        throw new ExpenseError(
          error.code === "clock_blocked"
            ? "expense_clock_blocked"
            : "authorization_denied",
        );
      throw new ExpenseError("expense_storage_unavailable");
    }
  }

  #prepared(tx: SqliteExecutor, id: string): PreparedExpense {
    const row = tx.get("SELECT * FROM expense_pending WHERE id=?", [id]);
    const identity = this.owner.identity(tx);
    if (!row || !identity) throw new ExpenseError("expense_conflict");
    const raw = saleFields(this.#open(row.evidence), [
      "id",
      "command",
      "atUtc",
      "actorId",
      "deviceId",
      "branchId",
    ]) as unknown as PreparedExpense;
    const command = captureExpenseCommand({
      operation: raw.command.operation,
      retryId: raw.command.retryId,
      date: raw.command.date,
      categoryCode: raw.command.categoryCode,
      payee: raw.command.payee,
      note: raw.command.note,
      payment: raw.command.payment,
    });
    if (
      raw.id !== id ||
      command.retryId !== id ||
      !sameContent(raw.command, command) ||
      row.actor_id !== raw.actorId ||
      row.branch_id !== raw.branchId ||
      row.device_id !== raw.deviceId ||
      row.at_utc !== raw.atUtc ||
      row.payload_hash !== hash(command) ||
      raw.branchId !== identity.branch_id
    ) {
      throw new ExpenseError("expense_storage_unavailable");
    }
    instant(raw.atUtc);
    return freezeInventory({ ...raw, command });
  }

  #saved(tx: SqliteExecutor, id: string): SavedExpense {
    const row = tx.get("SELECT * FROM shop_expenses WHERE id=?", [id]);
    const identity = this.owner.identity(tx);
    if (!row || !identity)
      throw new ExpenseError("expense_storage_unavailable");
    const raw = saleFields(this.#open(row.evidence), [
      "id",
      "retryId",
      "reference",
      "counter",
      "date",
      "atUtc",
      "actorId",
      "deviceId",
      "branchId",
      "command",
    ]) as unknown as SavedExpense;
    const prepared = this.#prepared(tx, raw.retryId);
    const audit = tx.get("SELECT * FROM expense_audit WHERE expense_id=?", [
      id,
    ]);
    const resolution = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [
      raw.retryId,
    ]);
    if (
      !audit ||
      !resolution ||
      raw.id !== id ||
      raw.retryId !== row.retry_id ||
      raw.reference !== row.reference ||
      raw.counter !== row.counter ||
      raw.reference !== formatExpenseReference(raw.counter) ||
      raw.date !== row.date ||
      raw.date !== myanmarRateDate(raw.atUtc) ||
      raw.command.date !== raw.date ||
      raw.command.categoryCode !== row.category_code ||
      raw.branchId !== row.branch_id ||
      raw.branchId !== identity.branch_id ||
      raw.actorId !== row.actor_id ||
      raw.deviceId !== row.device_id ||
      raw.atUtc !== row.at_utc ||
      !sameContent(raw.command, prepared.command) ||
      audit.retry_id !== raw.retryId ||
      audit.payload_hash !== hash(raw.command) ||
      resolution.operation !== "committed" ||
      resolution.expense_id !== id ||
      resolution.actor_id !== raw.actorId ||
      resolution.at_utc !== raw.atUtc ||
      later(instant(prepared.atUtc), instant(raw.atUtc))
    ) {
      throw new ExpenseError("expense_storage_unavailable");
    }
    return freezeInventory(raw);
  }

  validatedExpenses(tx: SqliteExecutor = this.db): readonly SavedExpense[] {
    if (!this.#hasTable(tx)) return freezeInventory([]);
    const rows = tx.all(
      "SELECT id FROM shop_expenses ORDER BY at_utc DESC, id DESC",
    );
    if (rows.length > MAX_ROWS)
      throw new ExpenseError("expense_storage_unavailable");
    return freezeInventory(rows.map((row) => this.#saved(tx, String(row.id))));
  }

  bookTransactions(tx: SqliteExecutor = this.db): readonly BookTransaction[] {
    if (!this.#hasTable(tx)) return freezeInventory([]);
    return freezeInventory(
      this.validatedExpenses(tx).map((exp) => expenseToBookTransaction(exp)),
    );
  }

  verifyRecovery(tx: SqliteExecutor = this.db): number {
    if (!this.#hasTable(tx)) return 0;
    const identity = this.owner.identity(tx);
    const saved = this.validatedExpenses(tx);
    const pendingRows = tx.all("SELECT id FROM expense_pending");
    if (pendingRows.length > MAX_ROWS)
      throw new ExpenseError("expense_storage_unavailable");
    for (const row of pendingRows) {
      const prepared = this.#prepared(tx, String(row.id));
      const res = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [
        prepared.id,
      ]);
      if (!res) continue;
      if (
        res.actor_id !== prepared.actorId ||
        later(instant(prepared.atUtc), instant(res.at_utc)) ||
        (identity?.clock_highwater &&
          later(instant(res.at_utc), instant(identity.clock_highwater)))
      ) {
        throw new ExpenseError("expense_storage_unavailable");
      }
      if (res.operation === "committed") {
        if (
          !saved.some(
            (s) => s.id === res.expense_id && s.retryId === prepared.id,
          )
        )
          throw new ExpenseError("expense_storage_unavailable");
      } else if (res.operation !== "abandoned" || res.expense_id !== null) {
        throw new ExpenseError("expense_storage_unavailable");
      }
    }
    const seq = tx.get(
      "SELECT next_counter FROM expense_sequence WHERE singleton=1",
    );
    if (!seq || typeof seq.next_counter !== "string")
      throw new ExpenseError("expense_storage_unavailable");
    const nextCounter = BigInt(seq.next_counter);
    if (nextCounter !== BigInt(saved.length) + 1n)
      throw new ExpenseError("expense_storage_unavailable");
    return saved.length;
  }

  async read(input: unknown, credential: string): Promise<ExpenseWorkspace> {
    this.#requireReadable();
    const fields = saleFields(input, ["date"]);
    const requestedDate = fields.date === null ? null : bookDate(fields.date);
    return this.#run("read_expenses", credential, (tx, _actor, at) => {
      if (!this.#hasTable(tx))
        throw new ExpenseError("expense_storage_unavailable");
      const today = myanmarRateDate(at);
      const selectedDate = requestedDate ?? today;
      const all = this.validatedExpenses(tx);
      const records = all.filter((item) => item.date === selectedDate);
      const pendingRows = tx.all(
        "SELECT id FROM expense_pending p WHERE NOT EXISTS(SELECT 1 FROM expense_resolutions r WHERE r.id=p.id) ORDER BY at_utc DESC",
      );
      const pending = pendingRows.map((row) =>
        this.#prepared(tx, String(row.id)),
      );
      let total = 0n;
      for (const record of records) {
        total += BigInt(record.command.totalMmk);
      }
      return freezeInventory({
        enabled: this.#canPost(tx),
        today,
        selectedDate,
        pending,
        records,
        totalMmk: total.toString(),
      });
    });
  }

  async prepare(input: unknown, credential: string): Promise<PreparedExpense> {
    this.#requireEnabled();
    const command = captureExpenseCommand(input);
    const payloadHash = hash(command);
    return this.#run(
      "write_expense",
      credential,
      (tx, actor, at) => {
        if (!this.#hasTable(tx))
          throw new ExpenseError("expense_storage_unavailable");
        if (!this.#canPost(tx)) throw new ExpenseError("expense_disabled");
        const today = myanmarRateDate(at);
        if (command.date !== today)
          throw new ExpenseError("expense_date_changed");
        const existing = tx.get("SELECT * FROM expense_pending WHERE id=?", [
          command.retryId,
        ]);
        if (existing) {
          if (
            existing.actor_id !== actor.staffId ||
            existing.payload_hash !== payloadHash
          ) {
            throw new ExpenseError("expense_conflict");
          }
          const res = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [
            command.retryId,
          ]);
          if (res) throw new ExpenseError("expense_conflict");
          return this.#prepared(tx, command.retryId);
        }
        const openPending = tx.get(
          "SELECT id FROM expense_pending p WHERE NOT EXISTS(SELECT 1 FROM expense_resolutions r WHERE r.id=p.id)",
        );
        if (openPending) throw new ExpenseError("expense_pending");
        const count = tx.get("SELECT count(*) AS n FROM expense_pending")?.n;
        if (typeof count === "bigint" && count >= BigInt(MAX_ROWS))
          throw new ExpenseError("expense_storage_unavailable");
        const prepared: PreparedExpense = freezeInventory({
          id: command.retryId,
          command,
          atUtc: at,
          actorId: actor.staffId,
          deviceId: actor.deviceId,
          branchId: actor.branchId,
        });
        tx.run("INSERT INTO expense_pending VALUES(?,?,?,?,?,?,?)", [
          prepared.id,
          prepared.actorId,
          prepared.branchId,
          prepared.deviceId,
          prepared.atUtc,
          payloadHash,
          this.#seal(prepared),
        ]);
        return prepared;
      },
      () => true,
    );
  }

  async commit(
    idInput: unknown,
    reviewed: unknown,
    credential: string,
  ): Promise<SavedExpense> {
    this.#requireEnabled();
    if (reviewed !== true) throw new ExpenseError("invalid_expense_input");
    const retryId = bookId(idInput);
    return this.#run(
      "write_expense",
      credential,
      (tx, actor, at) => {
        if (!this.#hasTable(tx))
          throw new ExpenseError("expense_storage_unavailable");
        if (!this.#canPost(tx)) throw new ExpenseError("expense_disabled");
        const prepared = this.#prepared(tx, retryId);
        const existingRes = tx.get(
          "SELECT * FROM expense_resolutions WHERE id=?",
          [retryId],
        );
        if (existingRes) {
          if (
            existingRes.operation === "committed" &&
            typeof existingRes.expense_id === "string"
          ) {
            return this.#saved(tx, existingRes.expense_id);
          }
          throw new ExpenseError("expense_conflict");
        }
        const today = myanmarRateDate(at);
        if (prepared.command.date !== today)
          throw new ExpenseError("expense_date_changed");
        const seqRow = tx.get(
          "SELECT next_counter FROM expense_sequence WHERE singleton=1",
        );
        if (!seqRow || typeof seqRow.next_counter !== "string")
          throw new ExpenseError("expense_storage_unavailable");
        const counter = seqRow.next_counter;
        const nextCounter = (BigInt(counter) + 1n).toString();
        const reference = formatExpenseReference(counter);
        const expenseId = randomUUID();
        const saved: SavedExpense = freezeInventory({
          id: expenseId,
          retryId: prepared.id,
          reference,
          counter,
          date: today,
          atUtc: at,
          actorId: actor.staffId,
          deviceId: actor.deviceId,
          branchId: actor.branchId,
          command: prepared.command,
        });
        tx.run("UPDATE expense_sequence SET next_counter=? WHERE singleton=1", [
          nextCounter,
        ]);
        tx.run("INSERT INTO shop_expenses VALUES(?,?,?,?,?,?,?,?,?,?,?)", [
          saved.id,
          saved.retryId,
          saved.reference,
          saved.counter,
          saved.date,
          saved.command.categoryCode,
          saved.branchId,
          saved.actorId,
          saved.deviceId,
          saved.atUtc,
          this.#seal(saved),
        ]);
        tx.run("INSERT INTO expense_audit VALUES(?,?,?)", [
          saved.id,
          saved.retryId,
          hash(saved.command),
        ]);
        tx.run("INSERT INTO expense_resolutions VALUES(?,?,?,?,?)", [
          saved.retryId,
          "committed",
          saved.id,
          actor.staffId,
          at,
        ]);
        return this.#saved(tx, saved.id);
      },
      () => true,
    );
  }

  async recover(
    idInput: unknown,
    credential: string,
  ): Promise<ExpenseRecovery> {
    this.#requireReadable();
    const retryId = bookId(idInput);
    return this.#run("read_expenses", credential, (tx) => {
      if (!this.#hasTable(tx))
        throw new ExpenseError("expense_storage_unavailable");
      const pending = tx.get("SELECT id FROM expense_pending WHERE id=?", [
        retryId,
      ]);
      if (!pending) return freezeInventory({ status: "missing" as const });
      const res = tx.get("SELECT * FROM expense_resolutions WHERE id=?", [
        retryId,
      ]);
      if (!res) {
        return freezeInventory({
          status: "pending" as const,
          prepared: this.#prepared(tx, retryId),
        });
      }
      if (res.operation === "committed" && typeof res.expense_id === "string") {
        return freezeInventory({
          status: "committed" as const,
          record: this.#saved(tx, res.expense_id),
        });
      }
      return freezeInventory({ status: "abandoned" as const });
    });
  }

  async abandon(idInput: unknown, credential: string): Promise<boolean> {
    this.#requireEnabled();
    const retryId = bookId(idInput);
    return this.#run(
      "abandon_expense",
      credential,
      (tx, actor, at) => {
        if (!this.#hasTable(tx))
          throw new ExpenseError("expense_storage_unavailable");
        const prepared = this.#prepared(tx, retryId);
        const existingRes = tx.get(
          "SELECT * FROM expense_resolutions WHERE id=?",
          [prepared.id],
        );
        if (existingRes) {
          if (existingRes.operation === "abandoned") return true;
          throw new ExpenseError("expense_conflict");
        }
        tx.run("INSERT INTO expense_resolutions VALUES(?,?,?,?,?)", [
          prepared.id,
          "abandoned",
          null,
          actor.staffId,
          at,
        ]);
        return true;
      },
      () => true,
    );
  }
}
