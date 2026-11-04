// Test-only production UI/IPC/SQLite/DPAPI/worker path. Fresh synthetic profiles only.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { app, session } from "electron";
import { launchDesktop } from "./host.js";
import { openRateRuntime } from "./rates/runtime.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { fixtureOwner, fixtureKey } from "./testing/recovery-fixtures.js";
import { attachBuybackIpc } from "./buyback/ipc.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { attachBookIpc } from "./books/ipc.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { attachOperationsIpc } from "./operations/ipc.js";
import { attachPostingIpc } from "./posting/ipc.js";
import { attachRecoveryIpc } from "./recovery/ipc.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { selectedRecoveryProfile } from "./recovery/activation.js";
import type { RecoverySummary } from "../src/services/protectedRecovery.js";
import type {
  ExchangeResult,
  ExchangeWorkspace,
  PreparedExchange,
  SavedExchange,
} from "../src/services/goldExchange.js";
import type { ExchangeCommand } from "../src/core/gold/goldExchange.js";
import { exchangeFixture } from "./testing/exchange-fixtures.js";
import { attachExchangeIpc } from "./exchange/ipc.js";
import {
  totalBookTransactions,
  expectedBookCash,
} from "../src/core/operations/dailyBooks.js";
const index = process.argv.indexOf("--exchange-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1)!;
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-exchange-smoke-") ||
  !["initial", "pending", "restore", "target", "reopened"].includes(phase)
)
  throw Error("invalid_exchange_smoke_path");
const source = path.join(root, "source"),
  controller = path.join(root, "controller"),
  targets = path.join(root, "targets"),
  captures = path.join(root, "captures"),
  archive = path.join(root, "test.posbackup");
for (const p of [source, controller, targets, captures])
  mkdirSync(p, { recursive: true });
const profile =
  phase === "target" || phase === "reopened"
    ? selectedRecoveryProfile(controller)
    : phase === "restore"
      ? controller
      : source;
if (!path.resolve(profile).startsWith(path.resolve(root) + path.sep))
  throw Error("invalid_selected_test_profile");
app.setPath("userData", profile);
let stage = "startup";
type State = {
  pendingId: string;
  sourceSummary: RecoverySummary;
  target?: string;
};
const stateFile = path.join(root, "state.json"),
  readState = () => JSON.parse(readFileSync(stateFile, "utf8")) as State;
const commandFile = path.join(root, "commands.json");
const fixtureCommands = () =>
  JSON.parse(readFileSync(commandFile, "utf8")) as ExchangeCommand[];
