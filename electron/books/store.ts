import type { CustomerBuybackStore } from "../buyback/store.js";
import type { ShopExpenseStore } from "../expenses/store.js";
import { createHash, randomUUID } from "node:crypto";
import {
  BookError,
  bookDate,
  bookFail,
  bookFields,
  bookId,
  bookText,
  captureBookCommand,
  expectedBookCash,
  totalBookTransactions,
  type BookCommand,
  type BookTransaction,
} from "../../src/core/operations/dailyBooks.js";
import type { OperationsBookDayInput } from "../../src/core/operations/operationsDesk.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { instant, later } from "../../src/core/gold/shopRateEvidence.js";
import { pawnSerialize } from "../pawn/store.js";
import type {
  BookDay,
  BookEvent,
  BookOutcome,
  BookPrepared,
  BookRecovery,
  BookSnapshot,
  BookWorkspace,
} from "../../src/services/dailyBooks.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type {
  JewelrySaleStore,
  SaleEvidenceProtection,
} from "../sales/store.js";
import type { PawnStore } from "../pawn/store.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
  SqliteTransaction,
} from "../storage/sqlite.js";

function serialize(v: unknown): string {
  const s = JSON.stringify(v);
  if (typeof s !== "string" || Buffer.byteLength(s) > 262144)
    return bookFail("book_storage_unavailable");
  return s;
}
const digest = (v: unknown) =>
  createHash("sha256").update(serialize(v)).digest("hex");
const sameContent = (a: unknown, b: unknown) =>
  pawnSerialize(a) === pawnSerialize(b);
