// Test-only isolated Windows preload/IPC/SQLite/DPAPI/recovery workflow. Fresh synthetic profiles only.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { app, session } from "electron";
import expensePolicy from "../src/config/expense-categories.json";
import { EXPENSE_POLICY_VERSION } from "../src/core/operations/shopExpenses.js";
import type { RecoverySummary } from "../src/services/protectedRecovery.js";
import type {
  ExpenseResult,
  ExpenseWorkspace,
} from "../src/services/shopExpenses.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { attachBookIpc } from "./books/ipc.js";
import { attachBuybackIpc } from "./buyback/ipc.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { attachExpenseIpc, printExpense } from "./expenses/ipc.js";
import { launchDesktop } from "./host.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachOperationsIpc } from "./operations/ipc.js";
import { attachOwnerSessionIpc } from "./ownerSessionIpc.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { attachPostingIpc } from "./posting/ipc.js";
import { attachRateIpc } from "./rates/ipc.js";
import { openRateRuntime } from "./rates/runtime.js";
import { selectedRecoveryProfile } from "./recovery/activation.js";
import { attachRecoveryIpc } from "./recovery/ipc.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { windowsSaleProtection } from "./sales/protection.js";
import {
  fixtureKey,
  fixtureOwner,
  recoveryFixture,
} from "./testing/recovery-fixtures.js";

const index = process.argv.indexOf("--expenses-test-root");
const root = path.resolve(process.argv[index + 1] ?? "");
const phase = process.argv.at(-1)!;
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-expenses-smoke-") ||
  !["initial", "pending", "restore", "target", "reopened"].includes(phase)
) {
  throw Error("invalid_expenses_smoke_path");
}

const source = path.join(root, "source");
const controller = path.join(root, "controller");
const targets = path.join(root, "targets");
const captures = path.join(root, "captures");
const archive = path.join(root, "expenses-v9.posbackup");
for (const p of [source, controller, targets, captures]) {
  mkdirSync(p, { recursive: true });
}

const profile =
  phase === "target" || phase === "reopened"
    ? selectedRecoveryProfile(controller)
    : phase === "restore"
      ? controller
      : source;
if (!path.resolve(profile).startsWith(path.resolve(root) + path.sep)) {
  throw Error("invalid_selected_test_profile");
}
app.setPath("userData", profile);

let stage = "startup";
type State = {
  pendingId: string;
  sourceSummary: RecoverySummary;
  target?: string;
};
const stateFile = path.join(root, "state.json");
const readState = () => JSON.parse(readFileSync(stateFile, "utf8")) as State;

async function seed() {
  const f = await recoveryFixture(
    source,
    windowsSaleProtection,
    true,
    APP_MIGRATIONS,
  );
  try {
    const c = await f.command();
    await delay(1100);
    await f.sales.finalize(f.sales.protect(c), fixtureOwner);
  } finally {
    f.db.close();
  }
}

