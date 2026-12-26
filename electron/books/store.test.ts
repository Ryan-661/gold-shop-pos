import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SqliteConnection } from "../storage/sqlite";
import { APP_MIGRATIONS } from "../appMigrations";
import { GoldRateStore } from "../rates/store";
import { JewelrySaleStore } from "../sales/store";
import { PawnStore } from "../pawn/store";
import { DailyBooksStore } from "./store";
import { LocalOwnerAuthority } from "../localOwner";
import { independentTestProtection } from "../testing/recovery-fixtures";
import { pawnFixtureCommand } from "../../src/core/pawn/desk.test-support";
import type { BookCommand } from "../../src/core/operations/dailyBooks";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "../recovery/service";
import { decryptArchive, encryptArchive } from "../recovery/archive";
import { writeFileSync } from "node:fs";
const password = "synthetic-daily-books-owner-passphrase";
describe("owner-authorized atomic daily books", { timeout: 30000 }, () => {
  let dir: string,
    db: SqliteConnection,
    rates: GoldRateStore,
    sales: JewelrySaleStore,
    pawns: PawnStore,
    books: DailyBooksStore,
    millis: number;
  const protection = independentTestProtection(),
    clock = () => new Date(millis).toISOString(),
    tick = () => {
      millis += 2000;
    };
  function open() {
    db = new SqliteConnection(path.join(dir, "rates-v1.sqlite"));
    rates = new GoldRateStore(db, clock, APP_MIGRATIONS);
    sales = new JewelrySaleStore(db, rates.owner, rates, protection, true);
    pawns = new PawnStore(db, rates.owner, protection, true);
    books = new DailyBooksStore(
      db,
      rates.owner,
      sales,
      pawns,
      protection,
      true,
    );
  }
  async function read(date: string | null = null) {
    tick();
    return books.read({ date, search: "", pendingId: null }, password);
  }
  async function command(
    operation: BookCommand["operation"],
    amount: string,
    reason = "",
  ): Promise<BookCommand> {
    const w = await read();
    tick();
    return {
      retryId: randomUUID(),
      date: w.today,
      operation,
      amount,
      reason,
      expectedBasis: w.day.snapshot.basis,
      expectedRevision: w.day.snapshot.revision,
    };
  }
  async function save(
    operation: BookCommand["operation"],
    amount: string,
    reason = "",
  ) {
    const c = await command(operation, amount, reason);
    await books.prepare(c, password);
    tick();
    const out = await books.commit(c.retryId, true, password);
    tick();
    return { c, out };
  }
  function counts() {
    return [
      "book_events",
      "book_audit",
      "book_pending",
      "book_resolutions",
    ].map((t) => db.get(`SELECT count(*) AS n FROM ${t}`)!.n);
  }
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-books-test-"));
    millis = Date.parse("2026-01-01T05:00:00Z");
    open();
    await rates.enrollOwner(password);
    tick();
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  it("recovers a verified cancellation after a lost response and restart without posting or stranding the day", async () => {
    const c = await command("open", "1000");
    await books.prepare(c, password);
    tick();
    // Cancellation commits; the caller never receives its response.
    await books.abandon(c.retryId, password);
    const before = counts();
    expect(before).toEqual([0n, 0n, 1n, 1n]);
    for (const reopened of [false, true]) {
      if (reopened) {
        db.close();
        open();
      }
      tick();
      await expect(
        books.recover(c.retryId, "incorrect-test-password"),
      ).rejects.toThrow("authorization_denied");
      tick();
      expect(await books.recover(c.retryId, password)).toEqual({
        status: "abandoned",
      });
      tick();
      const w = await books.read(
        { date: null, search: "", pendingId: c.retryId },
        password,
      );
      expect(w.pending).toEqual({ status: "abandoned" });
      expect(w.day.snapshot.opening).toBeNull();
      tick();
      await expect(books.commit(c.retryId, true, password)).rejects.toThrow(
        "book_unavailable",
      );
      expect(counts()).toEqual(before);
    }
    await save("open", "2000");
    expect((await read()).day.snapshot.opening).toBe("2000");
  });
  it("saves explicit zero opening, movements/reasons, signed discrepancy and immutable repeated closes", async () => {
    expect((await read()).day.snapshot.expected).toBeNull();
    await save("open", "0");
    await save("cash_in", "1000", "TEST cash-in");
    await save("cash_out", "200", "TEST cash-out");
    const { out } = await save("close", "750"),
      w = await read();
    expect(out.event.discrepancy).toBe("-50");
    expect(w.day.snapshot.expected).toBe("800");
    expect(w.day.closeStale).toBe(false);
    await save("cash_in", "100", "later cash");
    expect((await read()).day.closeStale).toBe(true);
    expect((await read()).day.lastClose).toEqual(out.event);
    await save("close", "900");
    expect((await read()).day.closeStale).toBe(false);
    expect(
      db.get("SELECT count(*) AS n FROM book_events WHERE operation='close'")
        ?.n,
    ).toBe(2n);
    expect(() => db.run("UPDATE book_events SET date='2026-01-02'")).toThrow();
  });
  it.each([
    "missing",
    "changed_payload",
    "before_prepare",
    "after_highwater",
  ] as const)(
    "rejects %s cancellation evidence without releasing or posting the request",
    async (damage) => {
      const c = await command("open", "1000");
      await books.prepare(c, password);
      tick();
      await books.abandon(c.retryId, password);
      // Deliberate corruption in this owned synthetic database only.
      db.transaction((tx) => {
        if (damage === "missing") {
          tx.executeScript(
            "DROP TRIGGER book_resolutions_no_delete; DROP TRIGGER book_pending_no_delete;",
          );
          tx.run("DELETE FROM book_resolutions WHERE id=?", [c.retryId]);
          tx.run("DELETE FROM book_pending WHERE id=?", [c.retryId]);
        } else if (damage === "changed_payload") {
          tx.executeScript("DROP TRIGGER book_pending_no_update;");
          const row = tx.get("SELECT evidence FROM book_pending WHERE id=?", [
            c.retryId,
          ])!;
          const p = JSON.parse(protection.open(row.evidence as Uint8Array)) as {
            command: BookCommand;
          };
          p.command = { ...p.command, amount: "2000" };
          tx.run("UPDATE book_pending SET evidence=? WHERE id=?", [
            protection.seal(JSON.stringify(p)),
            c.retryId,
          ]);
        } else {
          tx.executeScript("DROP TRIGGER book_resolutions_no_update;");
          tx.run("UPDATE book_resolutions SET at_utc=? WHERE id=?", [
            damage === "before_prepare"
              ? "2025-12-31T00:00:00Z"
              : "2027-01-01T00:00:00Z",
            c.retryId,
          ]);
        }
      });
      const before = counts();
      db.close();
      open();
      const error =
        damage === "missing" ? "book_unavailable" : "book_storage_unavailable";
      tick();
      await expect(books.recover(c.retryId, password)).rejects.toThrow(error);
      tick();
      await expect(
        books.read({ date: null, search: "", pendingId: c.retryId }, password),
      ).rejects.toThrow(error);
      expect(counts()).toEqual(before);
    },
  );
  it("preserves original Myanmar-digit pawn evidence and historical book source checks through reopen", async () => {
    const c = {
      ...pawnFixtureCommand(),
      payment: {
        cash: "၁000000",
        tender: "၁000000",
        mmqr: "0",
        bank: "0",
        electronicVerified: false,
      },
    };
    await pawns.prepare(c, password);
    tick();
    await pawns.commit(c.retryId, true, password);
    tick();
    const r = {
      ...pawnFixtureCommand("redeem", 0, "1", "1020000"),
      retryId: randomUUID(),
      payment: {
        cash: "၁020000",
        tender: "၁020000",
        mmqr: "0",
        bank: "0",
        electronicVerified: false,
      },
    };
    await pawns.prepare(r, password);
    tick();
    await pawns.commit(r.retryId, true, password);
    await save("open", "2000000");
    await save("close", "2020000");
    const before = await read();
    expect(before.day.entries.map((e) => e.cash)).toEqual([
      "၁000000",
      "၁020000",
    ]);
    expect(before.day.snapshot.expected).toBe("2020000");
    const evidence = db.all("SELECT * FROM pawn_events ORDER BY rowid");
    db.close();
    open();
    const after = await read();
    expect(after.day).toEqual(before.day);
    expect(books.verifyRecovery().events).toBe(2);
    expect(db.all("SELECT * FROM pawn_events ORDER BY rowid")).toEqual(
      evidence,
    );
  });
  it("rejects unauthorized, malformed, duplicate opening and missing-opening actions without effects", async () => {
    const c = await command("open", "100");
    const before = counts();
    await expect(books.prepare(c, "incorrect-test-password")).rejects.toThrow(
      "authorization_denied",
    );
    expect(counts()).toEqual(before);
    tick();
    await expect(
      books.prepare({ ...c, amount: "1.5" }, password),
    ).rejects.toThrow("invalid_book_input");
    await expect(
      books.prepare({ ...c, operation: "cash_in", reason: "TEST" }, password),
    ).rejects.toThrow("book_unavailable");
    tick();
    await save("open", "100");
    const duplicate = await command("open", "100");
    await expect(books.prepare(duplicate, password)).rejects.toThrow(
      "book_unavailable",
    );
    const unknown = await command("cash_in", "5", "");
    await expect(books.prepare(unknown, password)).rejects.toThrow(
      "invalid_book_input",
    );
  });
  it("prepares without posting, binds retries, reauthenticates historical replay and persists through reopen", async () => {
    const c = await command("open", "9007199254740993");
    const p = await books.prepare(c, password);
    expect(counts()).toEqual([0n, 0n, 1n, 0n]);
    tick();
    await expect(
      books.prepare({ ...c, amount: "1" }, password),
    ).rejects.toThrow("book_stale");
    tick();
    db.close();
    open();
    const pending = await books.recover(p.id, password);
    expect(pending.status).toBe("prepared");
    expect(counts()[0]).toBe(0n);
    tick();
    const first = await books.commit(p.id, true, password);
    tick();
    await expect(
      books.commit(p.id, true, "incorrect-test-password"),
    ).rejects.toThrow("authorization_denied");
    tick();
    const replay = await books.commit(p.id, true, password);
    expect(replay).toEqual({ ...first, replayed: true });
    expect(counts()).toEqual([1n, 1n, 1n, 1n]);
    db.close();
    open();
    expect((await read()).day.snapshot.opening).toBe("9007199254740993");
  });
  it("rejects stale commands and never rebases pending close after later pawn payout", async () => {
    await save("open", "2000000");
    const c = await command("close", "2000000");
    await books.prepare(c, password);
    tick();
    const pawn = {
      ...pawnFixtureCommand(),
      retryId: randomUUID(),
      contractId: randomUUID(),
    };
    await pawns.prepare(pawn, password);
    tick();
    await pawns.commit(pawn.retryId, true, password);
    tick();
    const r = await books.recover(c.retryId, password);
    expect(r.status === "prepared" && r.available).toBe(false);
    tick();
    await expect(books.commit(c.retryId, true, password)).rejects.toThrow(
      "book_stale",
    );
    expect(counts()[0]).toBe(1n);
    tick();
    await books.abandon(c.retryId, password);
    tick();
    const w = await read();
    expect(w.day.snapshot.expected).toBe("1000000");
    expect(w.day.snapshot.totals.loanPayouts).toBe("1000000");
    expect(w.day.snapshot.totals.interestReceived).toBe("0");
  });
  it("rolls back each event/audit/resolution group and allows the exact retry", async () => {
    const c = await command("open", "500");
    await books.prepare(c, password);
    tick();
    for (const table of ["book_events", "book_audit", "book_resolutions"]) {
      db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER test_book_failure BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END;`,
        ),
      );
      await expect(books.commit(c.retryId, true, password)).rejects.toThrow(
        "book_storage_unavailable",
      );
      expect(counts()).toEqual([0n, 0n, 1n, 0n]);
      db.transaction((tx) =>
        tx.executeScript("DROP TRIGGER test_book_failure"),
      );
      tick();
    }
    expect((await books.commit(c.retryId, true, password)).replayed).toBe(
      false,
    );
  });
  it("preserves pending identity after denial; midnight expires new writes but permits historical replay", async () => {
    const first = await save("open", "100");
    const c = await command("cash_in", "10", "TEST");
    await books.prepare(c, password);
    tick();
    await expect(
      books.commit(c.retryId, true, "wrong-test-passphrase"),
    ).rejects.toThrow();
    tick();
    expect((await books.recover(c.retryId, password)).status).toBe("prepared");
    millis = Date.parse("2026-01-01T17:30:00Z");
    tick();
    await expect(books.commit(c.retryId, true, password)).rejects.toThrow(
      "book_stale",
    );
    tick();
    expect((await books.commit(first.c.retryId, true, password)).replayed).toBe(
      true,
    );
    tick();
    await books.abandon(c.retryId, password);
    const w = await read();
    expect(w.today).toBe("2026-01-02");
    expect(w.day.snapshot.opening).toBeNull();
    expect((await read("2026-01-01")).day.snapshot.opening).toBe("100");
  });
  it("blocks new writes in normal profiles and restore locks; owner changes during credential work deny", async () => {
    const c = await command("open", "10");
    const normal = new DailyBooksStore(
      db,
      rates.owner,
      sales,
      pawns,
      protection,
      false,
    );
    await expect(normal.prepare(c, password)).rejects.toThrow("book_disabled");
    const preparing = books.prepare(c, password);
    db.run("UPDATE rate_identity SET owner_active=0 WHERE singleton=1");
    await expect(preparing).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n]);
    db.run("UPDATE rate_identity SET owner_active=1 WHERE singleton=1");
    tick();
    db.run("UPDATE recovery_control SET locked=1 WHERE singleton=1");
    await expect(books.prepare(c, password)).rejects.toThrow(
      "authorization_denied",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n]);
  });
  it("captures mutable caller inputs before credentials and aborts a midnight-crossing final commit", async () => {
    const c = await command("open", "1000"),
      original = { ...c },
      attempt = books.prepare(c, password);
    Object.assign(c, { amount: "2000", reason: "changed later" });
    expect((await attempt).command).toEqual(original);
    tick();
    let calls = 0;
    const midnightOwner = new LocalOwnerAuthority(db, () => {
      calls++;
      return calls < 4
        ? "2026-01-01T17:29:59.999Z"
        : "2026-01-01T17:30:00.000Z";
    });
    const b = new DailyBooksStore(
      db,
      midnightOwner,
      sales,
      pawns,
      protection,
      true,
    );
    await expect(b.commit(c.retryId, true, password)).rejects.toThrow(
      "book_date_changed",
    );
    expect(counts()).toEqual([0n, 0n, 1n, 0n]);
  });
  it("keeps partial interest and mixed electronic repayments separate from principal income", async () => {
    await save("open", "2000000");
    const c = {
      ...pawnFixtureCommand(),
      retryId: randomUUID(),
      contractId: randomUUID(),
    };
    await pawns.prepare(c, password);
    tick();
    const first = await pawns.commit(c.retryId, true, password);
    tick();
    const partial = {
      ...pawnFixtureCommand("payment", 0, first.detail.state.revision, "10000"),
      contractId: c.contractId,
      retryId: randomUUID(),
      principalIntent: "0",
      settleInterest: false,
      payment: {
        cash: "4000",
        tender: "5000",
        mmqr: "3000",
        bank: "3000",
        electronicVerified: true,
      },
    };
    await pawns.prepare(partial, password);
    tick();
    await pawns.commit(partial.retryId, true, password);
    tick();
    const w = await read();
    expect(w.day.snapshot.expected).toBe("1004000");
    expect(w.day.snapshot.totals.principalRepaid).toBe("0");
    expect(w.day.snapshot.totals.interestReceived).toBe("10000");
    expect(w.day.snapshot.totals.mmqrIn).toBe("3000");
    expect(w.day.snapshot.totals.bankIn).toBe("3000");
    tick();
    const matched = await books.read(
      { date: null, search: "PAWN-000001", pendingId: null },
      password,
    );
    expect(matched.day.entryCount).toBe(2);
    expect(matched.day.snapshot).toEqual(w.day.snapshot);
  });
  it("verifies a V2 archive at head 5 before upgrading only its separate target", async () => {
    const service = new ProtectedRecoveryService(db, rates, protection, dir),
      archive = path.join(dir, "current.posbackup"),
      legacy = path.join(dir, "v2.posbackup"),
      target = path.join(dir, "legacy-target"),
      key = "synthetic-daily-books-legacy-key";
    await service.backup(archive, password, key, {
      sale: null,
      inventory: null,
    });
    const payload = JSON.parse(
      await decryptArchive(readFileSync(archive), key),
    ) as {
      version: string;
      migrations: unknown[];
      data: Record<string, unknown>;
      summary: Record<string, unknown>;
    };
    payload.version = "GOLD-PROTECTED-BACKUP-V2";
    payload.migrations = payload.migrations.slice(0, 5);
    delete payload.summary.books;
    delete payload.summary.corrections;
    delete payload.summary.posting;
    delete payload.summary.buybacks;
    delete payload.summary.exchanges;
    delete payload.summary.stocktaking;
    for (const name of Object.keys(payload.data))
      if (
        name.startsWith("book_") ||
        name.startsWith("correction_") ||
        name.startsWith("posting_") ||
        name.startsWith("buyback_") ||
        name.startsWith("exchange_") ||
        name.startsWith("stocktaking_") ||
        name.startsWith("shop_profile") ||
        name.startsWith("inventory_tag") ||
        name.startsWith("expense_") ||
        name === "shop_expenses" ||
        name === "media_attachments"
      )
        delete payload.data[name];
    writeFileSync(legacy, await encryptArchive(JSON.stringify(payload), key));
    const bytes = readFileSync(legacy);
    const s = await restoreProtectedArchive(
      legacy,
      target,
      key,
      password,
      independentTestProtection(),
      service.status().ownerFingerprint,
    );
    expect(s.books).toEqual({ events: 0, pendingCount: 0, lastAtUtc: null });
    expect(readFileSync(legacy)).toEqual(bytes);
  });
  it("exports/restores saved book and pending close under independent protection without new cash effects", async () => {
    await save("open", "1000");
    await save("cash_in", "50", "TEST reason");
    const c = await command("close", "1000");
    await books.prepare(c, password);
    tick();
    const service = new ProtectedRecoveryService(db, rates, protection, dir),
      archive = path.join(dir, "test.posbackup"),
      target = path.join(dir, "target"),
      key = "synthetic-daily-books-backup-key";
    const before = books.verifyRecovery();
    await service.backup(archive, password, key, {
      sale: null,
      inventory: null,
    });
    tick();
    const bytes = readFileSync(archive),
      other = independentTestProtection();
    const summary = await restoreProtectedArchive(
      archive,
      target,
      key,
      password,
      other,
      service.status().ownerFingerprint,
    );
    expect(summary.books).toEqual(before);
    expect(readFileSync(archive)).toEqual(bytes);
    const d = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
    try {
      const r = new GoldRateStore(d, clock, APP_MIGRATIONS),
        s = new JewelrySaleStore(d, r.owner, r, other, true),
        p = new PawnStore(d, r.owner, other, true),
        b = new DailyBooksStore(d, r.owner, s, p, other, true);
      expect(verifyRecoveryDatabase(d, other).books).toEqual(before);
      tick();
      const recovered = await b.recover(c.retryId, password);
      expect(recovered.status).toBe("prepared");
      expect(d.get("SELECT count(*) AS n FROM book_events")?.n).toBe(2n);
      tick();
      await expect(b.commit(c.retryId, true, password)).rejects.toThrow(
        "authorization_denied",
      );
      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      tick();
      const recovery = new ProtectedRecoveryService(d, r, other, target);
      await recovery.confirm(
        {
          lastReference: null,
          lastAtUtc: null,
          nextCounter: "1",
          complete: true,
          pendingReviewed: true,
          bookEvents: String(before.events),
          bookLastAtUtc: before.lastAtUtc,
        },
        password,
        { sale: null, inventory: null },
      );
      tick();
      const saved = await b.commit(c.retryId, true, password);
      expect(saved.event.discrepancy).toBe("-50");
      tick();
      expect((await b.commit(c.retryId, true, password)).replayed).toBe(true);
      expect(d.get("SELECT count(*) AS n FROM book_events")?.n).toBe(3n);
    } finally {
      d.close();
    }
  });
});
