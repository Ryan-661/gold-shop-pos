import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SqliteConnection } from "./storage/sqlite";
import { APP_MIGRATIONS } from "./appMigrations";
import { GoldRateStore } from "./rates/store";
import { InventoryStore } from "./inventory/store";
import { JewelrySaleStore } from "./sales/store";
import { independentTestProtection } from "./testing/recovery-fixtures";
import { fixtureInventoryDraft } from "../src/core/gold/inventoryRegistration.test-support";
import { captureSaleCommand } from "../src/core/gold/jewelryCheckout";
import { salePricing } from "../src/core/gold/jewelryCheckout.test-support";
import type { OwnerSessions } from "./ownerSession";
import { PawnStore } from "./pawn/store";
import { pawnFixtureCommand } from "../src/core/pawn/desk.test-support";
import { OwnerCorrectionsStore } from "./corrections/store";
import { OperationalPostingStore } from "./posting/store";
const credential = "synthetic-session-integration-owner";
describe("enrolled owner session at the final SQLite boundary", () => {
  let root: string,
    db: SqliteConnection,
    rates: GoldRateStore,
    sessions: OwnerSessions,
    millis: number;
  const advance = () => {
    millis += 2000;
  };
  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), "pos-session-test-"));
    db = new SqliteConnection(path.join(root, "rates.sqlite"));
    millis = Date.parse("2026-11-01T02:00:00Z");
    rates = new GoldRateStore(
      db,
      () => new Date(millis).toISOString(),
      APP_MIGRATIONS,
    );
    await rates.enrollOwner(credential);
    sessions = rates.owner.enableSessions(root, 1);
  });
  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const run = <T>(channel: string, work: () => T | Promise<T>) =>
    sessions.request(1, channel, {}, work);
  const publication = () => ({
    operation: "publish_shop_rate" as const,
    retryId: randomUUID(),
    purityGradeId: "15-pae" as const,
    purpose: "SHOP_SELL" as const,
    expectedCurrent: null,
    amountText: "8000000",
    confirm: true as const,
    confirmDate: rates.read().rateDate,
  });
  it("denies incorrect login, direct-store credential bypass and unauthenticated routine reads", async () => {
    await expect(sessions.signIn("incorrect-synthetic")).rejects.toThrow(
      "authorization_denied",
    );
    advance();
    await sessions.signIn(credential);
    await expect(
      rates.owner.run("read_books", credential, () => true),
    ).rejects.toThrow("authorization_denied");
    await expect(
      run("pos-books:read", () =>
        rates.owner.run("read_books", "", () => true),
      ),
    ).resolves.toBe(true);
    sessions.lock();
    await expect(
      run("pos-books:read", () =>
        rates.owner.run("read_books", "", () => true),
      ),
    ).rejects.toThrow();
  });
  it("keeps official publication fresh and reconfirmation explicit without another password", async () => {
    await sessions.signIn(credential);
    const request = publication();
    await expect(
      run("pos-rates:write", () => rates.write(request, "")),
    ).rejects.toThrow();
    advance();
    await run("pos-rates:write", () => rates.write(request, credential));
    millis += 86400000;
    expect(
      rates
        .read()
        .rates.find(
          (r) => r.purpose === "SHOP_SELL" && r.purityGradeId === "15-pae",
        )!.valid,
    ).toBe(false);
    await sessions.signIn(credential);
    const current = rates
      .read()
      .rates.find(
        (r) => r.purpose === "SHOP_SELL" && r.purityGradeId === "15-pae",
      )!.current;
    await run("pos-rates:write", () =>
      rates.write(
        {
          operation: "reconfirm_shop_rate",
          purityGradeId: "15-pae",
          purpose: "SHOP_SELL",
          confirm: true,
          expectedCurrent: current,
          retryId: randomUUID(),
          confirmDate: rates.read().rateDate,
        },
        "",
      ),
    );
  });
  it.each(["lock", "revoke"])(
    "rolls back the complete write when %s occurs inside the final boundary",
    async (mode) => {
      await sessions.signIn(credential);
      await expect(
        run("pos-books:prepare", () =>
          rates.owner.run("write_books", "", (tx) => {
            tx.run("CREATE TABLE synthetic_session_effect (n INTEGER)");
            tx.run("INSERT INTO synthetic_session_effect VALUES(1)");
            if (mode === "lock") sessions.lock();
            else
              tx.run(
                "UPDATE rate_identity SET owner_active=0 WHERE singleton=1",
              );
            return true;
          }),
        ),
      ).rejects.toThrow("authorization_denied");
      expect(
        db.get(
          "SELECT name FROM sqlite_master WHERE name='synthetic_session_effect'",
        ),
      ).toBeUndefined();
      expect(
        db.get("SELECT owner_active FROM rate_identity")!.owner_active,
      ).toBe(1n);
    },
  );
  it("does not enable operational posting by signing in", async () => {
    new OperationalPostingStore(db, rates.owner, independentTestProtection(), {
      namespace: "disabled",
      profile: root,
      verifyArtifact: () => {
        throw Error("synthetic-no-approved-artifact");
      },
    });
    await sessions.signIn(credential);
    await expect(
      run("pos-sale:finalize", () =>
        rates.owner.run("finalize_jewelry_sale", "", () => true),
      ),
    ).rejects.toThrow();
    expect(db.get("SELECT count(*) AS n FROM jewelry_sales")!.n).toBe(0n);
  });
  it("requires action-specific fresh authority for physical return, including identical historical replay", async () => {
    const pawn = new PawnStore(
      db,
      rates.owner,
      independentTestProtection(),
      true,
    );
    await sessions.signIn(credential);
    const id = randomUUID(),
      date = pawn.status().date;
    const prepare = (
      operation: "create" | "redeem" | "return",
      revision: string,
      amount: string,
    ) =>
      run("pos-pawn:prepare", () =>
        pawn.prepare(
          pawnFixtureCommand(operation, 0, revision, amount, {
            contractId: id,
            date,
            retryId: randomUUID(),
          }),
          "",
        ),
      );
    const c = await prepare("create", "0", "1000000");
    await run("pos-pawn:commit", () => pawn.commit(c.id, true, ""));
    const p = await prepare("redeem", "1", "1020000");
    await run("pos-pawn:commit", () => pawn.commit(p.id, true, ""));
    const r = await prepare("return", "2", "0");
    const before = db.get("SELECT count(*) AS n FROM pawn_events")!.n;
    await expect(
      run("pos-pawn:commit", () => pawn.commit(r.id, true, "")),
    ).rejects.toThrow("authorization_denied");
    expect(db.get("SELECT count(*) AS n FROM pawn_events")!.n).toBe(before);
    advance();
    const saved = await run("pos-pawn:commit", () =>
      pawn.commit(r.id, true, credential),
    );
    await expect(
      run("pos-pawn:commit", () => pawn.commit(r.id, true, "")),
    ).rejects.toThrow("authorization_denied");
    advance();
    const replay = await run("pos-pawn:commit", () =>
      pawn.commit(r.id, true, credential),
    );
    expect(replay.replayed).toBe(true);
    expect(replay.event.id).toBe(saved.event.id);
    expect(db.get("SELECT count(*) AS n FROM pawn_events")!.n).toBe(3n);
  });
  it("preserves encrypted pending recovery across lock and completes/replays exactly once", async () => {
    // Seed an independently confirmed quote before binding the real IPC session.
    await sessions.signIn(credential);
    advance();
    await run("pos-rates:write", () => rates.write(publication(), credential));
    const inventory = new InventoryStore(db, rates.owner),
      protection = independentTestProtection(),
      sales = new JewelrySaleStore(db, rates.owner, rates, protection, true);
    const item = await run("pos-inventory:register", () =>
      inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft({
            measurements: {
              gross: null,
              stone: null,
              netGold: {
                unit: "traditional",
                components: { kyattha: "0", pae: "1", yway: "3" },
              },
            },
          }),
        },
        "",
      ),
    );
    const command = captureSaleCommand({
      operation: "finalize_jewelry_sale",
      retryId: randomUUID(),
      review: sales.review({ itemId: item.itemId, pricing: salePricing }),
      customer: { name: "TEST", address: "TEST", phone: null },
      payment: {
        cash: "937500",
        tender: "1000000",
        mmqr: "0",
        bank: "0",
        provider: null,
        electronicReceived: false,
      },
    });
    const envelope = sales.protect(command);
    sessions.lock();
    await expect(
      run("pos-sale:finalize", () => sales.finalize(envelope, "")),
    ).rejects.toThrow();
    advance();
    await sessions.signIn(credential);
    expect(
      (await run("pos-sale:recover", () => sales.recover(envelope, ""))).status,
    ).toBe("not_committed");
    const saved = await run("pos-sale:finalize", () =>
      sales.finalize(envelope, ""),
    );
    sessions.lock();
    advance();
    await sessions.signIn(credential);
    const replay = await run("pos-sale:finalize", () =>
      sales.finalize(envelope, ""),
    );
    expect(replay.sale).toEqual(saved.sale);
    expect(replay.replayed).toBe(true);
    expect(db.get("SELECT count(*) AS n FROM jewelry_sales")!.n).toBe(1n);
    expect(JSON.stringify(rates.read())).not.toContain(credential);
    const corrections = new OwnerCorrectionsStore(
      db,
      rates.owner,
      sales,
      new PawnStore(db, rates.owner, protection, true),
      protection,
      true,
    );
    const workspace = await run("pos-corrections:read", () =>
      corrections.read(
        { kind: "sale", reference: saved.sale.id, pendingId: null },
        "",
      ),
    );
    const refund = await run("pos-corrections:prepare", () =>
      corrections.prepare(
        {
          retryId: randomUUID(),
          kind: "sale",
          targetId: saved.sale.id,
          date: workspace.today,
          expectedBasis: workspace.basis,
          operation: "reverse",
          reason: "TEST",
          field: null,
          replacement: null,
          sameCustomer: false,
          cashHandedOver: true,
          originalItemReceived: true,
        },
        "",
      ),
    );
    await expect(
      run("pos-corrections:commit", () =>
        corrections.commit(refund.id, true, ""),
      ),
    ).rejects.toThrow("authorization_denied");
    expect(db.get("SELECT count(*) AS n FROM correction_records")!.n).toBe(0n);
    advance();
    await run("pos-corrections:commit", () =>
      corrections.commit(refund.id, true, credential),
    );
    await expect(
      run("pos-corrections:commit", () =>
        corrections.commit(refund.id, true, ""),
      ),
    ).rejects.toThrow("authorization_denied");
    advance();
    await run("pos-corrections:commit", () =>
      corrections.commit(refund.id, true, credential),
    );
    expect(db.get("SELECT count(*) AS n FROM correction_records")!.n).toBe(1n);
  });
});
