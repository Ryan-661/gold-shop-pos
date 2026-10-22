import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { APP_MIGRATIONS } from "../appMigrations";
import { PawnStore } from "./store";
import type { SaleEvidenceProtection } from "../sales/store";
import {
  pawnFixtureCommand,
  pawnFixtureDraft,
} from "../../src/core/pawn/desk.test-support";
import { pawnAddDays, type PawnCommand } from "../../src/core/pawn/desk";
import { verifyMigrationHistory } from "../storage/migrations";
const password = "synthetic-pawn-owner-passphrase";
describe("trusted transactional Pawn Desk", () => {
  let dir: string,
    db: SqliteConnection,
    rates: GoldRateStore,
    pawns: PawnStore,
    millis: number,
    protection: SaleEvidenceProtection;
  function tick(days = 0) {
    millis += 2000 + days * 86400000;
  }
  const clock = () => new Date(millis).toISOString();
  function open() {
    db = new SqliteConnection(path.join(dir, "lab.sqlite"));
    rates = new GoldRateStore(db, clock, APP_MIGRATIONS);
    pawns = new PawnStore(db, rates.owner, protection, true);
  }
  function command(patch: Partial<PawnCommand> = {}) {
    return {
      ...pawnFixtureCommand(),
      retryId: randomUUID(),
      contractId: randomUUID(),
      date: pawns.status().date,
      ...patch,
    };
  }
  function counts() {
    return [
      "pawn_contracts",
      "pawn_events",
      "pawn_payments",
      "pawn_custody",
      "pawn_retries",
    ].map((t) => db.get(`SELECT count(*) AS n FROM ${t}`)!.n);
  }
  async function create(principal = "1000000") {
    const c = command({
      draft: { ...pawnFixtureDraft, principal },
      payment: {
        cash: principal,
        tender: principal,
        mmqr: "0",
        bank: "0",
        electronicVerified: false,
      },
    });
    const p = await pawns.prepare(c, password);
    tick();
    const result = await pawns.commit(p.id, true, password);
    tick();
    return result;
  }
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "pos-pawn-store-"));
    millis = Date.parse("2026-01-01T05:00:00Z");
    const key = randomBytes(32);
    protection = {
      seal(s) {
        const nonce = randomBytes(12),
          c = createCipheriv("aes-256-gcm", key, nonce);
        return Buffer.concat([
          nonce,
          c.update(s, "utf8"),
          c.final(),
          c.getAuthTag(),
        ]);
      },
      open(v) {
        const b = Buffer.from(v),
          c = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
        c.setAuthTag(b.subarray(-16));
        return Buffer.concat([
          c.update(b.subarray(12, -16)),
          c.final(),
        ]).toString("utf8");
      },
    };
    open();
    await rates.enrollOwner(password);
    tick();
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  it("prepares without financial effects, commits once and replays after midnight/reopen", async () => {
    const c = command(),
      p = await pawns.prepare(c, password);
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(p.state.contract.reference).toBe("");
    tick();
    const recovered = await pawns.recover(p.id, password);
    expect(recovered.status).toBe("prepared");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    tick();
    const saved = await pawns.commit(p.id, true, password);
    expect(saved.contract.reference).toBe("PAWN-000001");
    expect(saved.event.financial.totalApplied).toBe("1000000");
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    expect(
      db.get("SELECT next_counter FROM jewelry_sale_sequence")?.next_counter,
    ).toBe("1");
    db.close();
    tick(1);
    open();
    const replay = await pawns.commit(p.id, true, password);
    expect(replay.replayed).toBe(true);
    expect(replay.event.id).toBe(saved.event.id);
    expect(counts()).toEqual([1n, 1n, 1n, 1n, 1n]);
    tick();
    const historic = await pawns.recover(p.id, password);
    expect(historic.status).toBe("committed");
    expect(pawns.verifyRecovery().nextCounter).toBe("2");
    expect(
      readFileSync(path.join(dir, "lab.sqlite")).includes(
        Buffer.from(pawnFixtureDraft.customer.name),
      ),
    ).toBe(false);
  });
  it("rejects wrong credentials and actor revocation at the final synchronous boundary", async () => {
    const c = command();
    await expect(
      pawns.prepare(c, "wrong-synthetic-passphrase"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    tick();
    const work = pawns.prepare(c, password);
    db.run("UPDATE rate_identity SET owner_active=0 WHERE singleton=1");
    await expect(work).rejects.toThrow("authorization_denied");
    expect(db.get("SELECT count(*) AS n FROM pawn_pending")!.n).toBe(0n);
    db.run("UPDATE rate_identity SET owner_active=1 WHERE singleton=1");
  });
  it("preserves uncertain prepared requests through denied retries and restart", async () => {
    const p = await pawns.prepare(command(), password);
    tick();
    await expect(
      pawns.commit(p.id, true, "wrong-synthetic-passphrase"),
    ).rejects.toThrow("authorization_denied");
    tick();
    db.close();
    open();
    const pending = await pawns.pending(password);
    expect(pending.map((v) => v.id)).toEqual([p.id]);
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    tick();
    await pawns.commit(p.id, true, password);
    expect(pawns.verifyRecovery().contracts).toBe(1);
  });
  it("captures before asynchronous password work without sharing caller input", async () => {
    const c = command({
      draft: {
        ...pawnFixtureDraft,
        customer: { name: "original synthetic", address: "test", phone: null },
      },
    });
    const promise = pawns.prepare(c, password);
    (c.draft!.customer as { name: string }).name = "changed synthetic";
    const p = await promise;
    expect(p.command.draft!.customer.name).toBe("original synthetic");
    expect(Object.isFrozen(p.command.draft)).toBe(true);
  });
  it("rejects altered retries and overlapping pending operations without allocating numbers", async () => {
    const c = command(),
      p = await pawns.prepare(c, password);
    tick();
    await expect(
      pawns.prepare(
        { ...c, draft: { ...c.draft!, description: "altered" } },
        password,
      ),
    ).rejects.toThrow("pawn_stale");
    tick();
    await expect(pawns.prepare(command(), password)).rejects.toThrow(
      "pawn_pending_required",
    );
    tick();
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    await pawns.abandon(p.id, password);
    tick();
    await expect(pawns.commit(p.id, true, password)).rejects.toThrow(
      "pawn_stale",
    );
    expect(pawns.verifyRecovery().nextCounter).toBe("1");
  });
  it("blocks past/future dates and preserves pending on a midnight fence", async () => {
    const c = command();
    await expect(
      pawns.prepare({ ...c, date: pawnAddDays(c.date, 1) }, password),
    ).rejects.toThrow("pawn_date_changed");
    tick();
    const p = await pawns.prepare(c, password);
    tick(1);
    await expect(pawns.commit(p.id, true, password)).rejects.toThrow(
      "pawn_date_changed",
    );
    tick();
    const r = await pawns.recover(p.id, password);
    expect(r.status === "prepared" && r.availableToday).toBe(false);
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it.each([
    "pawn_contracts",
    "pawn_events",
    "pawn_payments",
    "pawn_custody",
    "pawn_retries",
    "pawn_pending_resolutions",
  ])(
    "rolls back every financial group and number when %s fails",
    async (table) => {
      const p = await pawns.prepare(command(), password);
      tick();
      db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER fail_pawn_payment BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'test_failure'); END;`,
        ),
      );
      await expect(pawns.commit(p.id, true, password)).rejects.toThrow(
        "pawn_storage_unavailable",
      );
      expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
      expect(pawns.verifyRecovery().nextCounter).toBe("1");
      expect(pawns.verifyRecovery().pendingCount).toBe(1);
      db.transaction((tx) =>
        tx.executeScript("DROP TRIGGER fail_pawn_payment"),
      );
      tick();
      await pawns.commit(p.id, true, password);
      expect(pawns.verifyRecovery().nextCounter).toBe("2");
    },
  );
  it("rolls back writes if authority changes during the transaction", async () => {
    const p = await pawns.prepare(command(), password);
    tick();
    db.transaction((tx) =>
      tx.executeScript(
        "CREATE TRIGGER revoke_pawn_owner AFTER INSERT ON pawn_events BEGIN UPDATE rate_identity SET owner_active=0 WHERE singleton=1; END;",
      ),
    );
    await expect(pawns.commit(p.id, true, password)).rejects.toThrow(
      "authorization_denied",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
    expect(rates.owner.identity()?.owner_active).toBe(1n);
  });
  it("enforces restore locks and ordinary-profile posting denial", async () => {
    const p = await pawns.prepare(command(), password);
    tick();
    db.run("UPDATE recovery_control SET locked=1 WHERE singleton=1");
    await expect(pawns.commit(p.id, true, password)).rejects.toThrow(
      "authorization_denied",
    );
    tick();
    expect((await pawns.pending(password))[0]!.id).toBe(p.id);
    const disabled = new PawnStore(db, rates.owner, protection, false);
    await expect(disabled.prepare(command(), password)).rejects.toThrow(
      "pawn_disabled",
    );
    expect(counts()).toEqual([0n, 0n, 0n, 0n, 0n]);
  });
  it("rejects contradictory committed resolution chronology in restored history", async () => {
    const saved = await create();
    db.transaction((tx) => {
      tx.executeScript("DROP TRIGGER pawn_pending_resolutions_no_update");
      tx.run("UPDATE pawn_pending_resolutions SET at_utc=? WHERE id=?", [
        new Date(Date.parse(saved.event.atUtc) + 1).toISOString(),
        saved.event.command.retryId,
      ]);
    });
    expect(() => pawns.verifyRecovery()).toThrow("pawn_storage_unavailable");
  });
  it("executes partial principal then settlement and separate physical return with immutable history", async () => {
    const created = await create();
    tick(35);
    const detail = await pawns.detail(created.contract.id, password);
    tick();
    const payment = command({
        contractId: created.contract.id,
        operation: "payment",
        expectedRevision: detail.state.revision,
        draft: null,
        principalIntent: "200000",
        payment: {
          cash: "230000",
          tender: "250000",
          mmqr: "0",
          bank: "0",
          electronicVerified: false,
        },
      }),
      p = await pawns.prepare(payment, password);
    tick();
    await pawns.commit(p.id, true, password);
    tick(10);
    let d = await pawns.detail(created.contract.id, password);
    expect(d.state.principal).toBe("800000");
    expect(d.assessment.roundedInterest).toBe("0");
    tick(1);
    d = await pawns.detail(created.contract.id, password);
    expect(d.assessment.roundedInterest).toBe("8000");
    tick();
    const redemption = command({
        contractId: created.contract.id,
        operation: "redeem",
        expectedRevision: d.state.revision,
        draft: null,
        payment: {
          cash: "808000",
          tender: "900000",
          mmqr: "0",
          bank: "0",
          electronicVerified: false,
        },
      }),
      p2 = await pawns.prepare(redemption, password);
    tick();
    await pawns.commit(p2.id, true, password);
    tick();
    d = await pawns.detail(created.contract.id, password);
    expect(d.assessment.status).toBe("paid_awaiting_return");
    tick();
    const ret = command({
        contractId: created.contract.id,
        operation: "return",
        expectedRevision: d.state.revision,
        draft: null,
        payment: null,
        originalTicketVerified: true,
        customerVerified: true,
      }),
      p3 = await pawns.prepare(ret, password);
    tick();
    await pawns.commit(p3.id, true, password);
    tick();
    d = await pawns.detail(created.contract.id, password);
    expect(d.assessment.status).toBe("redeemed");
    expect(d.events).toHaveLength(4);
    expect(pawns.verifyRecovery().nextCounter).toBe("2");
    expect(() => db.run("UPDATE pawn_events SET operation='payment'")).toThrow(
      "pawn_history_immutable",
    );
    expect(() => db.run("DELETE FROM pawn_contracts")).toThrow(
      "pawn_history_immutable",
    );
    expect(db.get("SELECT count(*) AS n FROM inventory_items")!.n).toBe(0n);
  });
  it("retains rates and earlier migrations when upgrading from the accepted catalog", async () => {
    const legacy = path.join(dir, "legacy.sqlite"),
      old = new SqliteConnection(legacy),
      r = new GoldRateStore(old, clock, APP_MIGRATIONS.slice(0, 4));
    await r.enrollOwner(password);
    tick();
    const b = r.read();
    await r.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        amountText: "8000000",
        confirm: true,
        confirmDate: b.rateDate,
        expectedCurrent: null,
      },
      password,
    );
    tick();
    const before = old.all("SELECT identity,checksum FROM _pos_migrations"),
      quote = r.read().rates[1];
    old.close();
    const upgraded = new SqliteConnection(legacy);
    try {
      const next = new GoldRateStore(upgraded, clock, APP_MIGRATIONS);
      expect(
        upgraded.all(
          "SELECT identity,checksum FROM _pos_migrations WHERE version<=4",
        ),
      ).toEqual(before);
      expect(next.read().rates[1]).toEqual(quote);
      expect(verifyMigrationHistory(upgraded, APP_MIGRATIONS)).toBe(
        APP_MIGRATIONS.length,
      );
      expect(
        new PawnStore(upgraded, next.owner, protection, true).verifyRecovery()
          .nextCounter,
      ).toBe("1");
    } finally {
      upgraded.close();
    }
  });
});