async function seed() {
  const f = await exchangeFixture(source, windowsSaleProtection, true);
  try {
    const commands: ExchangeCommand[] = [];
    for (const final of [null, "640000", "600000", null])
      commands.push(await f.exchangeCommand(final));
    writeFileSync(commandFile, JSON.stringify(commands));
  } finally {
    f.db.close();
  }
}
async function run() {
  let code = 1;
  const deadline = setTimeout(() => {
    console.error("Exchange smoke timeout:" + phase + ":" + stage);
    app.exit(1);
  }, 180000);
  let runtime: ReturnType<typeof openRateRuntime> | undefined,
    detach: (() => void) | undefined;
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
    const window = await launchDesktop(false, true, {
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      attach: (win) => {
        const detachAll = [
          attachRateIpc(win, rt.store, false),
          attachInventoryIpc(win, rt.inventory, false),
          attachSaleIpc(win, rt.sales, false),
          attachPawnIpc(win, rt.pawns, false),
          attachBookIpc(win, rt.books, false),
          attachCorrectionIpc(win, rt.corrections, false),
          attachOperationsIpc(win, rt.operations, false),
          attachPostingIpc(win, rt.posting, false),
          attachBuybackIpc(win, rt.buybacks, false),
          attachExchangeIpc(win, rt.exchanges, false, async (printWindow) => {
            writeFileSync(
              path.join(
                captures,
                "exchange-" +
                  (printWindow.webContents.getURL().includes("lang%3D%22my")
                    ? "my"
                    : "en") +
                  ".pdf",
              ),
              Buffer.from(
                await printWindow.webContents.printToPDF({
                  pageSize: "A5",
                  printBackground: true,
                  preferCSSPageSize: true,
                }),
              ),
            );
            // Projection stress only: synthetic long customer text, never a stored-record edit.
            await printWindow.webContents.executeJavaScript(
              "(()=>{for(const e of document.querySelectorAll('td')){if(e.textContent==='TEST exchange customer')e.textContent='TEST customer '.repeat(10).trim();if(e.textContent==='TEST village')e.textContent='TEST village '.repeat(20).trim();}})()",
            );
            writeFileSync(
              path.join(
                captures,
                "exchange-long-" +
                  (printWindow.webContents.getURL().includes("lang%3D%22my")
                    ? "my"
                    : "en") +
                  ".pdf",
              ),
              Buffer.from(
                await printWindow.webContents.printToPDF({
                  pageSize: "A5",
                  printBackground: true,
                  preferCSSPageSize: true,
                }),
              ),
            );
            return false;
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
              console.log("Exchange smoke passed:restore");
              code = 0;
            },
            true,
          ),
        ];
        detach = () => detachAll.reverse().forEach((fn) => fn());
      },
    });
    const wc = window.webContents,
      errors: string[] = [];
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
      throw Error("synthetic_wait_failed");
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
    async function auth(button: string, id = "exchange-owner") {
      await delay(1100);
      await input(id, fixtureOwner);
      await wait(
        "!document.getElementById(" + JSON.stringify(button) + ").disabled",
      );
      await click(button);
    }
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
          assert.equal(
            await evaluate<boolean>(
              "(()=>{const s=document.querySelector('ion-content')?.shadowRoot?.querySelector('[part=scroll]');return !s || s.scrollWidth<=s.clientWidth+1;})()",
            ),
            true,
          );
          await evaluate(
            "(()=>{const e=document.querySelector(" +
              JSON.stringify(
                name === "intake"
                  ? "#exchange-netGold-yway"
                  : name.includes("history")
                    ? "[data-exchange-history]"
                    : "[data-exchange-prepared] .payments, [data-exchange-saved] .payments",
              ) +
              ");e?.scrollIntoView({block:'center'});if(e?.tagName==='INPUT')e.focus();})()",
          );
          await delay(60);

          writeFileSync(
            path.join(captures, name + "-" + lang + "-" + width + ".png"),
            (await wc.capturePage()).toPNG(),
          );
        }
      }
      wc.disableDeviceEmulation();
    }
    async function readWorkspace() {
      await auth("exchange-load");
      await wait("!!document.querySelector('[data-exchange-history]')");
    }
    async function settings() {
      await route("/settings");
      await wait("!!document.getElementById('recovery-mode')");
    }
    if (phase === "restore") {
      stage = "settings-restore";
      await settings();
      await input("recovery-mode", "restore");
      await input(
        "recovery-fingerprint",
        readFileSync(path.join(root, "independent-fingerprint.txt"), "utf8"),
      );
      await input("recovery-key", fixtureKey);
      await auth("recovery-submit", "recovery-owner");
      await wait("!!document.getElementById('recovery-open')");
      assert.equal(readState().sourceSummary.exchanges?.count, 3);
      await click("recovery-open");
      return;
    }
    await route("/exchange");
    await wait("!!document.getElementById('exchange-owner')");
    assert.equal(
      await evaluate("!!document.querySelector('[data-exchange-history]')"),
      false,
    );
    if (phase === "initial") {
      stage = "ui-intake";
      await readWorkspace();
      const first = fixtureCommands()[0]!;
      await input("sale-item-search", first.review.sale.item.lookupCode);
      await click("sale-item-search-submit");
      await wait(
        "document.querySelector('[data-checkout-selected]')?.textContent.includes(" +
          JSON.stringify(first.review.sale.item.lookupCode) +
          ")",
      );
      await input("exchange-allowance", "4");
      await click("exchange-new-verified");
      await input("exchange-description", "TEST used ring");
      await click("exchange-netGold-known");
      await input("exchange-netGold-unit", "traditional");
      await input("exchange-netGold-kyattha", "0");
      await input("exchange-netGold-pae", "1");
      await input("exchange-netGold-yway", "3");
      await click("exchange-old-verified");
      await input("exchange-deduction", "4500");
      await input("exchange-reason", "TEST explicitly agreed deduction");
      await click("exchange-calculate");
      await wait("!!document.querySelector('[data-exchange-review]')");
      assert.ok(
        await evaluate(
          "document.querySelector('[data-exchange-review]').textContent.includes('297,500')",
        ),
      );
      await input("exchange-customer", "TEST exchange customer");
      await input("exchange-address", "TEST village");
      await click("exchange-entitled");
      await input("exchange-cash", "97500");
      await input("exchange-tender", "100000");
      await input("exchange-mmqr", "100000");
      await input("exchange-bank", "100000");
      await click("exchange-electronic");
      await click("exchange-completed");
      await click("exchange-draft-review");
      await capture("intake");
      stage = "prepare-only";
      await auth("exchange-prepare");
      await wait("!!document.querySelector('[data-exchange-prepared]')");
      const id = rt.connection.get("SELECT id FROM exchange_pending")!
        .id as string;
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM exchange_records")!.n,
        0n,
      );
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM jewelry_sales")!.n,
        0n,
      );
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_records")!.n,
        0n,
      );
      writeFileSync(
        stateFile,
        JSON.stringify({ pendingId: id, sourceSummary: recovery.status() }),
      );
      await capture("prepared-original");
    } else if (phase === "pending") {
      stage = "restart-pending";
      await readWorkspace();
      await wait("!!document.querySelector('[data-exchange-prepared]')");
      await click("exchange-review");
      await auth("exchange-commit");
      await wait(
        "document.querySelector('[data-exchange-saved]')?.textContent.includes('SALE-000001')",
      );
      await capture("saved-statement");
      for (const lang of ["en", "my"] as const) {
        await language(lang);
        await auth("exchange-print", "exchange-print-owner");
        await wait(
          "!document.getElementById('exchange-print').disabled || !document.getElementById('exchange-print-owner').value",
        );
        await delay(300);
      }
      stage = "other-directions";
      const commands = fixtureCommands();
      for (const c of commands.slice(1, 3)) {
        await delay(1100);
        const p = await evaluate<ExchangeResult<PreparedExchange>>(
          "window.goldExchange.prepare(" +
            JSON.stringify(c) +
            "," +
            JSON.stringify(fixtureOwner) +
            ")",
        );
        assert.equal(p.ok, true);
        await delay(1100);
        const r = await evaluate<ExchangeResult<SavedExchange>>(
          "window.goldExchange.commit(" +
            JSON.stringify(c.retryId) +
            ",true," +
            JSON.stringify(fixtureOwner) +
            ")",
        );
        assert.equal(r.ok, true);
      }
      const totals = rt.connection.transaction((tx) =>
        totalBookTransactions([
          ...rt.sales.bookTransactions(tx),
          ...rt.buybacks.bookTransactions(tx),
        ]),
      );
      assert.equal(totals.sales, "2177500");
      assert.equal(totals.buybackPurchases, "1920000");
      assert.equal(totals.exchangeOffset, "1880000");
      assert.equal(totals.cashSales, "97500");
      assert.equal(totals.cashBuybackPayouts, "40000");
      assert.equal(totals.mmqrIn, "100000");
      assert.equal(totals.bankIn, "100000");
      assert.equal(expectedBookCash("2000000", totals, "0", "0"), "2057500");
      stage = "pending-and-backup";
      const pending = commands[3]!;
      await delay(1100);
      const prepared = await evaluate<ExchangeResult<PreparedExchange>>(
        "window.goldExchange.prepare(" +
          JSON.stringify(pending) +
          "," +
          JSON.stringify(fixtureOwner) +
          ")",
      );
      assert.equal(prepared.ok, true);
      const state: State = {
        pendingId: pending.retryId,
        sourceSummary: recovery.status(),
      };
      writeFileSync(stateFile, JSON.stringify(state));
      writeFileSync(
        path.join(root, "independent-fingerprint.txt"),
        state.sourceSummary.ownerFingerprint,
      );
      await settings();
      await input("recovery-mode", "backup");
      await input("recovery-key", fixtureKey);
      await input("recovery-repeat", fixtureKey);
      await auth("recovery-submit", "recovery-owner");
      await wait("!!document.querySelector('[data-recovery-summary]')");
      for (let i = 0; i < 160; i++) {
        try {
          if (readFileSync(archive).length > 100) break;
        } catch {
          /* Wait only for this invocation-owned archive to publish. */
        }
        await delay(50);
      }
      assert.ok(readFileSync(archive).length > 100);
    } else if (phase === "target") {
      stage = "restored-locked";
      const state = readState();
      assert.equal(profile, state.target);
      assert.equal(recovery.status().locked, true);
      await readWorkspace();
      await wait("!!document.querySelector('[data-exchange-prepared]')");
      assert.equal(
        await evaluate("document.getElementById('exchange-commit').disabled"),
        true,
      );
      await capture("restored-locked");
      stage = "continuity";
      await settings();
      await auth("recovery-submit", "recovery-owner");
      await wait("!!document.querySelector('[data-recovery-summary]')");
      await input("recovery-mode", "confirm");
      const s = state.sourceSummary;
      await input("recovery-reference", s.lastReference ?? "");
      await input("recovery-time", s.lastAtUtc ?? "");
      await input("recovery-counter", s.nextCounter);
      await input("recovery-buyback-count", String(s.buybacks!.count));
      await input(
        "recovery-buyback-reference",
        s.buybacks!.lastReference ?? "",
      );
      await input("recovery-buyback-atUtc", s.buybacks!.lastAtUtc ?? "");
      await input("recovery-buyback-counter", s.buybacks!.nextCounter);
      await input("recovery-exchange-count", String(s.exchanges!.count));
      await input("recovery-exchange-id", s.exchanges!.lastId ?? "");
      await click("recovery-complete");
      await click("recovery-pending-reviewed");
      await auth("recovery-submit", "recovery-owner");
      await wait(
        "!document.getElementById('recovery-complete').checked && !document.getElementById('recovery-owner').disabled",
      );
      assert.equal(recovery.status().locked, false);
      stage = "resume-once";
      await route("/exchange");
      await wait("!!document.getElementById('exchange-owner')");
      await readWorkspace();
      await wait("!!document.querySelector('[data-exchange-prepared]')");
      await click("exchange-review");
      await auth("exchange-commit");
      await wait(
        "document.querySelector('[data-exchange-saved]')?.textContent.includes('SALE-000004')",
      );
      await delay(1100);
      const replay = await evaluate<ExchangeResult<SavedExchange>>(
        "window.goldExchange.commit(" +
          JSON.stringify(state.pendingId) +
          ",true," +
          JSON.stringify(fixtureOwner) +
          ")",
      );
      assert.equal(replay.ok, true);
      if (!replay.ok) throw Error("replay_denied");
      assert.equal(replay.value.buybackReference, "BUY-000004");
      assert.equal(rt.exchanges.verifyRecovery().count, 4);
      await capture("restored-completed");
    } else {
      stage = "selected-profile-restart";
      assert.equal(profile, readState().target);
      await readWorkspace();
      await delay(1100);
      const result = await evaluate<ExchangeResult<ExchangeWorkspace>>(
        "window.goldExchange.read({search:'',after:null}," +
          JSON.stringify(fixtureOwner) +
          ")",
      );
      assert.equal(result.ok, true);
      if (!result.ok) throw Error("read_denied");
      assert.equal(result.value.records.length, 4);
      assert.equal(
        rt.connection.get("SELECT next_counter FROM jewelry_sale_sequence")!
          .next_counter,
        "5",
      );
      assert.equal(
        rt.connection.get("SELECT next_counter FROM buyback_sequence")!
          .next_counter,
        "5",
      );
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_holding")!.n,
        4n,
      );
      assert.equal(
        rt.inventory.list({ search: "", after: null }).items.length,
        0,
      );
      await capture("restarted-history");
    }
    assert.deepEqual(errors, []);
    code = 0;
    console.log("Exchange smoke passed:" + phase);
    window.close();
  } catch (error) {
    if (code !== 0)
      console.error(
        "Exchange smoke failed:" +
          phase +
          ":" +
          stage +
          ":" +
          (error instanceof Error ? error.name : "unknown"),
      );
  } finally {
    clearTimeout(deadline);
    detach?.();
    runtime?.connection.close();
    if (phase !== "restore" || code !== 0) app.exit(code);
  }
}
void run();
