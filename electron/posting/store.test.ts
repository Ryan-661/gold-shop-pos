import { GoldExchangeStore } from "../exchange/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  renameSync,
  statSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { InventoryStore } from "../inventory/store";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization";
import { APP_MIGRATIONS } from "../appMigrations";
import {
  independentTestProtection,
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "../testing/recovery-fixtures";
import { OperationalPostingStore, type PostingBrowserPending } from "./store";
import {
  inspectInstalledArtifact,
  manifestDigest,
  verifyPostingArtifact,
} from "./artifact";
import type {
  PostingCommand,
  PostingReadiness,
} from "../../src/services/operationalPosting";
import type { LocalOwnerOperation } from "../localOwner";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
} from "../recovery/service";
import { decryptArchive, encryptArchive } from "../recovery/archive";
import { JewelrySaleStore } from "../sales/store";
import { PawnStore } from "../pawn/store";
import { DailyBooksStore } from "../books/store";
import { CustomerBuybackStore } from "../buyback/store";
import { captureBuybackCommand } from "../../src/core/gold/customerBuyback";
import { fixtureBuybackEntry } from "../../src/core/gold/customerBuyback.test-support";
import { pawnFixtureCommand } from "../../src/core/pawn/desk.test-support";
import { readPostingState, serial, verifyPostingJournal } from "./evidence";

const dirs: string[] = [],
  dbs: SqliteConnection[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const dir of dirs.splice(0)) {
    if (
      path.dirname(dir) !== tmpdir() ||
      !path.basename(dir).startsWith("pos-posting-test-")
    )
      throw new Error("unsafe_cleanup");
    rmSync(dir, { recursive: true, force: true });
  }
  vi.restoreAllMocks();
});
const readiness: PostingReadiness = {
  technical: "SYNTHETIC technical evidence",
  recovery: "SYNTHETIC recovery evidence",
  human: "SIMULATED human gate",
  opening: "SIMULATED opening approval",
  singleWriter: "SYNTHETIC sole writer",
};
async function fixture(
  namespace: "operational" | "synthetic" | "lab" = "operational",
) {
  const root = mkdtempSync(path.join(tmpdir(), "pos-posting-test-"));
  dirs.push(root);
  const appRoot = path.join(root, "application");
  mkdirSync(appRoot);
  const file = path.join(appRoot, "program.js");
  writeFileSync(file, "synthetic program");
  const manifest = JSON.stringify({
    format: "gold-shop-workstation-candidate-v2",
    postingCapability: "owner-authorized-operational-v1",
    defaultPosting: "disabled",
    sourceCommit: "1".repeat(40),
    sourceStatus: "",
    sourceDiffSha256: manifestDigest(""),
    files: [
      {
        path: "program.js",
        bytes: 17,
        sha256: manifestDigest("synthetic program"),
      },
    ],
  });
  writeFileSync(path.join(appRoot, "candidate-manifest.json"), manifest);
  const digest = manifestDigest(manifest),
    protection = independentTestProtection(),
    f = await recoveryFixture(root, protection);
  dbs.push(f.db);
  let pending: PostingBrowserPending = {
    sale: null,
    inventory: null,
    posting: null,
  };
  let verifyCalls = 0;
  const runtime = {
    namespace,
    profile: root,
    verifyArtifact: (expected: string) => {
      verifyCalls++;
      return verifyPostingArtifact(appRoot, expected);
    },
    inspectArtifact: () => inspectInstalledArtifact(appRoot),
  };
  const posting = new OperationalPostingStore(
    f.db,
    f.rates.owner,
    protection,
    runtime,
  );
  posting.setBrowserPending(async () => pending);
  const command = (
    action: PostingCommand["action"],
    review: PostingCommand["review"] = null,
  ): PostingCommand => {
    const s = posting.status();
    return {
      requestId: randomUUID(),
      action,
      instanceId: s.instanceId,
      expectedRevision: s.revision,
      reason: "TEST posting boundary",
      review,
    };
  };
  const save = async (c: PostingCommand) => {
    await posting.prepare(c, fixtureOwner);
    return posting.commit(c.requestId, fixtureOwner);
  };
  const designate = () => save(command("designate"));
  const activate = async () =>
    save(
      command(
        "activate",
        await posting.review(digest, readiness, fixtureOwner),
      ),
    );
  return {
    ...f,
    saleCommand: f.command,
    root,
    appRoot,
    file,
    digest,
    protection,
    runtime,
    verifyCalls: () => verifyCalls,
    posting,
    command,
    save,
    designate,
    activate,
    setPending: (p: PostingBrowserPending) => {
      pending = p;
    },
  };
}

