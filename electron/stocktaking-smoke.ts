// Test-only isolated Windows preload/IPC/SQLite/DPAPI/recovery workflow.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { app, session } from "electron";
import { launchDesktop } from "./host.js";
import { openRateRuntime } from "./rates/runtime.js";
import { attachOwnerSessionIpc } from "./ownerSessionIpc.js";
import { attachStocktakingIpc, printStocktaking } from "./stocktaking/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachOperationsIpc } from "./operations/ipc.js";
import { attachRecoveryIpc } from "./recovery/ipc.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { windowsSaleProtection } from "./sales/protection.js";
import {
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "./testing/recovery-fixtures.js";
import { selectedRecoveryProfile } from "./recovery/activation.js";
import { fixtureInventoryDraft } from "../src/core/gold/inventoryRegistration.test-support.js";
import { stocktakingHtml } from "../src/core/stocktakingReport.js";
import { savedDocumentWindow, guardPrintSession } from "./sales/printing.js";
import type { StockCount, CountCommand } from "../src/core/stocktaking.js";
import type { CountOutcome, CountResult } from "../src/services/stocktaking.js";
import type { RecoverySummary } from "../src/services/protectedRecovery.js";

const index = process.argv.indexOf("--stocktaking-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1);
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-stocktaking-smoke-") ||
  !["initial", "reopened", "restore", "target", "target-reopened"].includes(
    phase ?? "",
  )
)
  throw Error("invalid_stocktaking_test_root");
const controller = path.join(root, "controller"),
  targets = path.join(root, "targets"),
  captures = path.join(root, "captures"),
  archive = path.join(root, "stocktaking.posbackup");
for (const dir of [controller, targets, captures])
  mkdirSync(dir, { recursive: true });
const profile = phase?.startsWith("target")
  ? selectedRecoveryProfile(controller)
  : path.join(root, phase === "restore" ? "controller" : "source");
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
let stage = "startup",
  runtime: ReturnType<typeof openRateRuntime> | undefined,
  detach: (() => void) | undefined,
  passed = false;
const fail = () => {
  console.error(`Stocktaking smoke failed:${phase}:${stage}`);
  app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
const deadline = setTimeout(fail, 180000);
app.on("window-all-closed", () => app.quit());
app.once("will-quit", () => {
  detach?.();
  runtime?.connection.close();
  clearTimeout(deadline);
});
async function run() {
  try {
    await app.whenReady();
    assert.equal(process.platform, "win32");
    session
      .fromPartition("persist:pos-preview")
      .enableNetworkEmulation({ offline: true });
    if (phase === "initial") {
      stage = "synthetic-seed";
      const f = await recoveryFixture(profile, windowsSaleProtection, true);
      try {
        await f.command();
        await delay(1100);
        await f.inventory.register(
          {
            operation: "register_inventory",
            retryId: crypto.randomUUID(),
            draft: fixtureInventoryDraft({
              title: "TEST exact မြန်မာ",
              measurements: {
                gross: null,
                stone: null,
                netGold: { unit: "gram", enteredText: "1.403" },
              },
            }),
          },
          fixtureOwner,
        );
        await delay(1100);
        await f.inventory.register(
          {
            operation: "register_inventory",
            retryId: crypto.randomUUID(),
            draft: fixtureInventoryDraft({
              title: "TEST unknown measurements",
              purityId: null,
            }),
          },
          fixtureOwner,
        );
      } finally {
        f.db.close();
      }
    }
    runtime = openRateRuntime(profile, true);
    const rt = runtime,
      recovery = new ProtectedRecoveryService(
        rt.connection,
        rt.store,
        windowsSaleProtection,
        profile,
      );
    const effects = () =>
      JSON.stringify(
        [
          "inventory_items",
          "jewelry_sales",
          "jewelry_sale_payments",
          "jewelry_sale_movements",
          "pawn_events",
          "pawn_custody",
          "buyback_records",
        ].map((t) =>
          String(rt.connection.get(`SELECT count(*) n FROM ${t}`)!.n),
        ),
      );
    const before = effects();
    let rendererErrors = 0;
    const result = () => {
      writeFileSync(
        path.join(root, `${phase}.json`),
        JSON.stringify(
          {
            phase,
            passed: true,
            platform: process.platform,
            versions: process.versions,
            sqlite: rt.connection.get("SELECT sqlite_version() v")!.v,
            rendererErrors,
            financialEffectsUnchanged: effects() === before,
            profileIsolated: true,
            interaction: "automated",
            printCompletion: "substituted with real A5 PDF generation",
            pickers: "substituted",
            selection: "saved profile selection",
            stocktaking: rt.stocktaking.verifyRecovery(),
          },
          null,
          2,
        ),
      );
      passed = true;
      console.log(`Stocktaking smoke passed:${phase}`);
    };
    const win = await launchDesktop(false, true, {
      ownerSessions: true,
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      attach(w) {
        const cleanups = [
          attachOwnerSessionIpc(w, rt.store.owner, profile, false),
          attachStocktakingIpc(
            w,
            rt.stocktaking,
            false,
            async (count, language, sessions) => {
              // Exercise the real authenticated print handler, with only OS print completion substituted.
              const doc = await savedDocumentWindow(
                `stocktaking-smoke-${count.id}`,
                (font) => stocktakingHtml(count, language, font),
              );
              let unhook = () => {};
              try {
                unhook = guardPrintSession(doc, sessions);
                writeFileSync(
                  path.join(
                    captures,
                    `${count.finalizedAtUtc ? "ordinary" : "overflow"}-${language}.pdf`,
                  ),
                  await doc.webContents.printToPDF({
                    pageSize: "A5",
                    printBackground: true,
                    preferCSSPageSize: true,
                  }),
                );
                return true;
              } finally {
                unhook();
                if (!doc.isDestroyed()) doc.destroy();
              }
            },
          ),
          attachInventoryIpc(w, rt.inventory, false),
          attachRateIpc(w, rt.store, false),
          attachOperationsIpc(w, rt.operations, false),
          attachRecoveryIpc(
            w,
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
              result();
            },
            true,
          ),
        ];
        detach = () => cleanups.reverse().forEach((f) => f());
      },
    });
    // Keep the normal print implementation in the compiled graph/typecheck, never a fixture fallback.
    assert.equal(typeof printStocktaking, "function");
    const wc = win.webContents;
    wc.on("console-message", (d) => {
      if (d.level === "error") rendererErrors++;
    });
    const evaluate = <T>(code: string) =>
      wc.executeJavaScript(code) as Promise<T>;
    async function wait(code: string) {
      for (let i = 0; i < 160; i++) {
        if (await evaluate<boolean>(code)) return;
        await delay(50);
      }
      throw Error("stocktaking_wait_failed");
    }
    async function api<T>(code: string) {
      const r = await evaluate<CountResult<T>>(code);
      assert.equal(r.ok, true);
      if (!r.ok) throw Error("stocktaking_api_failed");
      return r.value;
    }
    async function input(id: string, value: string) {
      await evaluate(
        `(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
    }
    await wait("!!document.getElementById('owner-session-passphrase')");
    if (phase === "restore") {
      stage = "worker-restore";
      const s = JSON.parse(
        readFileSync(path.join(root, "source-summary.json"), "utf8"),
      ) as RecoverySummary;
      await api(
        `window.protectedRecovery.restore(${JSON.stringify(fixtureOwner)},${JSON.stringify(fixtureKey)},${JSON.stringify(s.ownerFingerprint)})`,
      );
      stage = "saved-selection-handover";
      await evaluate("window.protectedRecovery.openRestored()");
      return;
    }
    stage = "locked-read";
    assert.equal(
      (await evaluate<CountResult<unknown>>("window.stocktaking.list()")).ok,
      false,
    );
    await delay(1100);
    await input("owner-session-passphrase", fixtureOwner);
    await evaluate("document.getElementById('owner-session-sign-in').click()");
    await wait("!!document.getElementById('owner-session-lock')");
    await evaluate(
      "document.querySelector('a[href=\"/stocktaking\"]').click()",
    );
    await wait("!!document.getElementById('stocktaking-start')");
    if (phase === "initial") {
      stage = "count-ui";
      await evaluate("document.getElementById('stocktaking-start').click()");
      await wait(
        "!!document.getElementById('stocktaking-code') && !document.getElementById('stocktaking-code').disabled",
      );
      const counts = await api<{ id: string }[]>("window.stocktaking.list()");
      let count = await api<StockCount>(
        `window.stocktaking.detail(${JSON.stringify(counts[0]!.id)})`,
      );
      assert.equal(count.expected.length, 3);
      for (const code of [
        count.expected[0]!.lookupCode,
        count.expected[0]!.lookupCode,
        "TEST unknown မြန်မာ",
      ]) {
        await input("stocktaking-code", code);
        await evaluate(
          "document.getElementById('stocktaking-code').form.requestSubmit()",
        );
        await wait(
          "!document.getElementById('stocktaking-code').disabled && document.getElementById('stocktaking-code').value===''",
        );
      }
      await evaluate("document.getElementById('stocktaking-reviewed').click()");
      await evaluate("document.getElementById('stocktaking-finalize').click()");
      await wait(
        "!document.getElementById('stocktaking-code') && !document.getElementById('stocktaking-print').disabled",
      );
      count = await api<StockCount>(
        `window.stocktaking.detail(${JSON.stringify(count.id)})`,
      );
      assert.deepEqual(
        count.observations.map((o) => o.kind),
        ["found", "duplicate", "unexpected"],
      );
      assert(count.finalizedAtUtc);
      for (const language of ["en", "my"] as const) {
        await evaluate(
          `document.querySelector('.language-selector button[lang="${language}"]').click()`,
        );
        await api(
          `window.stocktaking.print(${JSON.stringify(count.id)},${JSON.stringify(language)})`,
        );
        for (const width of [375, 1280]) {
          win.setSize(width, 1000);
          await delay(150);
          assert.equal(
            await evaluate("document.documentElement.scrollWidth<=innerWidth"),
            true,
          );
          writeFileSync(
            path.join(captures, `stocktaking-${language}-${width}.png`),
            (await wc.capturePage()).toPNG(),
          );
        }
      }
      const unfinished = await api<CountOutcome>(
        `window.stocktaking.write(${JSON.stringify({ operation: "start", retryId: crypto.randomUUID() })})`,
      );
      for (let i = 0; i < 36; i++)
        await api(
          `window.stocktaking.write(${JSON.stringify({ operation: "scan", retryId: crypto.randomUUID(), countId: unfinished.countId, code: `TEST long unknown ${i} မြန်မာ` })})`,
        );
      for (const language of ["en", "my"] as const)
        await api(
          `window.stocktaking.print(${JSON.stringify(unfinished.countId)},${JSON.stringify(language)})`,
        );
      const pending: CountCommand = {
        operation: "scan",
        retryId: crypto.randomUUID(),
        countId: unfinished.countId,
        code: "TEST pending original မြန်မာ",
      };
      writeFileSync(path.join(root, "pending.json"), JSON.stringify(pending));
      await evaluate(
        `localStorage.setItem('pos-stocktaking-request-v1',${JSON.stringify(JSON.stringify(pending))})`,
      );
      stage = "protected-export";
      const summary = await api<RecoverySummary>(
        `window.protectedRecovery.backup(${JSON.stringify(fixtureOwner)},${JSON.stringify(fixtureKey)})`,
      );
      writeFileSync(
        path.join(root, "source-summary.json"),
        JSON.stringify(summary),
      );
      writeFileSync(
        path.join(root, "count-id.json"),
        JSON.stringify({ complete: count.id, unfinished: unfinished.countId }),
      );
    } else {
      const ids = JSON.parse(
        readFileSync(path.join(root, "count-id.json"), "utf8"),
      ) as { complete: string; unfinished: string };
      const saved = await api<StockCount>(
        `window.stocktaking.detail(${JSON.stringify(ids.complete)})`,
      );
      assert(saved.finalizedAtUtc);
      assert.equal(saved.observations.length, 3);
      if (phase === "target") {
        stage = "continuity-lock";
        const pending = JSON.parse(
          readFileSync(path.join(root, "pending.json"), "utf8"),
        ) as CountCommand;
        assert.equal(
          (
            await evaluate<CountResult<unknown>>(
              `window.stocktaking.write(${JSON.stringify(pending)})`,
            )
          ).ok,
          false,
        );
        await wait("localStorage.getItem('pos-stocktaking-request-v1')!==null");
        assert.equal(
          await evaluate("localStorage.getItem('pos-stocktaking-request-v1')"),
          JSON.stringify(pending),
        );
        const summary = await api<RecoverySummary>(
          "window.protectedRecovery.inspect('')",
        );
        assert(summary.locked);
        assert(summary.stocktaking);
        const confirmation = {
          lastReference: summary.lastReference,
          lastAtUtc: summary.lastAtUtc,
          nextCounter: summary.nextCounter,
          complete: true,
          pendingReviewed: true,
          stocktakingCounts: String(summary.stocktaking.counts),
          stocktakingEvents: summary.stocktaking.events,
        };
        await delay(1100);
        const unlocked = await api<RecoverySummary>(
          `window.protectedRecovery.confirm(${JSON.stringify(confirmation)},${JSON.stringify(fixtureOwner)})`,
        );
        assert.equal(unlocked.locked, false);
        stage = "pending-recovery";
        const beforeRecovery = rt.stocktaking.verifyRecovery();
        await wait("!!document.getElementById('stocktaking-retry')");
        await evaluate("document.getElementById('stocktaking-retry').click()");
        await wait(
          "!!document.getElementById('stocktaking-code') && !document.getElementById('stocktaking-retry').disabled",
        );
        assert.deepEqual(rt.stocktaking.verifyRecovery(), beforeRecovery);
        assert.equal(
          await evaluate("document.getElementById('stocktaking-code').value"),
          pending.operation === "scan" ? pending.code : "",
        );
        await evaluate("document.getElementById('stocktaking-retry').click()");
        await wait("!document.getElementById('stocktaking-retry')");
        const second = await api<CountOutcome>(
          `window.stocktaking.write(${JSON.stringify(pending)})`,
        );
        assert.equal(second.replayed, true);
        await evaluate("localStorage.removeItem('pos-stocktaking-request-v1')");
        await api(
          `window.stocktaking.write(${JSON.stringify({ operation: "finalize", retryId: crypto.randomUUID(), countId: ids.unfinished, reviewed: true })})`,
        );
      } else if (phase === "target-reopened") {
        const restored = await api<StockCount>(
          `window.stocktaking.detail(${JSON.stringify(ids.unfinished)})`,
        );
        assert(restored.finalizedAtUtc);
        assert.equal(restored.observations.length, 37);
        const pending = JSON.parse(
          readFileSync(path.join(root, "pending.json"), "utf8"),
        );
        assert.equal(
          (
            await api<CountOutcome>(
              `window.stocktaking.write(${JSON.stringify(pending)})`,
            )
          ).replayed,
          true,
        );
      } else {
        assert.equal(
          (
            await api<StockCount>(
              `window.stocktaking.detail(${JSON.stringify(ids.unfinished)})`,
            )
          ).observations.length,
          36,
        );
      }
    }
    stage = "no-unintended-effects";
    assert.equal(effects(), before);
    assert.equal(rendererErrors, 0);
    assert.equal(
      rt.connection.get("SELECT next_counter FROM jewelry_sale_sequence")!
        .next_counter,
      "1",
    );
    assert.equal(
      rt.connection.get("SELECT next_counter FROM pawn_sequence")!.next_counter,
      "1",
    );
    assert.equal(
      rt.connection.get("SELECT next_counter FROM buyback_sequence")!
        .next_counter,
      "1",
    );
    result();
    win.close();
  } catch {
    if (!passed) fail();
  }
}
void run();
