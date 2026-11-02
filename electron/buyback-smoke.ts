// Test-only production UI/IPC/SQLite/DPAPI/worker path. Fresh synthetic profiles only.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { app, session } from "electron";
import { launchDesktop } from "./host.js";
import { openRateRuntime } from "./rates/runtime.js";
import { windowsSaleProtection } from "./sales/protection.js";
import {
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "./testing/recovery-fixtures.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { fixtureBuybackEntry } from "../src/core/gold/customerBuyback.test-support.js";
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
  BuybackResult,
  BuybackWorkspace,
} from "../src/services/customerBuyback.js";
const index = process.argv.indexOf("--buyback-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1)!;
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-buyback-smoke-") ||
  !["initial", "pending", "restore", "target", "reopened"].includes(phase)
)
  throw Error("invalid_buyback_smoke_path");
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
async function seed() {
  const f = await recoveryFixture(
    source,
    windowsSaleProtection,
    true,
    APP_MIGRATIONS,
  );
  try {
    for (const [purity, amount] of [
      ["15-pae", "7500000"],
      ["16-pae", "8000000"],
    ] as const) {
      await delay(1100);
      await f.rates.write(
        {
          operation: "publish_shop_rate",
          retryId: randomUUID(),
          purityGradeId: purity,
          purpose: "SHOP_BUY",
          amountText: amount,
          confirm: true,
          confirmDate: f.rates.read().rateDate,
          expectedCurrent: null,
        },
        fixtureOwner,
      );
    }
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
    console.error("Buyback smoke timeout:" + phase + ":" + stage);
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
          attachBuybackIpc(win, rt.buybacks, false, async (printWindow) => {
            writeFileSync(
              path.join(
                captures,
                "buyback-" +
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
              console.log("Buyback smoke passed:restore");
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
    async function auth(button: string, id = "buyback-passphrase") {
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
          writeFileSync(
            path.join(captures, name + "-" + lang + "-" + width + ".png"),
            (await wc.capturePage()).toPNG(),
          );
        }
      }
      wc.disableDeviceEmulation();
    }
    async function readWorkspace() {
      await auth("buyback-load");
      await wait("!!document.querySelector('[data-buyback-history]')");
    }
    async function settings() {
      await route("/settings");
      await wait("!!document.getElementById('recovery-mode')");
    }
    if (phase === "restore") {
      stage = "settings-restore";
      const state = readState();
      await settings();
      await input("recovery-mode", "restore");
      await input(
        "recovery-fingerprint",
        readFileSync(path.join(root, "independent-fingerprint.txt"), "utf8"),
      );
      await input("recovery-key", fixtureKey);
      await auth("recovery-submit", "recovery-owner");
      await wait("!!document.getElementById('recovery-open')");
      assert.equal(state.sourceSummary.buybacks?.count, 1);
      await click("recovery-open");
      return;
    }
    await route("/buy-gold");
    await wait("!!document.getElementById('buyback-passphrase')");
    assert.equal(
      await evaluate("!!document.querySelector('[data-buyback-history]')"),
      false,
    );
    if (phase === "initial") {
      stage = "initial-ui";
      await readWorkspace();
      await input("buyback-description", "TEST used ring");
      await input("buyback-source", "own_voucher");
      await input("buyback-original-reference", "SALE-000001");
      await click("buyback-voucher-verified");
      await click("buyback-netGold-known");
      await input("buyback-netGold-grams", "1.4031");
      await click("buyback-grade-verified");
      await input("buyback-deduction", "4500");
      await input("buyback-deduction-reason", "TEST agreed deduction");
      await click("buyback-calculate");
      await wait("!!document.getElementById('buyback-error')");
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_pending")!.n,
        0n,
      );
      await input("buyback-netGold-unit", "traditional");
      await input("buyback-netGold-pae", "1");
      await input("buyback-netGold-yway", "3");
      await click("buyback-calculate");
      await wait(
        "document.querySelector('[data-buyback-price]')?.textContent.includes('640,000')",
      );
      await input("buyback-seller", "TEST မြန်မာ seller");
      await input("buyback-address", "TEST village");
      await input("buyback-cash", "၆40000");
      await click("buyback-entitled");
      await click("buyback-paid");
      await capture("intake");
      stage = "prepare-original";
      await auth("buyback-prepare");
      await wait("!!document.querySelector('[data-buyback-prepared]')");
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_records")!.n,
        0n,
      );
      writeFileSync(
        path.join(root, "initial-request.json"),
        JSON.stringify({
          id: rt.connection.get("SELECT id FROM buyback_pending")!.id,
        }),
      );
    } else if (phase === "pending") {
      stage = "restart-prepared";
      await readWorkspace();
      await wait("!!document.querySelector('[data-buyback-prepared]')");
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_records")!.n,
        0n,
      );
      await capture("recovered-original");
      await click("buyback-reviewed");
      await auth("buyback-commit");
      await wait(
        "document.querySelector('[data-buyback-voucher]')?.textContent.includes('BUY-000001')",
      );
      assert.equal(rt.buybacks.verifyRecovery().count, 1);
      assert.equal(
        rt.connection.get("SELECT next_counter FROM jewelry_sale_sequence")!
          .next_counter,
        "2",
      );
      await capture("saved-voucher");
      for (const lang of ["en", "my"] as const) {
        await language(lang);
        await auth("buyback-print", "buyback-print-passphrase");
        await wait(
          "!document.getElementById('buyback-print-passphrase').disabled",
        );
      }
      stage = "daily-books";
      await route("/daily-books");
      await wait("!!document.getElementById('book-passphrase')");
      await auth("book-load", "book-passphrase");
      await wait(
        "document.querySelector('[data-book-totals]')?.textContent.includes('640,000')",
      );
      stage = "second-pending";
      await delay(1100);
      const entry = fixtureBuybackEntry({
        purityId: "16-pae",
        description: "TEST pending second piece",
      });
      const prepared = await evaluate<{ ok: boolean; value: { id: string } }>(
        "(async()=>{const r=await window.customerBuyback.review(" +
          JSON.stringify(entry) +
          ");if(!r.ok)throw Error('review');return window.customerBuyback.prepare({retryId:crypto.randomUUID(),review:r.value,customer:{name:'TEST second seller',address:'TEST second village',phone:null},sellerEntitled:true,payment:{cash:'0',mmqr:r.value.calculation.payableMmk.numerator,bank:'0',provider:'TEST MMQR transfer',electronicVerified:true,payoutCompleted:true}}," +
          JSON.stringify(fixtureOwner) +
          ");})()",
      );
      assert.equal(prepared.ok, true);
      const state: State = {
        pendingId: prepared.value.id,
        sourceSummary: recovery.status(),
      };
      writeFileSync(stateFile, JSON.stringify(state));
      writeFileSync(
        path.join(root, "independent-fingerprint.txt"),
        state.sourceSummary.ownerFingerprint,
      );
      stage = "settings-backup";
      await settings();
      await input("recovery-mode", "backup");
      await input("recovery-key", fixtureKey);
      await input("recovery-repeat", fixtureKey);
      await auth("recovery-submit", "recovery-owner");
      await wait("!!document.querySelector('[data-recovery-summary]')");
      await wait(
        "!document.getElementById('recovery-submit').disabled || !document.getElementById('recovery-owner').value",
      );
      for (let i = 0; i < 160; i++) {
        try {
          if (readFileSync(archive).length > 100) break;
        } catch {
          /* wait for protected publication */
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
      await wait("!!document.querySelector('[data-buyback-prepared]')");
      assert.equal(
        await evaluate("document.getElementById('buyback-commit').disabled"),
        true,
      );
      await capture("restored-locked");
      stage = "settings-continuity";
      await settings();
      await auth("recovery-submit", "recovery-owner");
      await wait("!!document.querySelector('[data-recovery-summary]')");
      await input("recovery-mode", "confirm");
      const summary = state.sourceSummary;
      await input("recovery-reference", summary.lastReference ?? "");
      await input("recovery-time", summary.lastAtUtc ?? "");
      await input("recovery-counter", summary.nextCounter);
      await input("recovery-buyback-count", String(summary.buybacks!.count));
      await input(
        "recovery-buyback-reference",
        summary.buybacks!.lastReference ?? "",
      );
      await input("recovery-buyback-atUtc", summary.buybacks!.lastAtUtc ?? "");
      await input("recovery-buyback-counter", summary.buybacks!.nextCounter);
      await click("recovery-complete");
      await click("recovery-pending-reviewed");
      await auth("recovery-submit", "recovery-owner");
      await wait(
        "!document.getElementById('recovery-complete').checked && !document.getElementById('recovery-owner').disabled",
      );
      assert.equal(recovery.status().locked, false);
      stage = "resume-once";
      await route("/buy-gold");
      await wait("!!document.getElementById('buyback-passphrase')");
      await readWorkspace();
      await wait("!!document.querySelector('[data-buyback-prepared]')");
      await click("buyback-reviewed");
      await auth("buyback-commit");
      await wait(
        "document.querySelector('[data-buyback-voucher]')?.textContent.includes('BUY-000002')",
      );
      await delay(1100);
      const replay = await evaluate<{
        ok: boolean;
        value: { reference: string };
      }>(
        "window.customerBuyback.commit(" +
          JSON.stringify(state.pendingId) +
          ",true," +
          JSON.stringify(fixtureOwner) +
          ")",
      );
      assert.equal(replay.ok, true);
      assert.equal(replay.value.reference, "BUY-000002");
      assert.equal(rt.buybacks.verifyRecovery().nextCounter, "3");
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_holding")!.n,
        2n,
      );
    } else {
      stage = "selected-profile-restart";
      assert.equal(profile, readState().target);
      await readWorkspace();
      await delay(1100);
      const result = await evaluate<BuybackResult<BuybackWorkspace>>(
        "window.customerBuyback.read({search:'',after:null,pendingId:null}," +
          JSON.stringify(fixtureOwner) +
          ")",
      );
      assert.equal(result.ok, true);
      if (!result.ok) throw Error("read");
      assert.equal(result.value.count, 2);
      assert.equal(rt.buybacks.verifyRecovery().nextCounter, "3");
      assert.equal(
        rt.connection.get("SELECT next_counter FROM jewelry_sale_sequence")!
          .next_counter,
        "2",
      );
      assert.equal(
        rt.connection.get("SELECT count(*) n FROM buyback_holding")!.n,
        2n,
      );
      await capture("restarted-history");
    }
    assert.deepEqual(errors, []);
    code = 0;
    console.log("Buyback smoke passed:" + phase);
    window.close();
  } catch (error) {
    if (code !== 0)
      console.error(
        "Buyback smoke failed:" +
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
