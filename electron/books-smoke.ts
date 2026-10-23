// Test-only entry: temporary synthetic profiles, never normal startup or real accounts.
import assert from "node:assert/strict";
import { app, session } from "electron";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { launchDesktop } from "./host.js";
import {
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "./testing/recovery-fixtures.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { GoldRateStore } from "./rates/store.js";
import { JewelrySaleStore } from "./sales/store.js";
import { PawnStore } from "./pawn/store.js";
import { DailyBooksStore } from "./books/store.js";
import { attachBookIpc } from "./books/ipc.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { restoreViaWorker } from "./recovery/workerRunner.js";
import {
  activateRestoredProfile,
  selectedRecoveryProfile,
} from "./recovery/activation.js";
import { pawnFixtureCommand } from "../src/core/pawn/desk.test-support.js";
import { BookError } from "../src/core/operations/dailyBooks.js";
const index = process.argv.indexOf("--books-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1)!;
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-books-smoke-") ||
  !["source", "target", "reopened"].includes(phase)
)
  throw new Error("invalid_books_smoke_path");
const source = path.join(root, "source"),
  target = path.join(root, "target"),
  selector = path.join(root, "selector"),
  archive = path.join(root, "test.posbackup");
mkdirSync(source, { recursive: true });
mkdirSync(selector, { recursive: true });
const profile =
  phase === "source"
    ? source
    : phase === "target"
      ? target
      : selectedRecoveryProfile(selector);
app.setPath("userData", profile);
let stage = "ready";
async function run() {
  let code = 1;
  const timeout = setTimeout(() => {
    console.error(`Books smoke timeout:${phase}:${stage}`);
    app.exit(1);
  }, 150000);
  try {
    await app.whenReady();
    let db: SqliteConnection,
      rates: GoldRateStore,
      sales: JewelrySaleStore,
      clock: () => string;
    if (phase === "source") {
      const f = await recoveryFixture(
        source,
        windowsSaleProtection,
        false,
        APP_MIGRATIONS,
        Date.now(),
      );
      ({ db, rates, sales, clock } = f);
      const command = await f.command();
      await sales.finalize(sales.protect(command), fixtureOwner);
      const pawns = new PawnStore(db, rates.owner, windowsSaleProtection, true),
        c = {
          ...pawnFixtureCommand(),
          date: pawns.status().date,
          retryId: randomUUID(),
          contractId: randomUUID(),
          payment: {
            cash: "၆00000",
            tender: "၆00000",
            mmqr: "300000",
            bank: "100000",
            electronicVerified: true,
          },
        };
      await pawns.prepare(c, fixtureOwner);
      await pawns.commit(c.retryId, true, fixtureOwner);
      const r = {
        ...pawnFixtureCommand("redeem", 0, "1", "1020000"),
        date: pawns.status().date,
        retryId: randomUUID(),
        contractId: c.contractId,
        payment: {
          cash: "၄00000",
          tender: "၅00000",
          mmqr: "500000",
          bank: "120000",
          electronicVerified: true,
        },
      };
      await pawns.prepare(r, fixtureOwner);
      await pawns.commit(r.retryId, true, fixtureOwner);
    } else {
      assert.equal(profile, target);
      db = new SqliteConnection(path.join(profile, "rates-v1.sqlite"));
      let millis = Math.max(
        Date.now(),
        Date.parse(
          String(
            db.get(
              "SELECT clock_highwater FROM rate_identity WHERE singleton=1",
            )?.clock_highwater,
          ),
        ),
      );
      clock = () => new Date((millis += 2000)).toISOString();
      rates = new GoldRateStore(db, clock, APP_MIGRATIONS);
      sales = new JewelrySaleStore(
        db,
        rates.owner,
        rates,
        windowsSaleProtection,
        true,
      );
    }
    const pawns = new PawnStore(db, rates.owner, windowsSaleProtection, true),
      books = new DailyBooksStore(
        db,
        rates.owner,
        sales,
        pawns,
        windowsSaleProtection,
        true,
      ),
      recovery = new ProtectedRecoveryService(
        db,
        rates,
        windowsSaleProtection,
        profile,
      );
    stage = "initial-integrity";
    books.verifyRecovery();
    let lose = false;
    let lastReadCode = "none";
    const originalRead = books.read.bind(books);
    books.read = async (...args) => {
      try {
        const v = await originalRead(...args);
        lastReadCode = "none";
        return v;
      } catch (e) {
        lastReadCode =
          e instanceof BookError
            ? e.code
            : e instanceof Error && e.message === "authorization_denied"
              ? "authorization_denied"
              : "unexpected";
        throw e;
      }
    };
    const original = books.commit.bind(books);
    books.commit = async (...args) => {
      const result = await original(...args);
      if (lose && !result.replayed) {
        lose = false;
        throw new BookError("book_storage_unavailable");
      }
      return result;
    };
    let loseCancellation = false;
    const originalAbandon = books.abandon.bind(books);
    books.abandon = async (...args) => {
      const result = await originalAbandon(...args);
      if (loseCancellation) {
        loseCancellation = false;
        throw new BookError("book_storage_unavailable");
      }
      return result;
    };
    session
      .fromPartition("persist:pos-preview")
      .enableNetworkEmulation({ offline: true });
    let detach = () => {};
    const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach: (w) => {
          detach = attachBookIpc(w, books, false);
        },
      }),
      wc = window.webContents;
    const evaluate = (s: string) => wc.executeJavaScript(s) as Promise<unknown>;
    async function wait(s: string) {
      for (let i = 0; i < 200; i++) {
        if (await evaluate(s)) return;
        await delay(50);
      }
      throw new Error(`books_condition:${stage}`);
    }
    async function change(id: string, value: string) {
      await evaluate(
        `(()=>{const e=document.getElementById(${JSON.stringify(id)});const p=e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
    }
    const click = (id: string) =>
      evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    async function auth(id: string) {
      await change("book-passphrase", fixtureOwner);
      await click(id);
      await wait(`!document.getElementById('book-passphrase').disabled`);
    }
    async function load() {
      await auth("book-load");
      if (lastReadCode !== "none")
        throw new BookError(
          lastReadCode === "unexpected"
            ? "book_storage_unavailable"
            : (lastReadCode as import("../src/core/operations/dailyBooks.js").BookErrorCode),
        );
      await wait("document.querySelector('[data-book-totals]')");
    }
    async function plan(op: string, amount: string, reason = "") {
      await change("book-operation", op);
      await change("book-amount", amount);
      await change("book-reason", reason);
      await auth("book-prepare");
      await wait("document.querySelector('[data-book-review]')");
    }
    async function commit() {
      await click("book-reviewed");
      await auth("book-commit");
      await wait("document.querySelector('[data-book-outcome]')");
    }
    try {
      await evaluate(
        "history.pushState({},'', '/daily-books');dispatchEvent(new PopStateEvent('popstate'))",
      );
      await wait("document.querySelector('[data-daily-books]')");
      stage = "owner-denial";
      await change("book-passphrase", "wrong-synthetic-password");
      await click("book-load");
      await wait("document.querySelector('[role=alert]')");
      assert.equal(
        db.get("SELECT count(*) AS n FROM book_events")?.n,
        phase === "source" ? 0n : phase === "target" ? 4n : 5n,
      );
      stage = "authenticated-load";
      await load();
      assert.equal(
        await evaluate(
          "Array.from(document.querySelectorAll('.record-list li')).some(e=>e.textContent.includes('PAWN-000001')&&e.textContent.includes('600,000'))",
        ),
        true,
      );
      if (phase === "source") {
        stage = "cash-book-workflow";
        await plan("open", "2000000");
        await commit();
        await load();
        await plan("cash_in", "5000", "synthetic extra cash");
        await commit();
        await load();
        await plan("cash_out", "2000", "synthetic cash expense");
        await commit();
        await load();
        const view = await books.read(
          { date: null, search: "", pendingId: null },
          fixtureOwner,
        );
        assert.equal(view.day.snapshot.expected, "2740500");
        assert.equal(view.day.snapshot.totals.principalRepaid, "1000000");
        assert.equal(view.day.snapshot.totals.interestReceived, "20000");
        assert.equal(view.day.snapshot.totals.mmqrIn, "500000");
        assert.equal(view.day.snapshot.totals.mmqrOut, "300000");
        await plan("close", "2740000");
        lose = true;
        await click("book-reviewed");
        await auth("book-commit");
        await wait("document.querySelector('[role=alert]')");
        assert.equal(db.get("SELECT count(*) AS n FROM book_events")?.n, 4n);
        await auth("book-recover");
        await wait("document.querySelector('[data-book-outcome]')");
        assert.equal(db.get("SELECT count(*) AS n FROM book_events")?.n, 4n);
        await load();
        stage = "layouts";
        for (const language of ["en", "my"]) {
          await evaluate(
            `localStorage.setItem('pos-preview-language',${JSON.stringify(language)})`,
          );
          const button = language === "my" ? "မြန်မာ" : "English";
          await evaluate(
            `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(button)})?.click()`,
          );
          for (const width of [390, 1100]) {
            window.setContentSize(width, 900);
            await delay(150);
            await evaluate(
              "document.getElementById('book-passphrase').focus()",
            );
            const layout = (await evaluate(
              "({overflow:document.documentElement.scrollWidth>innerWidth,focus:document.activeElement.id})",
            )) as { overflow: boolean; focus: string };
            assert.equal(layout.overflow, false);
            assert.equal(layout.focus, "book-passphrase");
            writeFileSync(
              path.join(root, `books-${language}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
            await evaluate(
              "document.querySelector('[data-book-totals]').scrollIntoView({block:'start'})",
            );
            writeFileSync(
              path.join(root, `totals-${language}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
            await evaluate(
              "document.getElementById('book-amount').focus();document.getElementById('book-amount').scrollIntoView({block:'center'})",
            );
            writeFileSync(
              path.join(root, `action-${language}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
          }
        }
        await evaluate(
          "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='English')?.click()",
        );
        stage = "lost-cancellation-response";
        await plan("cash_in", "999", "synthetic cancelled request");
        const cancelledId = (await evaluate(
          "localStorage.getItem('pos-daily-books-pending-v1')",
        )) as string;
        loseCancellation = true;
        await auth("book-abandon");
        await wait(
          "document.getElementById('book-recover') && !document.getElementById('book-prepare')",
        );
        assert.equal(db.get("SELECT count(*) AS n FROM book_events")?.n, 4n);
        assert.equal(
          db.get("SELECT operation FROM book_resolutions WHERE id=?", [
            cancelledId,
          ])?.operation,
          "abandoned",
        );
        // Replace the renderer document; recover the browser's retained pointer.
        await new Promise<void>((resolve) => {
          wc.once("did-finish-load", () => resolve());
          wc.reload();
        });
        await wait("document.getElementById('book-recover')");
        await change("book-passphrase", "wrong-synthetic-password");
        await click("book-recover");
        await wait("!document.getElementById('book-passphrase').disabled");
        assert.equal(
          await evaluate("localStorage.getItem('pos-daily-books-pending-v1')"),
          cancelledId,
        );
        await load();
        assert.equal(
          await evaluate("localStorage.getItem('pos-daily-books-pending-v1')"),
          null,
        );
        assert.equal(
          await evaluate("!!document.getElementById('book-prepare')"),
          true,
        );
        assert.equal(db.get("SELECT count(*) AS n FROM book_events")?.n, 4n);
        await plan("cash_in", "1000", "pending after restart");
        const summary = await recovery.backup(
          archive,
          fixtureOwner,
          fixtureKey,
          { sale: null, inventory: null },
        );
        writeFileSync(
          path.join(root, "notes.json"),
          JSON.stringify({
            fingerprint: summary.ownerFingerprint,
            books: summary.books,
          }),
        );
        stage = "protected-worker-restore";
        const restored = await restoreViaWorker(
          archive,
          target,
          fixtureKey,
          fixtureOwner,
          summary.ownerFingerprint,
        );
        assert.equal(restored.locked, true);
      } else if (phase === "target") {
        stage = "locked-restored-pending";
        const before = books.verifyRecovery();
        assert.equal(before.pendingCount, 1);
        const id = String(
          db.get(
            "SELECT p.id FROM book_pending p LEFT JOIN book_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          )?.id,
        );
        await assert.rejects(() => books.commit(id, true, fixtureOwner));
        assert.equal(db.get("SELECT count(*) AS n FROM book_events")?.n, 4n);
        renameSync(
          path.join(target, "restored-pending-v1"),
          path.join(target, "restored-pending-installed-v1"),
        );
        const summary = recovery.status();
        await recovery.confirm(
          {
            lastReference: summary.lastReference,
            lastAtUtc: summary.lastAtUtc,
            nextCounter: summary.nextCounter,
            complete: true,
            pendingReviewed: true,
            pawnLastReference: summary.pawn!.lastReference,
            pawnLastAtUtc: summary.pawn!.lastAtUtc,
            pawnNextCounter: summary.pawn!.nextCounter,
            pawnEvents: summary.pawn!.events,
            pawnLastEventAtUtc: summary.pawn!.lastEventAtUtc,
            bookEvents: String(before.events),
            bookLastAtUtc: before.lastAtUtc,
          },
          fixtureOwner,
          { sale: null, inventory: null },
        );
        await load();
        await commit();
        await load();
        assert.equal(
          (
            await books.read(
              { date: null, search: "", pendingId: null },
              fixtureOwner,
            )
          ).day.closeStale,
          true,
        );
        assert.equal(
          (await books.commit(id, true, fixtureOwner)).replayed,
          true,
        );
        assert.equal(db.get("SELECT count(*) AS n FROM book_events")?.n, 5n);
        activateRestoredProfile(selector, target);
      } else {
        stage = "selected-profile-restart";
        const cancelled = db.get(
          "SELECT id FROM book_resolutions WHERE operation='abandoned'",
        );
        assert.ok(cancelled);
        assert.deepEqual(await books.recover(cancelled.id, fixtureOwner), {
          status: "abandoned",
        });
        const view = await books.read(
          { date: null, search: "", pendingId: null },
          fixtureOwner,
        );
        assert.equal(view.day.snapshot.expected, "2741500");
        assert.equal(view.day.lastClose?.discrepancy, "-500");
        assert.equal(view.day.closeStale, true);
        assert.equal(books.verifyRecovery().pendingCount, 0);
        assert.equal(db.get("SELECT count(*) AS n FROM jewelry_sales")?.n, 1n);
        assert.equal(pawns.verifyRecovery().contracts, 1);
        assert.equal(pawns.verifyRecovery().events, "2");
      }
      stage = "security";
      assert.equal(await evaluate("typeof require"), "undefined");
      assert.equal(
        app.getAppMetrics().find((m) => m.pid === wc.getOSProcessId())
          ?.sandboxed,
        true,
      );
      assert.equal(await evaluate("typeof process"), "undefined");
      console.log(
        `Books smoke passed:${phase} ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite: db.get("SELECT sqlite_version() AS version")?.version, summary: books.verifyRecovery() })}`,
      );
      code = 0;
    } finally {
      detach();
      window.destroy();
      db.close();
    }
  } catch (error) {
    const code =
      error instanceof BookError
        ? error.code
        : error instanceof Error && error.message === "authorization_denied"
          ? "authorization_denied"
          : "check_failed";
    console.error(`Books smoke failed:${phase}:${stage}:${code}`);
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}
void run();