describe(
  "profile-specific operational posting boundary",
  { timeout: 30000 },
  () => {
    it("defaults disabled, requires explicit designation/activation, and records exact transitions without money", async () => {
      const f = await fixture();
      expect(f.posting.status()).toMatchObject({
        state: "disabled",
        purpose: "unclassified",
        effective: false,
      });
      await f.designate();
      expect(f.posting.status()).toMatchObject({
        state: "disabled",
        purpose: "operational",
      });
      const active = await f.activate();
      expect(active.current.effective).toBe(true);
      expect(f.db.get("SELECT count(*) AS n FROM jewelry_sales")?.n).toBe(0n);
      expect(
        f.db.get("SELECT next_counter FROM jewelry_sale_sequence")
          ?.next_counter,
      ).toBe("1");
      expect(verifyPostingJournal(f.db, f.protection).events).toBe(2);
      await f.save(f.command("deactivate"));
      expect(f.posting.status()).toMatchObject({
        state: "disabled",
        effective: false,
      });
    });
    it.each([
      "finalize_jewelry_sale",
      "prepare_pawn",
      "commit_pawn",
      "write_books",
      "write_corrections",
      "write_buyback",
      "write_exchange",
    ] as const)(
      "guards %s at the owner transaction, including final rollback",
      async (operation) => {
        const f = await fixture();
        f.db.transaction((tx) =>
          tx.run(
            "CREATE TABLE financial_probe (value INTEGER NOT NULL) STRICT",
          ),
        );
        const write = () =>
          f.rates.owner.run(operation, fixtureOwner, (tx) => {
            tx.run("INSERT INTO financial_probe VALUES(1)");
            return true;
          });
        await expect(write()).rejects.toThrow();
        expect(f.db.get("SELECT count(*) AS n FROM financial_probe")?.n).toBe(
          0n,
        );
        await f.designate();
        await f.activate();
        await write();
        expect(f.db.get("SELECT count(*) AS n FROM financial_probe")?.n).toBe(
          1n,
        );
        await expect(
          f.rates.owner.run(
            operation,
            fixtureOwner,
            (tx) => {
              tx.run("INSERT INTO financial_probe VALUES(2)");
              return true;
            },
            (_v, _at, tx) => {
              tx.run("DELETE FROM posting_local_binding");
              return true;
            },
          ),
        ).rejects.toThrow();
        expect(f.db.get("SELECT count(*) AS n FROM financial_probe")?.n).toBe(
          1n,
        );
        expect(f.posting.status().effective).toBe(true);
      },
    );
    it("requires fresh owner proof after restart and preserves explicit deactivation", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      f.db.close();
      dbs.splice(dbs.indexOf(f.db), 1);
      const db = new SqliteConnection(path.join(f.root, "rates-v1.sqlite"));
      dbs.push(db);
      const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS),
        posting = new OperationalPostingStore(
          db,
          rates.owner,
          f.protection,
          f.runtime,
        );
      posting.setBrowserPending(async () => ({
        sale: null,
        inventory: null,
        posting: null,
      }));
      expect(posting.status().effective).toBe(true);
      await expect(
        rates.owner.run(
          "commit_pawn",
          "wrong-synthetic-owner-credential",
          () => true,
        ),
      ).rejects.toThrow("authorization_denied");
      const s = posting.status(),
        c = {
          requestId: randomUUID(),
          action: "deactivate" as const,
          instanceId: s.instanceId,
          expectedRevision: s.revision,
          reason: "TEST restart pause",
          review: null,
        };
      await posting.prepare(c, fixtureOwner);
      await posting.commit(c.requestId, fixtureOwner);
      expect(posting.status().effective).toBe(false);
    });
    it("denies wrong credentials, stale revisions, altered request retries and inactive owner identities", async () => {
      const f = await fixture(),
        c = f.command("designate");
      await expect(
        f.posting.prepare(c, "wrong-synthetic-owner-credential"),
      ).rejects.toThrow("authorization_denied");
      expect(f.db.get("SELECT count(*) AS n FROM posting_requests")?.n).toBe(
        0n,
      );
      await f.posting.prepare(c, fixtureOwner);
      await expect(
        f.posting.prepare({ ...c, reason: "changed" }, fixtureOwner),
      ).rejects.toThrow("posting_stale");
      await f.posting.commit(c.requestId, fixtureOwner);
      await expect(
        f.posting.prepare({ ...c, requestId: randomUUID() }, fixtureOwner),
      ).rejects.toThrow("posting_stale");
      f.db.transaction((tx) =>
        tx.run("UPDATE rate_identity SET owner_active=0"),
      );
      await expect(
        f.posting.review(f.digest, readiness, fixtureOwner),
      ).rejects.toThrow("authorization_denied");
    });
    it("rejects synthetic designation even when empty and never treats lab authority as operational", async () => {
      const f = await fixture("synthetic");
      expect(f.posting.status().purpose).toBe("synthetic");
      await expect(f.designate()).rejects.toThrow("posting_blocked");
      expect(f.posting.canPost()).toBe(false);
    });
    it("cannot enable an ordinary profile through constructor lab flags or later config mutation", async () => {
      const f = await fixture();
      f.runtime.namespace = "lab";
      expect(f.sales.enabled).toBe(false);
      expect(f.posting.canPost()).toBe(false);
      expect(() => f.sales.review({})).toThrow("sale_disabled");
      await expect(
        f.rates.owner.run("commit_pawn", fixtureOwner, () => true),
      ).rejects.toThrow();
    });
    it.each(["lab", "synthetic"] as const)(
      "rejects an active operational profile copied into the %s namespace",
      async (namespace) => {
        const f = await fixture();
        await f.designate();
        await f.activate();
        const before = readPostingState(f.db);
        const rates = new GoldRateStore(f.db, f.clock, APP_MIGRATIONS);
        expect(
          () =>
            new OperationalPostingStore(f.db, rates.owner, f.protection, {
              ...f.runtime,
              namespace,
            }),
        ).toThrow("posting_blocked");
        expect(readPostingState(f.db)).toEqual(before);
        expect(rates.owner.posting).toBeUndefined();
      },
    );
    it("blocks nonempty unclassified legacy profiles and keeps rates/stock preparation separate", async () => {
      const f = await fixture();
      await f.inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: (
            await import("../../src/core/gold/inventoryRegistration.test-support")
          ).fixtureInventoryDraft(),
        },
        fixtureOwner,
      );
      await expect(f.designate()).rejects.toThrow("posting_blocked");
      expect(f.posting.status().purpose).toBe("unclassified");
    });
    it("requires the independently supplied expected digest and unchanged review evidence", async () => {
      const f = await fixture();
      await f.designate();
      await expect(
        f.posting.review("", readiness, fixtureOwner),
      ).rejects.toThrow("posting_invalid");
      const review = await f.posting.review(f.digest, readiness, fixtureOwner);
      await expect(
        f.posting.prepare(
          f.command("activate", {
            ...review,
            readiness: { ...readiness, human: "different attestation" },
          }),
          fixtureOwner,
        ),
      ).rejects.toThrow("posting_stale");
      await expect(
        f.posting.review("0".repeat(64), readiness, fixtureOwner),
      ).rejects.toThrow("posting_blocked");
      expect(f.posting.status().state).toBe("disabled");
    });
    it("verifies installed files on startup/activation and blocks tampered files after restart without hashing on every write", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const checksAfterActivate = f.verifyCalls();
      expect(checksAfterActivate).toBeGreaterThan(0);
      await f.rates.owner.run("commit_pawn", fixtureOwner, () => true);
      expect(f.verifyCalls()).toBe(checksAfterActivate);

      writeFileSync(path.join(f.appRoot, "extra"), "unapproved");
      const restarted = new OperationalPostingStore(
        f.db,
        new GoldRateStore(f.db, f.clock, APP_MIGRATIONS).owner,
        f.protection,
        f.runtime,
      );
      expect(restarted.status().effective).toBe(false);
      await expect(
        restarted.owner.run("commit_pawn", fixtureOwner, () => true),
      ).rejects.toThrow();
      // A damaged installation cannot clear its process latch by entering the passphrase again.
      rmSync(path.join(f.appRoot, "extra"));
      await expect(
        restarted.owner.run("commit_pawn", fixtureOwner, () => true),
      ).rejects.toThrow();
    });
    it("checks file contents on startup/activation even when length and timestamps are unchanged", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const stat = statSync(f.file);
      writeFileSync(f.file, "modified program!");
      utimesSync(f.file, stat.atime, stat.mtime);
      expect(statSync(f.file).size).toBe(stat.size);
      const restarted = new OperationalPostingStore(
        f.db,
        new GoldRateStore(f.db, f.clock, APP_MIGRATIONS).owner,
        f.protection,
        f.runtime,
      );
      expect(restarted.status().effective).toBe(false);
      await expect(
        restarted.owner.run("commit_pawn", fixtureOwner, () => true),
      ).rejects.toThrow();
    });
    it("reauthorizes at transaction completion if artifact checking outlives the owner proof", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const original = f.rates.owner.now.bind(f.rates.owner);
      let expired = false;
      vi.spyOn(f.rates.owner, "now").mockImplementation((identity) =>
        new Date(
          Date.parse(original(identity)) + (expired ? 60000 : 0),
        ).toISOString(),
      );
      await expect(
        f.rates.owner.run("commit_pawn", fixtureOwner, () => {
          expired = true;
          return true;
        }),
      ).rejects.toThrow("authorization_denied");
      expect(f.posting.status().state).toBe("active");
    });
    it("uses the same active boundary for real sale/pawn/books stores constructed without a lab grant", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const sales = new JewelrySaleStore(
          f.db,
          f.rates.owner,
          f.rates,
          f.protection,
          false,
        ),
        pawns = new PawnStore(f.db, f.rates.owner, f.protection, false),
        books = new DailyBooksStore(
          f.db,
          f.rates.owner,
          sales,
          pawns,
          f.protection,
          false,
        );
      const w = await books.read(
        { date: null, search: "", pendingId: null },
        fixtureOwner,
      );
      const c = {
        retryId: randomUUID(),
        date: w.today,
        operation: "open" as const,
        amount: "10000000",
        reason: "TEST counted opening",
        expectedBasis: w.day.snapshot.basis,
        expectedRevision: w.day.snapshot.revision,
      };
      await books.prepare(c, fixtureOwner);
      await books.commit(c.retryId, true, fixtureOwner);
      const sale = await f.saleCommand(),
        saved = await sales.finalize(sales.protect(sale), fixtureOwner);
      expect(saved.sale.reference).toBe("SALE-000001");
      const pawn = pawnFixtureCommand("create", 0, "0", "1000000", {
        retryId: randomUUID(),
        contractId: randomUUID(),
        date: pawns.status().date,
      });
      await pawns.prepare(pawn, fixtureOwner);
      const loan = await pawns.commit(pawn.retryId, true, fixtureOwner);
      expect(loan.detail.state.principal).toBe("1000000");
      const result = await books.read(
        { date: null, search: "", pendingId: null },
        fixtureOwner,
      );
      expect(result.day.snapshot.expected).toBe("9937500");
      await f.save(f.command("deactivate"));
      await expect(
        pawns.prepare(
          { ...pawn, retryId: randomUUID(), contractId: randomUUID() },
          fixtureOwner,
        ),
      ).rejects.toThrow("pawn_disabled");
      expect((await sales.detail(saved.sale.id, fixtureOwner)).id).toBe(
        saved.sale.id,
      );
    });
    it("uses explicit operational activation for buybacks without a lab grant and preserves paused pending/history evidence", async () => {
      const f = await fixture(),
        buybacks = new CustomerBuybackStore(
          f.db,
          f.rates.owner,
          f.rates,
          f.sales,
          f.protection,
          false,
        ),
        labFlag = new CustomerBuybackStore(
          f.db,
          f.rates.owner,
          f.rates,
          f.sales,
          f.protection,
          true,
        );
      expect(buybacks.enabled).toBe(false);
      expect(labFlag.enabled).toBe(false);
      expect(() => buybacks.review(fixtureBuybackEntry())).toThrow(
        "buyback_disabled",
      );
      await expect(buybacks.prepare({}, fixtureOwner)).rejects.toThrow(
        "buyback_disabled",
      );
      await f.designate();
      expect(buybacks.enabled).toBe(false);
      await f.activate();
      expect(buybacks.enabled).toBe(true);
      await f.rates.write(
        {
          operation: "publish_shop_rate",
          retryId: randomUUID(),
          purityGradeId: "15-pae",
          purpose: "SHOP_BUY",
          amountText: "7500000",
          confirm: true,
          confirmDate: f.rates.read().rateDate,
          expectedCurrent: null,
        },
        fixtureOwner,
      );
      const review = buybacks.review(fixtureBuybackEntry()),
        command = captureBuybackCommand({
          retryId: randomUUID(),
          review,
          customer: {
            name: "TEST seller",
            address: "TEST village",
            phone: null,
          },
          sellerEntitled: true,
          payment: {
            cash: review.calculation.payableMmk.numerator,
            mmqr: "0",
            bank: "0",
            provider: null,
            electronicVerified: false,
            payoutCompleted: true,
          },
        });
      await expect(
        buybacks.prepare(command, "wrong-synthetic-owner-credential"),
      ).rejects.toThrow("authorization_denied");
      expect(f.db.get("SELECT count(*) n FROM buyback_pending")?.n).toBe(0n);
      await buybacks.prepare(command, fixtureOwner);
      expect(
        await buybacks.read(
          { search: "", after: null, pendingId: command.retryId },
          fixtureOwner,
        ),
      ).toMatchObject({
        enabled: true,
        records: [],
        pending: { status: "prepared", available: true },
      });
      const saved = await buybacks.commit(command.retryId, true, fixtureOwner),
        pending = { ...command, retryId: randomUUID() };
      expect(saved.reference).toBe("BUY-000001");
      await buybacks.prepare(pending, fixtureOwner);
      await f.save(f.command("deactivate"));
      expect(buybacks.enabled).toBe(false);
      expect(labFlag.enabled).toBe(false);
      expect(() => labFlag.review(fixtureBuybackEntry())).toThrow(
        "buyback_disabled",
      );
      await expect(
        buybacks.prepare({ ...command, retryId: randomUUID() }, fixtureOwner),
      ).rejects.toThrow("buyback_disabled");
      await expect(
        buybacks.commit(pending.retryId, true, fixtureOwner),
      ).rejects.toThrow("buyback_disabled");
      expect(
        await buybacks.recover(pending.retryId, fixtureOwner),
      ).toMatchObject({
        status: "prepared",
        prepared: { id: pending.retryId, command: pending },
        available: false,
      });
      expect(await buybacks.detail(saved.id, fixtureOwner)).toEqual(saved);
      expect(
        await buybacks.read(
          { search: "", after: null, pendingId: pending.retryId },
          fixtureOwner,
        ),
      ).toMatchObject({
        enabled: false,
        records: [saved],
        pending: { status: "prepared", available: false },
      });
      expect(await buybacks.recover(command.retryId, fixtureOwner)).toEqual({
        status: "committed",
        record: saved,
      });
      expect(f.db.get("SELECT count(*) n FROM buyback_records")?.n).toBe(1n);
      expect(f.db.get("SELECT count(*) n FROM buyback_pending")?.n).toBe(2n);
      expect(
        f.db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
      ).toBe("2");
      await expect(f.activate()).rejects.toThrow("posting_blocked");
      await buybacks.abandon(pending.retryId, fixtureOwner);
      await f.activate();
      expect(buybacks.enabled).toBe(true);
      expect(
        await buybacks.commit(command.retryId, true, fixtureOwner),
      ).toEqual(saved);
      expect(f.db.get("SELECT count(*) n FROM buyback_records")?.n).toBe(1n);
      const finalAttempt = { ...command, retryId: randomUUID() };
      await buybacks.prepare(finalAttempt, fixtureOwner);
      const check = f.posting.check.bind(f.posting);
      let checkCount = 0;
      vi.spyOn(f.posting, "check").mockImplementation((...args) => {
        checkCount++;
        if (checkCount === 3) throw new AuthorizationDeniedError();
        return check(...args);
      });
      await expect(
        buybacks.commit(finalAttempt.retryId, true, fixtureOwner),
      ).rejects.toThrow("authorization_denied");
      for (const table of [
        "buyback_records",
        "buyback_payments",
        "buyback_holding",
        "buyback_audit",
      ])
        expect(f.db.get(`SELECT count(*) n FROM ${table}`)?.n).toBe(1n);
      expect(
        f.db.get("SELECT count(*) n FROM buyback_resolutions WHERE id=?", [
          finalAttempt.retryId,
        ])?.n,
      ).toBe(0n);
      expect(
        f.db.get("SELECT next_counter FROM buyback_sequence")?.next_counter,
      ).toBe("2");
      expect(f.posting.canPost()).toBe(true);
    });
    it("guards exchange operational activation and paused pending outcomes without a lab grant", async () => {
      const f = await fixture(),
        buybacks = new CustomerBuybackStore(
          f.db,
          f.rates.owner,
          f.rates,
          f.sales,
          f.protection,
          false,
        ),
        ex = new GoldExchangeStore(
          f.db,
          f.rates.owner,
          f.sales,
          buybacks,
          f.protection,
          false,
        );
      expect(ex.enabled).toBe(false);
      expect(() => ex.review({})).toThrow("exchange_disabled");
      await f.designate();
      await f.activate();
      expect(ex.enabled).toBe(true);
      await f.rates.write(
        {
          operation: "publish_shop_rate",
          retryId: randomUUID(),
          purityGradeId: "15-pae",
          purpose: "SHOP_BUY",
          amountText: "7500000",
          confirm: true,
          confirmDate: f.rates.read().rateDate,
          expectedCurrent: null,
        },
        fixtureOwner,
      );
      const sale = await f.saleCommand(),
        review = ex.review({
          itemId: sale.review.item.id,
          pricing: sale.review.pricing,
          entry: fixtureBuybackEntry(),
        }),
        command = {
          retryId: randomUUID(),
          review,
          customer: sale.customer,
          sellerEntitled: true as const,
          newItemVerified: true as const,
          payment: {
            cash: "297500",
            tender: "300000",
            mmqr: "0",
            bank: "0",
            provider: null,
            electronicVerified: false,
            completed: true,
          },
        };
      await ex.prepare(command, fixtureOwner);
      await f.save(f.command("deactivate"));
      expect(ex.enabled).toBe(false);
      await expect(
        ex.commit(command.retryId, true, fixtureOwner),
      ).rejects.toThrow("exchange_disabled");
      expect(
        (await ex.read({ search: "", after: null }, fixtureOwner)).pending,
      ).toMatchObject({ status: "prepared", available: false });
      await expect(f.activate()).rejects.toThrow("posting_blocked");
      await ex.abandon(command.retryId, fixtureOwner);
      await f.activate();
      const next = { ...command, retryId: randomUUID() };
      await ex.prepare(next, fixtureOwner);
      const r = await ex.commit(next.retryId, true, fixtureOwner);
      expect([r.saleReference, r.buybackReference]).toEqual([
        "SALE-000001",
        "BUY-000001",
      ]);
      expect(f.db.get("SELECT count(*) n FROM exchange_records")?.n).toBe(1n);
    });
    it("allows verified uncommitted book cancellation while paused without cash effects", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const pawns = new PawnStore(f.db, f.rates.owner, f.protection, false),
        books = new DailyBooksStore(
          f.db,
          f.rates.owner,
          f.sales,
          pawns,
          f.protection,
          false,
        );
      const w = await books.read(
          { date: null, search: "", pendingId: null },
          fixtureOwner,
        ),
        c = {
          retryId: randomUUID(),
          date: w.today,
          operation: "open" as const,
          amount: "5000000",
          reason: "TEST uncommitted opening",
          expectedBasis: w.day.snapshot.basis,
          expectedRevision: w.day.snapshot.revision,
        };
      await books.prepare(c, fixtureOwner);
      await f.save(f.command("deactivate"));
      expect((await books.abandon(c.retryId, fixtureOwner)).abandoned).toBe(
        true,
      );
      expect(f.db.get("SELECT count(*) AS n FROM book_events")?.n).toBe(0n);
    });
    it("authenticates non-persistence of a rejected prepare only in intact never-restored history", async () => {
      const f = await fixture(),
        id = randomUUID();
      expect((await f.posting.recover(id, fixtureOwner)).outcome).toBe(
        "not_prepared",
      );
      f.db.transaction((tx) => tx.run("UPDATE recovery_control SET locked=1"));
      await expect(f.posting.recover(id, fixtureOwner)).rejects.toThrow(
        "posting_blocked",
      );
    });
    it("keeps unknown requests locked, resolves lost replies exactly, and never reactivates on old replay", async () => {
      const f = await fixture();
      await f.designate();
      const c = f.command(
        "activate",
        await f.posting.review(f.digest, readiness, fixtureOwner),
      );
      await f.posting.prepare(c, fixtureOwner);
      expect((await f.posting.recover(c.requestId, fixtureOwner)).outcome).toBe(
        "prepared",
      );
      await f.posting.commit(c.requestId, fixtureOwner); // simulate lost successful reply
      await f.save(f.command("deactivate"));
      const replay = await f.posting.commit(c.requestId, fixtureOwner);
      expect(replay.historicalState?.state).toBe("active");
      expect(replay.current.state).toBe("disabled");
      expect(replay.current.effective).toBe(false);
      await expect(
        f.posting.abandon(c.requestId, fixtureOwner),
      ).rejects.toThrow("posting_stale");
    });
    it("deactivates while requests remain pending and never deletes them", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const c = f.command("deactivate");
      await f.posting.prepare(c, fixtureOwner);
      const d = f.command("deactivate");
      await f.save(d);
      expect(f.posting.status().pendingIds).toContain(c.requestId);
      await f.posting.abandon(c.requestId, fixtureOwner);
      expect(f.posting.status().pendingIds).toHaveLength(0);
      expect(f.db.get("SELECT count(*) AS n FROM posting_requests")?.n).toBe(
        4n,
      );
    });
    it("does not activate through recovery locks and permits owner pause while locked", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      f.db.transaction((tx) => tx.run("UPDATE recovery_control SET locked=1"));
      await f.save(f.command("deactivate"));
      expect(f.posting.status().state).toBe("disabled");
      await expect(
        f.posting.review(f.digest, readiness, fixtureOwner),
      ).rejects.toThrow();
      expect(f.db.get("SELECT locked FROM recovery_control")?.locked).toBe(1n);
    });
    it("does not infer empty pending state from missing or conflicting browser evidence", async () => {
      const f = await fixture();
      await f.designate();
      f.setPending({
        sale: "unknown encrypted command",
        inventory: null,
        posting: null,
      });
      await expect(
        f.posting.review(f.digest, readiness, fixtureOwner),
      ).rejects.toThrow("posting_blocked");
      expect(f.posting.status().state).toBe("disabled");
    });
    it("atomically rolls back activation if its audit insert fails", async () => {
      const f = await fixture();
      await f.designate();
      const c = f.command(
        "activate",
        await f.posting.review(f.digest, readiness, fixtureOwner),
      );
      await f.posting.prepare(c, fixtureOwner);
      f.db.transaction((tx) =>
        tx.run(
          "CREATE TRIGGER fail_posting_test BEFORE INSERT ON posting_events BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END",
        ),
      );
      await expect(
        f.posting.commit(c.requestId, fixtureOwner),
      ).rejects.toThrow();
      expect(readPostingState(f.db).state).toBe("disabled");
      expect(
        f.db.get("SELECT count(*) AS n FROM posting_local_binding")?.n,
      ).toBe(0n);
    });
    it("exports V5 evidence without a local grant and restores active sources disabled/locked", async () => {
      const f = await fixture();
      await f.designate();
      await f.activate();
      const service = new ProtectedRecoveryService(
          f.db,
          f.rates,
          f.protection,
          f.root,
        ),
        archive = path.join(f.root, "portable.posbackup");
      const before = serial(readPostingState(f.db));
      const summary = await service.backup(archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const payload = JSON.parse(
        await decryptArchive(readFileSync(archive), fixtureKey),
      );
      expect(payload.version).toBe("GOLD-PROTECTED-BACKUP-V9");
      expect(payload.data.posting_local_binding).toBeUndefined();
      const target = path.join(f.root, "restored"),
        protection = independentTestProtection();
      await restoreProtectedArchive(
        archive,
        target,
        fixtureKey,
        fixtureOwner,
        protection,
        summary.ownerFingerprint,
      );
      const db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
      dbs.push(db);
      const state = readPostingState(db);
      expect(state).toMatchObject({
        state: "disabled",
        purpose: "operational",
        sourceInstanceId: f.posting.status().instanceId,
      });
      expect(db.get("SELECT locked FROM recovery_control")?.locked).toBe(1n);
      expect(db.get("SELECT count(*) AS n FROM posting_local_binding")?.n).toBe(
        0n,
      );
      expect(serial(readPostingState(f.db))).toBe(before);
      verifyPostingJournal(db, protection);
      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS),
        posting = new OperationalPostingStore(db, rates.owner, protection, {
          ...f.runtime,
          profile: target,
        });
      posting.setBrowserPending(async () => ({
        sale: null,
        inventory: null,
        posting: null,
      }));
      const recovery = new ProtectedRecoveryService(
        db,
        rates,
        protection,
        target,
      );
      await recovery.confirm(
        {
          lastReference: null,
          lastAtUtc: null,
          nextCounter: "1",
          complete: true,
          pendingReviewed: true,
        },
        fixtureOwner,
        { sale: null, inventory: null },
      );
      expect(posting.status().effective).toBe(false);
      await expect(
        rates.owner.run("commit_pawn", fixtureOwner, () => true),
      ).rejects.toThrow();
      const review = await posting.review(f.digest, readiness, fixtureOwner),
        c = {
          requestId: randomUUID(),
          action: "activate" as const,
          instanceId: state.instanceId,
          expectedRevision: posting.status().revision,
          reason: "TEST separate target authorization",
          review,
        };
      await posting.prepare(c, fixtureOwner);
      await posting.commit(c.requestId, fixtureOwner);
      expect(posting.status().effective).toBe(true);
    });
    it("keeps a nonempty V4 restore unclassified and blocked even after continuity reconciliation", async () => {
      const f = await fixture();
      await f.inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: (
            await import("../../src/core/gold/inventoryRegistration.test-support")
          ).fixtureInventoryDraft(),
        },
        fixtureOwner,
      );
      const recovery = new ProtectedRecoveryService(
          f.db,
          f.rates,
          f.protection,
          f.root,
        ),
        archive = path.join(f.root, "v5.posbackup"),
        old = path.join(f.root, "v4.posbackup");
      const summary = await recovery.backup(archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const data = JSON.parse(
        await decryptArchive(readFileSync(archive), fixtureKey),
      );
      data.version = "GOLD-PROTECTED-BACKUP-V4";
      data.migrations = data.migrations.slice(0, 7);
      delete data.summary.posting;
      delete data.summary.buybacks;
      delete data.summary.exchanges;
      delete data.summary.stocktaking;
      for (const key of Object.keys(data.data))
        if (
          key.startsWith("posting_") ||
          key.startsWith("buyback_") ||
          key.startsWith("exchange_") ||
          key.startsWith("stocktaking_") ||
          key.startsWith("shop_profile") ||
          key.startsWith("inventory_tag") ||
          key.startsWith("expense_") ||
          key === "shop_expenses" ||
          key === "media_attachments"
        )
          delete data.data[key];
      writeFileSync(
        old,
        await encryptArchive(JSON.stringify(data), fixtureKey),
      );
      const bytes = readFileSync(old);
      const target = path.join(f.root, "legacy"),
        protection = independentTestProtection();
      await restoreProtectedArchive(
        old,
        target,
        fixtureKey,
        fixtureOwner,
        protection,
        summary.ownerFingerprint,
      );
      const db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
      dbs.push(db);
      const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS),
        posting = new OperationalPostingStore(db, rates.owner, protection, {
          ...f.runtime,
          profile: target,
        });
      posting.setBrowserPending(async () => ({
        sale: null,
        inventory: null,
        posting: null,
      }));
      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      await new ProtectedRecoveryService(db, rates, protection, target).confirm(
        {
          lastReference: null,
          lastAtUtc: null,
          nextCounter: "1",
          complete: true,
          pendingReviewed: true,
        },
        fixtureOwner,
        { sale: null, inventory: null },
      );
      const s = posting.status(),
        command = {
          requestId: randomUUID(),
          action: "designate" as const,
          instanceId: s.instanceId,
          expectedRevision: s.revision,
          reason: "TEST legacy refusal",
          review: null,
        };
      await posting.prepare(command, fixtureOwner);
      await expect(
        posting.commit(command.requestId, fixtureOwner),
      ).rejects.toThrow("posting_blocked");
      expect(posting.status().purpose).toBe("unclassified");
      expect(readFileSync(old)).toEqual(bytes);
    });
    it("rejects unknown operation names instead of treating them as read-only", async () => {
      const f = await fixture();
      await expect(
        f.rates.owner.run(
          "unknown_operation" as LocalOwnerOperation,
          fixtureOwner,
          () => true,
        ),
      ).rejects.toThrow("authorization_denied");
    });
    it("supports 1-step activateLive after opening stock/rates, handles software updates, and pauses cleanly", async () => {
      const f = await fixture();
      // Opening stock & rates entered BEFORE activation must NOT brick the profile
      const inventory = new InventoryStore(f.db, f.rates.owner);
      await inventory.register(
        {
          operation: "register_inventory",
          retryId: randomUUID(),
          draft: fixtureInventoryDraft(),
        },
        fixtureOwner,
      );
      expect(f.db.get("SELECT count(*) AS n FROM inventory_items")?.n).toBe(1n);
      const liveStatus = await f.posting.activateLive(
        "Shop opening live mode",
        fixtureOwner,
      );
      expect(liveStatus.purpose).toBe("operational");
      expect(liveStatus.state).toBe("active");
      expect(liveStatus.effective).toBe(true);
      expect(f.posting.isLiveOperational()).toBe(true);
      expect(f.rates.owner.isLiveOperational()).toBe(true);
      verifyPostingJournal(f.db, f.protection);

      // Software update: new manifest/commit re-activates cleanly in 1 step
      writeFileSync(f.file, "updated program v2");
      const v2Manifest = JSON.stringify({
        format: "gold-shop-workstation-candidate-v2",
        postingCapability: "owner-authorized-operational-v1",
        defaultPosting: "disabled",
        sourceCommit: "2".repeat(40),
        sourceStatus: "",
        sourceDiffSha256: manifestDigest(""),
        files: [
          {
            path: "program.js",
            bytes: 18,
            sha256: manifestDigest("updated program v2"),
          },
        ],
      });
      writeFileSync(
        path.join(f.appRoot, "candidate-manifest.json"),
        v2Manifest,
      );
      const restarted = new OperationalPostingStore(
        f.db,
        new GoldRateStore(f.db, f.clock, APP_MIGRATIONS).owner,
        f.protection,
        f.runtime,
      );
      restarted.setBrowserPending(async () => ({
        sale: null,
        inventory: null,
        posting: null,
      }));
      expect(restarted.status().effective).toBe(false);
      expect(restarted.status().updatePending).toBe(true);
      const resumed = await restarted.activateLive(
        "Confirm v2 update",
        fixtureOwner,
      );
      expect(resumed.effective).toBe(true);
      expect(resumed.sourceCommit).toBe("2".repeat(40));
      verifyPostingJournal(f.db, f.protection);

      const paused = await restarted.deactivateLive(
        "End of day pause",
        fixtureOwner,
      );
      expect(paused.state).toBe("disabled");
      expect(paused.effective).toBe(false);
      expect(restarted.isLiveOperational()).toBe(false);
      verifyPostingJournal(f.db, f.protection);
    });
    it("rejects activateLive on synthetic profiles and allows recover not_prepared on confirmed restored profiles", async () => {
      const syn = await fixture("synthetic");
      await expect(
        syn.posting.activateLive("Should block", fixtureOwner),
      ).rejects.toThrow("posting_blocked");

      const f = await fixture();
      await f.posting.activateLive("Initial live", fixtureOwner);
      const archive = path.join(f.root, "restored.posbackup"),
        target = path.join(f.root, "target");
      const recovery = new ProtectedRecoveryService(
        f.db,
        f.rates,
        f.protection,
        f.root,
      );
      await recovery.backup(archive, fixtureOwner, fixtureKey, {
        sale: null,
        inventory: null,
      });
      const targetProtection = independentTestProtection();
      await restoreProtectedArchive(
        archive,
        target,
        fixtureKey,
        fixtureOwner,
        targetProtection,
        recovery.status().ownerFingerprint,
      );
      const targetDb = new SqliteConnection(
        path.join(target, "rates-v1.sqlite"),
      );
      dbs.push(targetDb);
      const targetRates = new GoldRateStore(targetDb, f.clock, APP_MIGRATIONS);
      const targetPosting = new OperationalPostingStore(
        targetDb,
        targetRates.owner,
        targetProtection,
        {
          namespace: "operational",
          profile: target,
          verifyArtifact: f.runtime.verifyArtifact,
          inspectArtifact: f.runtime.inspectArtifact,
        },
      );
      targetPosting.setBrowserPending(async () => ({
        sale: null,
        inventory: null,
        posting: null,
      }));
      // Locked while continuity is unconfirmed
      await expect(
        targetPosting.activateLive("Before continuity", fixtureOwner),
      ).rejects.toThrow("authorization_denied");
      // Confirm continuity, then recover(unknownId) must NOT deadlock
      const targetRecovery = new ProtectedRecoveryService(
        targetDb,
        targetRates,
        targetProtection,
        target,
      );
      renameSync(
        path.join(target, "restored-pending-v1"),
        path.join(target, "restored-pending-installed-v1"),
      );
      const st = targetRecovery.status();
      await targetRecovery.confirm(
        {
          lastReference: st.lastReference,
          lastAtUtc: st.lastAtUtc,
          nextCounter: st.nextCounter,
          complete: true,
          pendingReviewed: true,
        },
        fixtureOwner,
        { sale: null, inventory: null },
      );
      expect(
        (await targetPosting.recover(randomUUID(), fixtureOwner)).outcome,
      ).toBe("not_prepared");
    });
  },
);