async function run() {
  let code = 1;
  const deadline = setTimeout(() => {
    console.error("Expenses smoke timeout:" + phase + ":" + stage);
    app.exit(1);
  }, 180000);
  let runtime: ReturnType<typeof openRateRuntime> | undefined;
  let detach: (() => void) | undefined;
  try {
    await app.whenReady();
    assert.equal(process.platform, "win32");
    session
      .fromPartition("persist:pos-preview")
      .enableNetworkEmulation({ offline: true });

    if (phase === "initial") {
      stage = "seed";
      await seed();
    }

    runtime = openRateRuntime(profile, true);
    const rt = runtime;
    const recovery = new ProtectedRecoveryService(
      rt.connection,
      rt.store,
      windowsSaleProtection,
      profile,
    );

    // Keep real print implementation referenced in the compiled graph
    assert.equal(typeof printExpense, "function");

    const window = await launchDesktop(false, true, {
      ownerSessions: true,
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      attach: (win) => {
        const detachAll = [
          attachOwnerSessionIpc(win, rt.store.owner, profile, false),
          attachRateIpc(win, rt.store, false),
          attachInventoryIpc(win, rt.inventory, false),
          attachSaleIpc(win, rt.sales, false),
          attachPawnIpc(win, rt.pawns, false),
          attachBookIpc(win, rt.books, false),
          attachCorrectionIpc(win, rt.corrections, false),
          attachOperationsIpc(win, rt.operations, false),
          attachPostingIpc(win, rt.posting, false),
          attachBuybackIpc(win, rt.buybacks, false),
          attachExpenseIpc(win, rt.expenses, false, async (printWindow) => {
            const pdfBytes = Buffer.from(
              await printWindow.webContents.printToPDF({
                pageSize: "A5",
                printBackground: true,
                preferCSSPageSize: true,
              }),
            );
            assert.ok(pdfBytes.length > 500);
            assert.equal(pdfBytes.subarray(0, 5).toString("ascii"), "%PDF-");
            const langTag = printWindow.webContents
              .getURL()
              .includes("lang%3D%22my")
              ? "my"
              : "en";
            writeFileSync(
              path.join(captures, `expense-${langTag}.pdf`),
              pdfBytes,
            );
            return true;
          }),
          attachRecoveryIpc(
            win,
            recovery,
            false,
            true,
            {
              backup: async () => archive,
              restore: async () => ({ archive, parent: targets }),
            },
            controller,
            (target) => {
              assert.equal(selectedRecoveryProfile(controller), target);
              const state = readState();
              state.target = target;
              writeFileSync(stateFile, JSON.stringify(state));
              console.log("Expenses smoke passed:restore");
              code = 0;
            },
            true,
          ),
        ];
        detach = () => detachAll.reverse().forEach((fn) => fn());
      },
    });

    const wc = window.webContents;
    const errors: string[] = [];
    wc.on("console-message", (details) => {
      if (details.level === "error") errors.push(details.message);
    });
    const evaluate = <T = unknown>(js: string) =>
      wc.executeJavaScript(js) as Promise<T>;
    async function wait(js: string) {
      for (let i = 0; i < 160; i++) {
        if (await evaluate(js)) return;
        await delay(50);
      }
      writeFileSync(
        path.join(root, "failed-" + phase + ".txt"),
        await evaluate<string>("document.body.innerText"),
      );
      throw Error("synthetic_wait_failed:" + stage);
    }
    const click = async (id: string) => {
      await evaluate(
        "document.getElementById(" + JSON.stringify(id) + ").click()",
      );
    };
    const input = async (id: string, value: string) => {
      await evaluate(
        "(()=>{const e=document.getElementById(" +
          JSON.stringify(id) +
          ");Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e," +
          JSON.stringify(value) +
          ");e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()",
      );
    };
    async function route(href: string) {
      await evaluate(
        "document.querySelector('a[href=\"" + href + "\"]').click()",
      );
      await delay(120);
    }
    async function language(value: "en" | "my") {
      await evaluate(
        "document.querySelector('.language-selector button[lang=\"" +
          value +
          "\"]').click()",
      );
      await wait("document.documentElement.lang===" + JSON.stringify(value));
    }
    async function capture(name: string) {
      for (const lang of ["en", "my"] as const) {
        await language(lang);
        for (const width of [375, 768, 1280]) {
          wc.enableDeviceEmulation({
            screenPosition: "mobile",
            screenSize: { width, height: 900 },
            viewPosition: { x: 0, y: 0 },
            deviceScaleFactor: 1,
            viewSize: { width, height: 900 },
            scale: 1,
          });
          await delay(80);
          assert.equal(
            await evaluate<boolean>(
              "document.documentElement.scrollWidth<=innerWidth+1",
            ),
            true,
          );
          writeFileSync(
            path.join(captures, `${name}-${lang}-${width}.png`),
            (await wc.capturePage()).toPNG(),
          );
        }
      }
      wc.disableDeviceEmulation();
    }

    await wait("!!document.getElementById('owner-session-passphrase')");

    if (phase === "restore") {
      stage = "worker-restore";
      const state = readState();
      const restored = await evaluate<{ ok: boolean; value: RecoverySummary }>(
        `window.protectedRecovery.restore(${JSON.stringify(fixtureOwner)},${JSON.stringify(fixtureKey)},${JSON.stringify(state.sourceSummary.ownerFingerprint)})`,
      );
      assert.equal(restored.ok, true);
      assert.equal(restored.value.expenses?.count, 2);
      assert.equal(restored.value.expenses?.pendingCount, 1);
      stage = "saved-selection-handover";
      await evaluate("window.protectedRecovery.openRestored()");
      return;
    }

    // Verify reads fail closed while OwnerSession is locked
    stage = "locked-read";
    const lockedRead = await evaluate<ExpenseResult<unknown>>(
      "window.shopExpenses.read({search:'',category:'',pendingId:null},'')",
    );
    assert.equal(lockedRead.ok, false);
    if (!lockedRead.ok) assert.equal(lockedRead.error, "authorization_denied");

    await delay(1100);
    await input("owner-session-passphrase", fixtureOwner);
    await click("owner-session-sign-in");
    await wait("!!document.getElementById('owner-session-lock')");

    if (phase === "initial") {
      stage = "open-daily-books";
      await route("/daily-books");
      await wait("!!document.getElementById('book-load')");
      await click("book-load");
      await wait("!!document.getElementById('book-amount')");
      await input("book-amount", "500000");
      await input("book-reason", "TEST opening cash float");
      await click("book-prepare");
      await wait("!!document.getElementById('book-reviewed')");
      await click("book-reviewed");
      await click("book-commit");
      await wait("!!document.querySelector('[data-book-outcome]')");

      stage = "expenses-intake";
      await route("/expenses");
      await wait("!!document.getElementById('expense-load')");
      await click("expense-load");
      await wait("!!document.getElementById('expense-payee')");
      // Routine reads/writes show zero password inputs under active OwnerSession
      assert.equal(
        await evaluate<number>(
          "document.querySelectorAll('input[type=\"password\"]').length",
        ),
        0,
      );

      await input("expense-category", "utilities");
      await input("expense-payee", "TEST YESC ရန်ကုန်လျှပ်စစ်");
      await input("expense-description", "TEST December shop electricity bill");
      await input("expense-total", "၁၂၅၀၀၀");
      await capture("intake");

      stage = "prepare-first";
      await click("expense-prepare");
      await wait("!!document.querySelector('[data-expense-prepared]')");
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM expense_records")!.n,
        0n,
      );
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM expense_pending")!.n,
        1n,
      );
    } else if (phase === "pending") {
      stage = "recover-and-commit-first";
      await route("/expenses");
      await wait("!!document.getElementById('expense-load')");
      await click("expense-load");
      await wait("!!document.querySelector('[data-expense-prepared]')");
      await capture("recovered-prepared");
      await click("expense-reviewed");
      await click("expense-commit");
      await wait(
        "document.querySelector('[data-expense-saved]')?.textContent.includes('EXP-000001')",
      );
      assert.equal(rt.expenses.verifyRecovery().count, 1);

      stage = "print-a5-bilingual";
      for (const lang of ["en", "my"] as const) {
        await language(lang);
        await click("expense-print-saved");
        await wait("!document.getElementById('expense-print-saved').disabled");
      }
      assert.ok(
        readFileSync(path.join(captures, "expense-en.pdf")).length > 500,
      );
      assert.ok(
        readFileSync(path.join(captures, "expense-my.pdf")).length > 500,
      );

      stage = "commit-mixed-second";
      await language("en");
      await wait("!!document.getElementById('expense-payee')");
      await input("expense-category", "packaging_supplies");
      await input("expense-payee", "TEST Velvet Box Co");
      await input("expense-description", "TEST Ring boxes & velvet pouches");
      await input("expense-total", "200000");
      await input("expense-cash", "80000");
      await input("expense-mmqr", "120000");
      await wait("!!document.getElementById('expense-electronic-verified')");
      await input("expense-provider", "TEST KBZPay Merchant");
      await click("expense-electronic-verified");
      await click("expense-prepare");
      await wait("!!document.querySelector('[data-expense-prepared]')");
      await click("expense-reviewed");
      await click("expense-commit");
      await wait(
        "document.querySelector('[data-expense-saved]')?.textContent.includes('EXP-000002')",
      );
      await capture("saved-voucher");

      stage = "verify-daily-books-deduction";
      await route("/daily-books");
      await wait("!!document.getElementById('book-load')");
      await click("book-load");
      await wait("!!document.querySelector('[data-book-totals]')");
      // Opening 500,000 + seeded cash sale 937,500 - cash expenses (125,000 + 80,000 = 205,000) = 1,232,500
      await wait(
        "document.querySelector('[data-book-totals]')?.textContent.includes('1,232,500')",
      );

      stage = "reverse-cash-expense";
      await route("/corrections");
      await wait("!!document.getElementById('correction-load')");
      await input("correction-kind", "expense");
      await input("correction-reference", "EXP-000001");
      await click("correction-load");
      await wait("!!document.getElementById('correction-operation')");
      await input("correction-operation", "reverse");
      await wait("!!document.getElementById('correction-cash')");
      await click("correction-cash");
      await input(
        "correction-reason",
        "TEST vendor refunded duplicate cash bill",
      );
      await click("correction-prepare");
      await wait("!!document.getElementById('correction-reviewed')");
      await delay(1100);
      await input("correction-passphrase", fixtureOwner);
      await click("correction-reviewed");
      await wait("!document.getElementById('correction-commit').disabled");
      await click("correction-commit");
      await wait("!!document.querySelector('[data-correction-outcome]')");

      stage = "verify-books-after-reversal";
      await route("/daily-books");
      await wait("!!document.getElementById('book-load')");
      await click("book-load");
      // 1,232,500 + 125,000 = 1,357,500
      await wait(
        "document.querySelector('[data-book-totals]')?.textContent.includes('1,357,500')",
      );

      stage = "prepare-third-pending-and-backup-v9";
      const today = rt.store.read().rateDate;
      const prepared3 = await evaluate<ExpenseResult<{ id: string }>>(
        `window.shopExpenses.prepare({policyVersion:${JSON.stringify(EXPENSE_POLICY_VERSION)},categoryPolicyVersion:${JSON.stringify(expensePolicy.version)},retryId:crypto.randomUUID(),date:${JSON.stringify(today)},category:'staff_refreshments',payee:'TEST Tea Shop',description:'TEST Afternoon refreshments',totalMmk:'18000',payment:{cash:'18000',mmqr:'0',bank:'0',provider:null,electronicVerified:false}},'')`,
      );
      assert.equal(prepared3.ok, true);
      if (!prepared3.ok) throw Error("prepare_third_failed");

      const state: State = {
        pendingId: prepared3.value.id,
        sourceSummary: recovery.status(),
      };
      writeFileSync(stateFile, JSON.stringify(state));

      await route("/settings");
      await wait("!!document.getElementById('recovery-mode')");
      await input("recovery-mode", "backup");
      await input("recovery-key", fixtureKey);
      await input("recovery-repeat", fixtureKey);
      await delay(1100);
      await input("recovery-owner", fixtureOwner);
      await wait("!document.getElementById('recovery-submit').disabled");
      await click("recovery-submit");
      for (let i = 0; i < 160; i++) {
        try {
          if (readFileSync(archive).length > 100) break;
        } catch {
          /* wait for archive publication */
        }
        await delay(50);
      }
      assert.ok(readFileSync(archive).length > 100);
    } else if (phase === "target") {
      stage = "restored-locked";
      const state = readState();
      assert.equal(profile, state.target);
      assert.equal(recovery.status().locked, true);

      await route("/expenses");
      await wait("!!document.getElementById('expense-load')");
      await click("expense-load");
      await wait("!!document.querySelector('[data-expense-prepared]')");
      assert.equal(
        await evaluate("document.getElementById('expense-commit').disabled"),
        true,
      );
      await capture("restored-locked");

      stage = "settings-continuity";
      await route("/settings");
      await wait("!!document.getElementById('recovery-mode')");
      await wait("!document.getElementById('recovery-submit').disabled");
      await click("recovery-submit");
      await wait("!!document.querySelector('[data-recovery-summary]')");

      await input("recovery-mode", "confirm");
      await wait("!!document.getElementById('recovery-expense-count')");
      const summary = state.sourceSummary;
      await input("recovery-reference", summary.lastReference ?? "");
      await input("recovery-time", summary.lastAtUtc ?? "");
      await input("recovery-counter", summary.nextCounter);
      await input("recovery-expense-count", String(summary.expenses!.count));
      await input(
        "recovery-expense-reference",
        summary.expenses!.lastReference ?? "",
      );
      await input("recovery-expense-atUtc", summary.expenses!.lastAtUtc ?? "");
      await input("recovery-expense-counter", summary.expenses!.nextCounter);
      await input(
        "recovery-correction-events",
        String(summary.corrections!.events),
      );
      await input(
        "recovery-correction-time",
        summary.corrections!.lastAtUtc ?? "",
      );
      await input("recovery-book-events", String(summary.books!.events));
      await input("recovery-book-time", summary.books!.lastAtUtc ?? "");
      await click("recovery-complete");
      await click("recovery-pending-reviewed");
      await delay(1100);
      await input("recovery-owner", fixtureOwner);
      await wait("!document.getElementById('recovery-submit').disabled");
      await click("recovery-submit");
      await wait("!document.getElementById('recovery-complete').checked");
      assert.equal(recovery.status().locked, false);

      stage = "resume-pending-once";
      await route("/expenses");
      await wait("!!document.getElementById('expense-load')");
      await click("expense-load");
      await wait("!!document.querySelector('[data-expense-prepared]')");
      await click("expense-reviewed");
      await click("expense-commit");
      await wait(
        "document.querySelector('[data-expense-saved]')?.textContent.includes('EXP-000003')",
      );

      const replay = await evaluate<ExpenseResult<{ reference: string }>>(
        `window.shopExpenses.commit(${JSON.stringify(state.pendingId)},true,'')`,
      );
      assert.equal(replay.ok, true);
      if (!replay.ok) throw Error("replay_failed");
      assert.equal(replay.value.reference, "EXP-000003");
      assert.equal(rt.expenses.verifyRecovery().nextCounter, "4");
    } else {
      stage = "selected-profile-restart";
      assert.equal(profile, readState().target);
      await route("/expenses");
      await wait("!!document.getElementById('expense-load')");
      await click("expense-load");
      await wait("!!document.querySelector('[data-expense-metrics]')");

      const result = await evaluate<ExpenseResult<ExpenseWorkspace>>(
        "window.shopExpenses.read({search:'',category:'',pendingId:null},'')",
      );
      assert.equal(result.ok, true);
      if (!result.ok) throw Error("read_failed");
      assert.equal(result.value.totalCount, 3);
      // EXP-000001 (125k) reversed; EXP-000002 (200k) + EXP-000003 (18k) = 218,000 active
      assert.equal(result.value.activeTotalMmk, "218000");
      assert.equal(rt.expenses.verifyRecovery().nextCounter, "4");
      await capture("restarted-history");
    }

    assert.deepEqual(errors, []);
    code = 0;
    console.log("Expenses smoke passed:" + phase);
    window.close();
  } catch (error) {
    if (code !== 0) {
      console.error(
        "Expenses smoke failed:" +
          phase +
          ":" +
          stage +
          ":" +
          (error instanceof Error ? error.message : "unknown"),
      );
    }
  } finally {
    clearTimeout(deadline);
    detach?.();
    runtime?.connection.close();
    if (phase !== "restore" || code !== 0) app.exit(code);
  }
}

void run();