function text(row: SqliteRow, k: string): string {
  if (typeof row[k] !== "string") return bookFail("book_storage_unavailable");
  return row[k];
}
/** One synchronous final owner/state/write boundary. All public inputs captured before scrypt. */
export class DailyBooksStore {
  constructor(
    readonly connection: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly sales: JewelrySaleStore,
    readonly pawns: PawnStore,
    readonly protection: SaleEvidenceProtection,
    readonly developmentLab: boolean,
    readonly restoredReadOnly = false,
    readonly buybacks?: CustomerBuybackStore,
    readonly expenses?: ShopExpenseStore,
  ) {}
  get enabled() {
    return this.owner.posting?.canPost() ?? this.developmentLab;
  }
  #enabled() {
    if (!this.enabled) return bookFail("book_disabled");
  }
  #readable() {
    if (
      !this.developmentLab &&
      !this.restoredReadOnly &&
      !this.owner.posting?.canRead()
    )
      return bookFail("book_disabled");
  }
  #seal(v: unknown) {
    return this.protection.seal(serialize(v));
  }
  #open(v: unknown): unknown {
    if (!(v instanceof Uint8Array) || v.length > 262144)
      return bookFail("book_storage_unavailable");
    const s = this.protection.open(v);
    if (Buffer.byteLength(s) > 262144)
      return bookFail("book_storage_unavailable");
    return JSON.parse(s) as unknown;
  }
  async #run<T>(
    operation: "read_books" | "write_books" | "abandon_books",
    passphrase: string,
    body: (tx: SqliteTransaction, actor: AuthenticatedContext, at: string) => T,
    final?: (v: T, at: string, tx: SqliteTransaction) => boolean,
  ): Promise<T> {
    try {
      return await this.owner.run(
        operation,
        passphrase,
        body as (
          tx: SqliteTransaction,
          a: AuthenticatedContext,
          at: string,
        ) => T extends PromiseLike<unknown> ? never : T,
        final,
      );
    } catch (e) {
      if (e instanceof BookError || e instanceof AuthorizationDeniedError)
        throw e;
      if (e instanceof LocalOwnerFailure)
        return bookFail(
          e.code === "clock_blocked"
            ? "book_clock_blocked"
            : "authorization_denied",
        );
      return bookFail("book_storage_unavailable");
    }
  }
  #sources(tx: SqliteExecutor) {
    return [
      ...this.sales.bookTransactions(tx),
      ...this.pawns.bookTransactions(tx),
      ...(this.buybacks?.bookTransactions(tx) ?? []),
      ...(this.expenses?.bookTransactions(tx) ?? []),
    ].sort(
      (a, b) => a.atUtc.localeCompare(b.atUtc) || a.id.localeCompare(b.id),
    );
  }
  #snapshot(
    date: string,
    events: readonly BookEvent[],
    entries: readonly BookTransaction[],
  ): BookSnapshot {
    const source = entries.filter((e) => myanmarRateDate(e.atUtc) === date);
    if (source.length > 2000 || events.length > 1000)
      return bookFail("book_storage_unavailable");
    const opening =
      events.find((e) => e.command.operation === "open")?.command.amount ??
      null;
    const cashEvents = events.filter(
      (e) =>
        e.command.operation === "cash_in" || e.command.operation === "cash_out",
    );
    const sum = (kind: string) =>
      cashEvents
        .filter((e) => e.command.operation === kind)
        .reduce((n, e) => n + BigInt(e.command.amount), 0n)
        .toString();
    const totals = totalBookTransactions(source),
      cashIn = sum("cash_in"),
      cashOut = sum("cash_out"),
      sourceIds = source.map((e) => e.id),
      sourceDigest = digest(source);
    return freezeInventory({
      date,
      revision: String(events.length),
      sourceIds,
      sourceDigest,
      opening,
      cashIn,
      cashOut,
      totals,
      expected:
        opening === null
          ? null
          : expectedBookCash(opening, totals, cashIn, cashOut),
      basis: digest({
        date,
        opening,
        cashIn,
        cashOut,
        totals,
        sourceIds,
        sourceDigest,
        cashEvents: cashEvents.map((e) => e.id),
      }),
    });
  }
  #check(command: BookCommand, s: BookSnapshot) {
    if (
      command.expectedBasis !== s.basis ||
      command.expectedRevision !== s.revision
    )
      return bookFail("book_stale");
    if (command.operation === "open" ? s.opening !== null : s.opening === null)
      return bookFail("book_unavailable");
    if (BigInt(s.revision) >= 1000n)
      return bookFail("book_storage_unavailable");
  }
  #history(
    tx: SqliteExecutor,
    entries: readonly BookTransaction[],
  ): BookEvent[] {
    const rows = tx.all("SELECT * FROM book_events ORDER BY date,revision"),
      result: BookEvent[] = [];
    if (rows.length > 100000) return bookFail("book_storage_unavailable");
    const identity = this.owner.identity(tx);
    if (!identity) return bookFail("book_storage_unavailable");
    const sources = new Map(entries.map((e) => [e.id, e]));
    for (const row of rows) {
      const raw = this.#open(row.evidence) as BookEvent;
      const command = captureBookCommand(raw.command),
        date = bookDate(row.date);
      const before = raw.before;
      if (
        !before ||
        !Array.isArray(before.sourceIds) ||
        before.sourceIds.length > 2000 ||
        new Set(before.sourceIds).size !== before.sourceIds.length
      )
        return bookFail("book_storage_unavailable");
      const selected = before.sourceIds.map((id) => {
        const e = sources.get(id);
        if (
          !e ||
          myanmarRateDate(e.atUtc) !== date ||
          later(instant(e.atUtc), instant(text(row, "at_utc")))
        )
          return bookFail("book_storage_unavailable");
        return e;
      });
      const s = this.#snapshot(
        date,
        result.filter((e) => e.command.date === date),
        selected,
      );
      this.#check(command, s);
      const expected: BookEvent = {
        id: bookId(row.id),
        revision: String(row.revision),
        command,
        actorId: text(identity, "owner_id"),
        deviceId: text(identity, "device_id"),
        branchId: text(identity, "branch_id"),
        atUtc: text(row, "at_utc"),
        before: s,
        discrepancy:
          command.operation === "close"
            ? (BigInt(command.amount) - BigInt(s.expected!)).toString()
            : null,
      };
      const audit = tx.get("SELECT * FROM book_audit WHERE event_id=?", [
        expected.id,
      ]);
      const resolution = tx.get("SELECT * FROM book_resolutions WHERE id=?", [
        command.retryId,
      ]);
      if (
        !sameContent(raw, expected) ||
        expected.revision !== String(BigInt(s.revision) + 1n) ||
        row.operation !== command.operation ||
        command.date !== date ||
        myanmarRateDate(expected.atUtc) !== date ||
        row.actor_id !== expected.actorId ||
        row.device_id !== expected.deviceId ||
        row.branch_id !== expected.branchId ||
        !audit ||
        audit.retry_id !== command.retryId ||
        audit.payload_hash !== digest(command) ||
        resolution?.operation !== "committed" ||
        resolution.event_id !== expected.id ||
        resolution.at_utc !== expected.atUtc
      )
        return bookFail("book_storage_unavailable");
      result.push(freezeInventory(expected));
    }
    if (
      tx.get("SELECT count(*) AS n FROM book_audit")?.n !==
        BigInt(result.length) ||
      tx.get(
        "SELECT count(*) AS n FROM book_resolutions WHERE operation='committed'",
      )?.n !== BigInt(result.length)
    )
      return bookFail("book_storage_unavailable");
    return result;
  }
  #pending(tx: SqliteExecutor, id: string): BookPrepared {
    const row = tx.get("SELECT * FROM book_pending WHERE id=?", [id]),
      identity = this.owner.identity(tx);
    if (!row || !identity) return bookFail("book_unavailable");
    const raw = this.#open(row.evidence) as BookPrepared,
      command = captureBookCommand(raw.command);
    if (
      raw.id !== id ||
      command.retryId !== id ||
      digest(command) !== row.payload_hash ||
      row.actor_id !== identity.owner_id ||
      row.branch_id !== identity.branch_id ||
      row.device_id !== identity.device_id ||
      command.expectedBasis !== raw.snapshot.basis ||
      command.expectedRevision !== raw.snapshot.revision ||
      command.date !== myanmarRateDate(text(row, "at_utc"))
    )
      return bookFail("book_storage_unavailable");
    return freezeInventory({ ...raw, command });
  }
  #validatePrepared(
    tx: SqliteExecutor,
    p: BookPrepared,
    events: readonly BookEvent[],
    entries: readonly BookTransaction[],
  ) {
    const at = text(
        tx.get("SELECT at_utc FROM book_pending WHERE id=?", [p.id])!,
        "at_utc",
      ),
      s = p.snapshot;
    if (
      !s ||
      !Array.isArray(s.sourceIds) ||
      s.sourceIds.length > 2000 ||
      new Set(s.sourceIds).size !== s.sourceIds.length ||
      BigInt(p.command.expectedRevision) > 1000n
    )
      return bookFail("book_storage_unavailable");
    const map = new Map(entries.map((e) => [e.id, e]));
    const selected = s.sourceIds.map((id) => {
      const e = map.get(id);
      if (
        !e ||
        myanmarRateDate(e.atUtc) !== p.command.date ||
        later(instant(e.atUtc), instant(at))
      )
        return bookFail("book_storage_unavailable");
      return e;
    });
    const earlier = events.filter(
      (e) =>
        e.command.date === p.command.date &&
        BigInt(e.revision) <= BigInt(p.command.expectedRevision),
    );
    if (earlier.some((e) => later(instant(e.atUtc), instant(at))))
      return bookFail("book_storage_unavailable");
    const actual = this.#snapshot(p.command.date, earlier, selected);
    this.#check(p.command, actual);
    if (!sameContent(s, actual)) return bookFail("book_storage_unavailable");
  }
  #recovery(
    tx: SqliteExecutor,
    id: string,
    events: readonly BookEvent[],
    entries: readonly BookTransaction[],
    at: string,
  ): BookRecovery {
    const p = this.#pending(tx, id),
      r = tx.get("SELECT * FROM book_resolutions WHERE id=?", [id]);
    this.#validatePrepared(tx, p, events, entries);
    if (r) {
      const pending = tx.get("SELECT * FROM book_pending WHERE id=?", [id])!,
        resolvedAt = instant(text(r, "at_utc"));
      if (
        r.actor_id !== pending.actor_id ||
        later(instant(text(pending, "at_utc")), resolvedAt) ||
        later(resolvedAt, instant(this.owner.identity(tx)?.clock_highwater))
      )
        return bookFail("book_storage_unavailable");
      if (r.operation === "abandoned") {
        if (r.event_id !== null) return bookFail("book_storage_unavailable");
        return freezeInventory({ status: "abandoned" });
      }
      if (r.operation !== "committed")
        return bookFail("book_storage_unavailable");
      const event = events.find((e) => e.id === r.event_id);
      if (
        !event ||
        !sameContent(event.command, p.command) ||
        !sameContent(event.before, p.snapshot)
      )
        return bookFail("book_storage_unavailable");
      return freezeInventory({
        status: "committed",
        outcome: { replayed: true, event },
      });
    }
    const current = this.#snapshot(
      p.command.date,
      events.filter((e) => e.command.date === p.command.date),
      entries,
    );
    return freezeInventory({
      status: "prepared",
      prepared: p,
      available:
        p.command.date === myanmarRateDate(at) &&
        sameContent(current, p.snapshot),
    });
  }
  verifyRecovery(tx: SqliteExecutor = this.connection) {
    const entries = this.#sources(tx),
      events = this.#history(tx, entries),
      rows = tx.all("SELECT * FROM book_pending");
    if (rows.length > 100000) return bookFail("book_storage_unavailable");
    let unresolved = 0;
    const highwater = instant(this.owner.identity(tx)?.clock_highwater);
    for (const row of rows) {
      const p = this.#pending(tx, text(row, "id"));
      this.#validatePrepared(tx, p, events, entries);
      if (later(instant(text(row, "at_utc")), highwater))
        return bookFail("book_storage_unavailable");
      const r = tx.get("SELECT * FROM book_resolutions WHERE id=?", [p.id]);
      if (!r) {
        unresolved++;
        continue;
      }
      this.#recovery(tx, p.id, events, entries, text(r, "at_utc"));
    }
    if (
      unresolved > 1 ||
      tx.get("SELECT count(*) AS n FROM book_resolutions")?.n !==
        BigInt(rows.length - unresolved)
    )
      return bookFail("book_storage_unavailable");
    for (const e of events)
      if (later(instant(e.atUtc), highwater))
        return bookFail("book_storage_unavailable");
    return freezeInventory({
      events: events.length,
      pendingCount: unresolved,
      lastAtUtc: events.at(-1)?.atUtc ?? null,
    });
  }
  /** Trusted transaction-scoped day projections for Operations Desk v1. */
  daySummaries(
    tx: SqliteExecutor,
    dates: readonly string[],
    today: string,
  ): readonly OperationsBookDayInput[] {
    this.verifyRecovery(tx);
    const validToday = bookDate(today);
    const entries = this.#sources(tx),
      events = this.#history(tx, entries);
    const availableDates = [
      ...new Set([
        validToday,
        ...events.map((e) => e.command.date),
        ...entries.map((e) => myanmarRateDate(e.atUtc)),
      ]),
    ]
      .sort()
      .reverse();
    return freezeInventory(
      dates.map((rawDate) => {
        const date = bookDate(rawDate);
        const dayEvents = events.filter((e) => e.command.date === date);
        const dayEntries = entries.filter(
          (e) => myanmarRateDate(e.atUtc) === date,
        );
        const snapshot = this.#snapshot(date, dayEvents, entries);
        const lastClose =
          dayEvents.filter((e) => e.command.operation === "close").at(-1) ??
          null;
        return {
          date,
          snapshot,
          entries: dayEntries,
          events: dayEvents,
          lastClose,
          closeStale: !!lastClose && lastClose.before.basis !== snapshot.basis,
          availableDates,
        };
      }),
    );
  }
  async read(input: unknown, passphrase: string): Promise<BookWorkspace> {
    this.#readable();
    const d = bookFields(input, ["date", "search", "pendingId"]),
      date = d.date === null ? null : bookDate(d.date),
      search = bookText(d.search, 160, true).toLocaleLowerCase(),
      pendingId = d.pendingId === null ? null : bookId(d.pendingId);
    return this.#run("read_books", passphrase, (tx, _actor, at) => {
      this.verifyRecovery(tx);
      const entries = this.#sources(tx),
        events = this.#history(tx, entries),
        today = myanmarRateDate(at),
        selected = date ?? today;
      const dayEvents = events.filter((e) => e.command.date === selected),
        snapshot = this.#snapshot(selected, dayEvents, entries),
        lastClose =
          dayEvents.filter((e) => e.command.operation === "close").at(-1) ??
          null;
      const matching = entries.filter(
        (e) =>
          myanmarRateDate(e.atUtc) === selected &&
          [e.reference, e.customer, e.item]
            .join(" ")
            .toLocaleLowerCase()
            .includes(search),
      );
      const unresolved = tx.get(
        "SELECT p.id FROM book_pending p LEFT JOIN book_resolutions r ON r.id=p.id WHERE r.id IS NULL",
      );
      const id = unresolved ? text(unresolved, "id") : pendingId;
      const day: BookDay = {
        snapshot,
        events: dayEvents,
        entries: matching.slice(0, 50),
        entryCount: matching.length,
        lastClose,
        closeStale: !!lastClose && lastClose.before.basis !== snapshot.basis,
      };
      return freezeInventory({
        today,
        ...(this.owner.posting
          ? { postingEnabled: this.owner.posting.canPost(tx) }
          : {}),
        locked:
          tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
            ?.locked !== 0n,
        day,
        dates: [
          ...new Set([
            today,
            ...events.map((e) => e.command.date),
            ...entries.map((e) => myanmarRateDate(e.atUtc)),
          ]),
        ]
          .sort()
          .reverse(),
        pending: id ? this.#recovery(tx, id, events, entries, at) : null,
      });
    });
  }
  async prepare(input: unknown, passphrase: string): Promise<BookPrepared> {
    this.#enabled();
    const command = captureBookCommand(input);
    return this.#run(
      "write_books",
      passphrase,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        const entries = this.#sources(tx),
          events = this.#history(tx, entries);
        const existing = tx.get("SELECT id FROM book_pending WHERE id=?", [
          command.retryId,
        ]);
        if (existing) {
          const prior = this.#pending(tx, command.retryId);
          if (!sameContent(command, prior.command))
            return bookFail("book_stale");
          return prior;
        }
        if (
          tx.get(
            "SELECT p.id FROM book_pending p LEFT JOIN book_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          )
        )
          return bookFail("book_pending");
        if (tx.get("SELECT count(*) AS n FROM book_pending")!.n === 100000n)
          return bookFail("book_storage_unavailable");
        if (command.date !== myanmarRateDate(at))
          return bookFail("book_date_changed");
        const snapshot = this.#snapshot(
          command.date,
          events.filter((e) => e.command.date === command.date),
          entries,
        );
        this.#check(command, snapshot);
        const result = freezeInventory({
          id: command.retryId,
          command,
          snapshot,
        });
        tx.run("INSERT INTO book_pending VALUES(?,?,?,?,?,?,?)", [
          result.id,
          actor.staffId,
          actor.deviceId,
          actor.branchId,
          at,
          digest(command),
          this.#seal(result),
        ]);
        return result;
      },
      (v, at) => {
        if (v.command.date !== myanmarRateDate(at))
          return bookFail("book_date_changed");
        return true;
      },
    );
  }
  async recover(input: unknown, passphrase: string): Promise<BookRecovery> {
    this.#readable();
    const id = bookId(input);
    return this.#run("read_books", passphrase, (tx, _a, at) => {
      this.verifyRecovery(tx);
      const entries = this.#sources(tx);
      return this.#recovery(tx, id, this.#history(tx, entries), entries, at);
    });
  }
  async commit(
    input: unknown,
    reviewed: unknown,
    passphrase: string,
  ): Promise<BookOutcome> {
    this.#enabled();
    const id = bookId(input);
    if (reviewed !== true) return bookFail();
    return this.#run(
      "write_books",
      passphrase,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        const entries = this.#sources(tx),
          events = this.#history(tx, entries),
          recovery = this.#recovery(tx, id, events, entries, at);
        if (recovery.status === "committed") return recovery.outcome;
        if (recovery.status === "abandoned")
          return bookFail("book_unavailable");
        if (!recovery.available) return bookFail("book_stale");
        const { command, snapshot } = recovery.prepared;
        const event: BookEvent = freezeInventory({
          id: randomUUID(),
          revision: String(BigInt(snapshot.revision) + 1n),
          command,
          actorId: actor.staffId,
          branchId: actor.branchId,
          deviceId: actor.deviceId,
          atUtc: at,
          before: snapshot,
          discrepancy:
            command.operation === "close"
              ? (BigInt(command.amount) - BigInt(snapshot.expected!)).toString()
              : null,
        });
        tx.run("INSERT INTO book_events VALUES(?,?,?,?,?,?,?,?,?)", [
          event.id,
          command.date,
          BigInt(event.revision),
          command.operation,
          at,
          actor.staffId,
          actor.deviceId,
          actor.branchId,
          this.#seal(event),
        ]);
        tx.run("INSERT INTO book_audit VALUES(?,?,?)", [
          event.id,
          id,
          digest(command),
        ]);
        tx.run("INSERT INTO book_resolutions VALUES(?,'committed',?,?,?)", [
          id,
          event.id,
          actor.staffId,
          at,
        ]);
        return freezeInventory({ replayed: false, event });
      },
      (v, at) => {
        if (!v.replayed && v.event.command.date !== myanmarRateDate(at))
          return bookFail("book_date_changed");
        return !v.replayed;
      },
    );
  }
  async abandon(input: unknown, passphrase: string) {
    this.#readable();
    const id = bookId(input);
    return this.#run("abandon_books", passphrase, (tx, actor, at) => {
      this.verifyRecovery(tx);
      this.#pending(tx, id);
      if (tx.get("SELECT id FROM book_resolutions WHERE id=?", [id]))
        return bookFail("book_stale");
      tx.run("INSERT INTO book_resolutions VALUES(?,'abandoned',NULL,?,?)", [
        id,
        actor.staffId,
        at,
      ]);
      return { abandoned: true as const };
    });
  }
}
