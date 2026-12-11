import { randomUUID } from "node:crypto";
import {
  captureCorrectionCommand,
  CorrectionError,
  correctionFail,
  planOwnerCorrection,
  type CorrectionContext,
  type CorrectionKind,
  type CorrectionRecord,
} from "../../src/core/operations/ownerCorrections.js";
import {
  bookFields,
  bookId,
  bookText,
} from "../../src/core/operations/dailyBooks.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { instant, later } from "../../src/core/gold/shopRateEvidence.js";
import type {
  CorrectionPrepared,
  CorrectionRecovery,
  CorrectionWorkspace,
} from "../../src/services/ownerCorrections.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type {
  SqliteExecutor,
  SqliteTransaction,
  SqliteConnection,
} from "../storage/sqlite.js";
import type {
  JewelrySaleStore,
  SaleEvidenceProtection,
} from "../sales/store.js";
import type { PawnStore } from "../pawn/store.js";
import type { ShopExpenseStore } from "../expenses/store.js";
import {
  correctionJson,
  correctionDigest,
  correctionSame,
  correctionOpen,
  correctionRecords,
  correctionFields,
} from "./evidence.js";
type Sync<T> = T extends PromiseLike<unknown> ? never : T;
export class OwnerCorrectionsStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly sales: JewelrySaleStore,
    readonly pawns: PawnStore,
    readonly protection: SaleEvidenceProtection,
    readonly lab: boolean,
    readonly restoredReadOnly = false,
    readonly expenses?: ShopExpenseStore,
  ) {}
  get enabled() {
    return this.owner.posting?.canPost() ?? this.lab;
  }
  #enabled() {
    if (!this.enabled) return correctionFail("correction_unavailable");
  }
  #readable() {
    if (!this.lab && !this.restoredReadOnly && !this.owner.posting?.canRead())
      return correctionFail("correction_unavailable");
  }
  async #run<T>(
    operation: "read_corrections" | "write_corrections" | "abandon_corrections",
    credential: string,
    body: (
      tx: SqliteTransaction,
      a: AuthenticatedContext,
      at: string,
    ) => Sync<T>,
    final?: (v: T, at: string, tx: SqliteTransaction) => boolean,
  ): Promise<T> {
    try {
      return await this.owner.run<T>(operation, credential, body, final);
    } catch (e) {
      if (e instanceof CorrectionError || e instanceof AuthorizationDeniedError)
        throw e;
      if (e instanceof LocalOwnerFailure)
        return correctionFail("authorization_denied");
      return correctionFail("correction_storage_unavailable");
    }
  }
  #context(
    tx: SqliteExecutor,
    kind: CorrectionKind,
    id: string,
    through?: string,
  ): CorrectionContext {
    if (kind === "expense") {
      if (!this.expenses) return correctionFail("correction_unavailable");
      return this.expenses.correctionContext(tx, id, through);
    }
    return kind === "sale"
      ? this.sales.correctionContext(tx, id, through)
      : this.pawns.correctionContext(tx, id, through);
  }
  #prepared(tx: SqliteExecutor, id: string): CorrectionPrepared {
    const row = tx.get("SELECT * FROM correction_pending WHERE id=?", [id]),
      identity = this.owner.identity(tx);
    if (!row || !identity) return correctionFail("correction_unavailable");
    const p = correctionFields(correctionOpen(row.evidence, this.protection), [
        "id",
        "command",
        "context",
        "plan",
      ]) as unknown as CorrectionPrepared,
      c = captureCorrectionCommand(p.command),
      context = this.#context(tx, c.kind, c.targetId, p.context.revision);
    if (
      p.id !== id ||
      c.retryId !== id ||
      c.expectedBasis !== correctionDigest(context) ||
      !correctionSame(p.context, context) ||
      !correctionSame(
        p.plan,
        planOwnerCorrection(context, c, String(row.at_utc)),
      ) ||
      row.payload_hash !== correctionDigest(c) ||
      row.actor_id !== identity.owner_id ||
      row.branch_id !== identity.branch_id ||
      row.device_id !== identity.device_id
    )
      return correctionFail("correction_storage_unavailable");
    return freezeInventory({ ...p, command: c });
  }
  #recovery(tx: SqliteExecutor, id: string, at: string): CorrectionRecovery {
    const p = this.#prepared(tx, id),
      r = tx.get("SELECT * FROM correction_resolutions WHERE id=?", [id]),
      row = tx.get("SELECT * FROM correction_pending WHERE id=?", [id])!;
    if (r) {
      if (
        r.actor_id !== row.actor_id ||
        later(instant(row.at_utc), instant(r.at_utc)) ||
        later(
          instant(r.at_utc),
          instant(this.owner.identity(tx)?.clock_highwater),
        )
      )
        return correctionFail("correction_storage_unavailable");
      if (r.operation === "abandoned" && r.record_id === null)
        return freezeInventory({ status: "abandoned" });
      const record = correctionRecords(
        tx,
        this.protection,
        p.command.kind,
        p.command.targetId,
      ).find((e) => e.id === r.record_id);
      if (
        r.operation !== "committed" ||
        !record ||
        !correctionSame(record.command, p.command) ||
        !correctionSame(record.context, p.context) ||
        !correctionSame(record.plan, p.plan)
      )
        return correctionFail("correction_storage_unavailable");
      return freezeInventory({ status: "committed", record });
    }
    return freezeInventory({
      status: "prepared",
      prepared: p,
      available:
        p.command.date === myanmarRateDate(at) &&
        correctionSame(
          p.context,
          this.#context(tx, p.command.kind, p.command.targetId),
        ),
    });
  }
  verifyRecovery(tx: SqliteExecutor = this.db) {
    const highwater = String(this.owner.identity(tx)?.clock_highwater);
    instant(highwater);
    this.sales.bookTransactions(tx);
    this.pawns.verifyRecovery(tx);
    this.expenses?.verifyRecovery(tx);
    const rows = tx.all("SELECT * FROM correction_pending");
    if (rows.length > 100000)
      return correctionFail("correction_storage_unavailable");
    let unresolved = 0,
      committed = 0,
      stock = 0;
    let lastAtUtc: string | null = null;
    for (const row of rows) {
      const p = this.#prepared(tx, bookId(row.id));
      if (later(instant(row.at_utc), instant(highwater)))
        return correctionFail("correction_storage_unavailable");
      if (!tx.get("SELECT id FROM correction_resolutions WHERE id=?", [p.id])) {
        unresolved++;
        continue;
      }
      const r = this.#recovery(tx, p.id, highwater);
      if (r.status === "committed") {
        committed++;
        if (r.record.plan.stockRestored) stock++;
        if (
          lastAtUtc === null ||
          later(instant(r.record.atUtc), instant(lastAtUtc))
        )
          lastAtUtc = r.record.atUtc;
        // Full current projection replays and validates every prior correction against trusted sources.
        this.#context(tx, p.command.kind, p.command.targetId);
      }
    }
    if (
      unresolved > 1 ||
      tx.get("SELECT count(*) AS n FROM correction_resolutions")?.n !==
        BigInt(rows.length - unresolved) ||
      tx.get("SELECT count(*) AS n FROM correction_records")?.n !==
        BigInt(committed) ||
      tx.get("SELECT count(*) AS n FROM correction_audit")?.n !==
        BigInt(committed) ||
      tx.get("SELECT count(*) AS n FROM correction_stock")?.n !== BigInt(stock)
    )
      return correctionFail("correction_storage_unavailable");
    return freezeInventory({
      events: committed,
      pendingCount: unresolved,
      lastAtUtc,
    });
  }
  #buybackDependency(
    tx: SqliteExecutor,
    c: ReturnType<typeof captureCorrectionCommand>,
  ) {
    if (
      c.kind === "sale" &&
      c.operation === "reverse" &&
      tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='exchange_records'",
      ) &&
      tx.get("SELECT id FROM exchange_records WHERE sale_id=?", [c.targetId])
    )
      return correctionFail("correction_unavailable");
    if (
      c.kind === "sale" &&
      c.operation === "reverse" &&
      tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='buyback_records'",
      ) &&
      tx.get("SELECT id FROM buyback_records WHERE linked_sale_id=?", [
        c.targetId,
      ])
    )
      return correctionFail("correction_unavailable");
  }
  #otherPending(tx: SqliteExecutor) {
    for (const [pending, resolutions] of [
      ["pawn_pending", "pawn_pending_resolutions"],
      ["book_pending", "book_resolutions"],
      ...(tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='expense_pending'",
      )
        ? [["expense_pending", "expense_resolutions"] as const]
        : []),
    ])
      if (
        tx.get(
          `SELECT p.id FROM ${pending} p LEFT JOIN ${resolutions} r ON r.id=p.id WHERE r.id IS NULL`,
        )
      )
        return correctionFail("correction_unavailable");
  }
  async read(input: unknown, credential: string): Promise<CorrectionWorkspace> {
    this.#readable();
    const d = bookFields(input, ["kind", "reference", "pendingId"]);
    if (d.kind !== "sale" && d.kind !== "pawn" && d.kind !== "expense")
      return correctionFail();
    const kind = d.kind,
      reference = bookText(d.reference, 160, true),
      pointer = d.pendingId === null ? null : bookId(d.pendingId);
    return this.#run("read_corrections", credential, (tx, _a, at) => {
      this.verifyRecovery(tx);
      if (kind === "expense" && !this.expenses)
        return correctionFail("correction_unavailable");
      const row = reference
        ? tx.get(
            kind === "sale"
              ? "SELECT id FROM jewelry_sales WHERE reference=? OR id=?"
              : kind === "pawn"
                ? "SELECT id FROM pawn_contracts WHERE reference=? OR id=?"
                : "SELECT id FROM expense_records WHERE reference=? OR id=?",
            [reference, reference],
          )
        : null;
      if (reference && !row) return correctionFail("correction_unavailable");
      const context = row ? this.#context(tx, kind, String(row.id)) : null;
      const unresolved = tx.get(
          "SELECT p.id FROM correction_pending p LEFT JOIN correction_resolutions r ON r.id=p.id WHERE r.id IS NULL",
        ),
        id = unresolved ? String(unresolved.id) : pointer;
      return freezeInventory({
        today: myanmarRateDate(at),
        ...(this.owner.posting
          ? { postingEnabled: this.owner.posting.canPost(tx) }
          : {}),
        locked:
          tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
            ?.locked !== 0n,
        context,
        basis: context ? correctionDigest(context) : null,
        history: context
          ? correctionRecords(tx, this.protection, kind, context.targetId)
          : [],
        pending: id ? this.#recovery(tx, id, at) : null,
      });
    });
  }
  async prepare(
    input: unknown,
    credential: string,
  ): Promise<CorrectionPrepared> {
    this.#enabled();
    const c = captureCorrectionCommand(input);
    return this.#run(
      "write_corrections",
      credential,
      (tx, a, at) => {
        this.verifyRecovery(tx);
        this.#otherPending(tx);
        this.#buybackDependency(tx, c);
        if (
          tx.get("SELECT id FROM correction_pending WHERE id=?", [c.retryId])
        ) {
          const p = this.#prepared(tx, c.retryId);
          if (!correctionSame(p.command, c))
            return correctionFail("correction_stale");
          return p;
        }
        if (
          tx.get(
            "SELECT p.id FROM correction_pending p LEFT JOIN correction_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          ) ||
          (tx.get("SELECT count(*) AS n FROM correction_pending")
            ?.n as bigint) >= 100000n
        )
          return correctionFail("correction_unavailable");
        const context = this.#context(tx, c.kind, c.targetId);
        if (c.expectedBasis !== correctionDigest(context))
          return correctionFail("correction_stale");
        const p = freezeInventory({
          id: c.retryId,
          command: c,
          context,
          plan: planOwnerCorrection(context, c, at),
        });
        tx.run("INSERT INTO correction_pending VALUES(?,?,?,?,?,?,?)", [
          p.id,
          a.staffId,
          a.branchId,
          a.deviceId,
          at,
          correctionDigest(c),
          this.protection.seal(correctionJson(p)),
        ]);
        return p;
      },
      (p, at) => {
        if (p.command.date !== myanmarRateDate(at))
          return correctionFail("correction_stale");
        return true;
      },
    );
  }
  async recover(
    input: unknown,
    credential: string,
  ): Promise<CorrectionRecovery> {
    this.#readable();
    const id = bookId(input);
    return this.#run("read_corrections", credential, (tx, _a, at) => {
      this.verifyRecovery(tx);
      return this.#recovery(tx, id, at);
    });
  }
  async commit(
    input: unknown,
    reviewed: unknown,
    credential: string,
  ): Promise<CorrectionRecord> {
    this.#enabled();
    const id = bookId(input);
    if (reviewed !== true) return correctionFail();
    let replayed = false;
    return this.#run(
      "write_corrections",
      credential,
      (tx, a, at) => {
        this.verifyRecovery(tx);
        const r = this.#recovery(tx, id, at);
        if (
          (r.status === "committed"
            ? r.record.command
            : r.status === "prepared"
              ? r.prepared.command
              : null
          )?.operation === "reverse"
        )
          this.owner.requireFresh();
        if (r.status === "committed") {
          replayed = true;
          return r.record;
        }
        if (r.status !== "prepared" || !r.available)
          return correctionFail("correction_stale");
        this.#otherPending(tx);
        this.#buybackDependency(tx, r.prepared.command);
        const p = r.prepared,
          record: CorrectionRecord = freezeInventory({
            id: randomUUID(),
            command: p.command,
            context: p.context,
            plan: p.plan,
            actorId: a.staffId,
            branchId: a.branchId,
            deviceId: a.deviceId,
            atUtc: at,
          });
        tx.run("INSERT INTO correction_records VALUES(?,?,?,?,?,?,?,?,?,?)", [
          record.id,
          id,
          p.command.kind,
          p.command.targetId,
          BigInt(p.plan.revision),
          at,
          a.staffId,
          a.branchId,
          a.deviceId,
          this.protection.seal(correctionJson(record)),
        ]);
        tx.run("INSERT INTO correction_audit VALUES(?,?,?)", [
          record.id,
          id,
          correctionDigest(p.command),
        ]);
        tx.run(
          "INSERT INTO correction_resolutions VALUES(?,'committed',?,?,?)",
          [id, record.id, a.staffId, at],
        );
        if (p.plan.stockRestored && p.context.kind === "sale")
          tx.run("INSERT INTO correction_stock VALUES(?,?,?)", [
            record.id,
            p.command.targetId,
            p.context.sale.command.review.item.id,
          ]);
        return record;
      },
      (r, at) => {
        if (!replayed && r.command.date !== myanmarRateDate(at))
          return correctionFail("correction_stale");
        return !replayed;
      },
    );
  }
  async abandon(input: unknown, credential: string) {
    this.#readable();
    const id = bookId(input);
    return this.#run("abandon_corrections", credential, (tx, a, at) => {
      this.verifyRecovery(tx);
      this.#prepared(tx, id);
      if (tx.get("SELECT id FROM correction_resolutions WHERE id=?", [id]))
        return correctionFail("correction_stale");
      tx.run(
        "INSERT INTO correction_resolutions VALUES(?,'abandoned',NULL,?,?)",
        [id, a.staffId, at],
      );
      return { abandoned: true as const };
    });
  }
}
