// Test-only Windows production preload/IPC/SQLite/DPAPI exercise. Never a real profile.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { app, powerMonitor, session } from "electron";
import { launchDesktop } from "./host.js";
import { openRateRuntime } from "./rates/runtime.js";
import { attachOwnerSessionIpc } from "./ownerSessionIpc.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { savedVoucherWindow } from "./sales/printing.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { attachBookIpc } from "./books/ipc.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { attachBuybackIpc } from "./buyback/ipc.js";
import { attachExchangeIpc } from "./exchange/ipc.js";
import { attachPostingIpc } from "./posting/ipc.js";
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
import type { RecoverySummary } from "../src/services/protectedRecovery.js";
import { decryptArchive } from "./recovery/archive.js";
import type { SaleCommand } from "../src/core/gold/jewelryCheckout.js";
const i = process.argv.indexOf("--owner-session-test-root"),
  root = path.resolve(process.argv[i + 1] ?? ""),
  phase = process.argv.at(-1);
if (
  i < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-owner-session-smoke-") ||
  !["initial", "reopened", "restore", "target", "target-reopened"].includes(
    phase ?? "",
  )
)
  throw Error("invalid_session_test_path");
const controller = path.join(root, "controller"),
  targets = path.join(root, "targets");
for (const p of [controller, targets]) mkdirSync(p, { recursive: true });
const profile = phase?.startsWith("target")
    ? selectedRecoveryProfile(controller)
    : path.join(root, phase === "restore" ? "controller" : "source"),
  captures = path.join(root, "captures"),
  archive = path.join(root, "session-test.posbackup");
for (const p of [profile, captures]) mkdirSync(p, { recursive: true });
app.setPath("userData", profile);
let stage = "startup",
  handover = false;
async function run() {
  let runtime: ReturnType<typeof openRateRuntime> | undefined,
    detach: (() => void) | undefined;
  const deadline = setTimeout(() => {
    console.error("Owner session smoke timeout:" + stage);
    app.exit(1);
  }, 180000);
  try {
    await app.whenReady();
    assert.equal(process.platform, "win32");
    session
      .fromPartition("persist:pos-preview")
      .enableNetworkEmulation({ offline: true });
    if (phase === "initial") {
      stage = "seed";
      const f = await recoveryFixture(profile, windowsSaleProtection, true);
      try {
        writeFileSync(
          path.join(root, "command.json"),
          JSON.stringify(await f.command()),
        );
      } finally {
        f.db.close();
      }
    }
    runtime = openRateRuntime(profile, true);
    const rt = runtime;
    let monotonic = 0;
    const recovery = new ProtectedRecoveryService(
      rt.connection,
      rt.store,
      windowsSaleProtection,
      profile,
    );
    const win = await launchDesktop(false, true, {
      ownerSessions: true,
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      attach(w) {
        const cleanup = [
          attachOwnerSessionIpc(w, rt.store.owner, profile, false, {
            clock: () => monotonic,
          }),
          attachRateIpc(w, rt.store, false),
          attachInventoryIpc(w, rt.inventory, false),
          attachSaleIpc(w, rt.sales, false, async (sale, language) => {
            const doc = await savedVoucherWindow(sale, language);
            try {
              writeFileSync(
                path.join(captures, "session-voucher-" + language + ".pdf"),
                await doc.webContents.printToPDF({
                  pageSize: "A5",
                  printBackground: true,
                  preferCSSPageSize: true,
                }),
              );
              return true;
            } finally {
              doc.destroy();
            }
          }),
          attachPawnIpc(w, rt.pawns, false),
          attachBookIpc(w, rt.books, false),
          attachCorrectionIpc(w, rt.corrections, false),
          attachBuybackIpc(w, rt.buybacks, false),
          attachExchangeIpc(w, rt.exchanges, false),
          attachPostingIpc(w, rt.posting, false),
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
              handover = true;
              console.log("Owner session smoke passed:restore");
            },
            true,
          ),
        ];
        detach = () => cleanup.reverse().forEach((f) => f());
      },
    });
    const wc = win.webContents;
    let rendererErrors = 0;
    wc.on("console-message", (details) => {
      if (details.level === "error") rendererErrors++;
    });
    const evaluate = <T>(code: string) =>
      wc.executeJavaScript(code) as Promise<T>;
    async function wait(code: string) {
      for (let j = 0; j < 100; j++) {
        if (await evaluate<boolean>(code)) return;
        await delay(50);
      }
      throw Error("session_wait_failed");
    }
    async function input(id: string, value: string) {
      await evaluate(
        `(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
    }
    async function login() {
      await delay(1100);
      await input("owner-session-passphrase", fixtureOwner);
      await evaluate(
        "document.getElementById('owner-session-sign-in').click()",
      );
      await wait("!!document.getElementById('owner-session-lock')");
    }
    const route = async (href: string) => {
      await evaluate(`document.querySelector('a[href="${href}"]').click()`);
      await delay(120);
    };
    await wait("!!document.getElementById('owner-session-passphrase')");
    assert.equal(
      await evaluate("document.querySelector('.owner-session-content').hidden"),
      true,
    );
    if (phase === "restore") {
      stage = "fresh-profile-restore";
      const summary = JSON.parse(
        readFileSync(path.join(root, "summary.json"), "utf8"),
      ) as RecoverySummary;
      const result = await evaluate<{ ok: boolean }>(
        `window.protectedRecovery.restore(${JSON.stringify(fixtureOwner)},${JSON.stringify(fixtureKey)},${JSON.stringify(summary.ownerFingerprint)})`,
      );
      assert.equal(result.ok, true);
      assert.equal(rt.store.owner.sessions!.status().active, false);
      assert.equal(rendererErrors, 0);
      stage = "saved-profile-handover";
      await evaluate("window.protectedRecovery.openRestored()");
      assert.equal(handover, true);
      detach?.();
      detach = undefined;
      rt.connection.close();
      runtime = undefined;
      clearTimeout(deadline);
      return;
    }
    stage = "denied";
    assert.equal(
      (
        await evaluate<{ ok: boolean }>(
          "window.inventory.list({search:'',after:null})",
        )
      ).ok,
      false,
    );
    assert.equal(
      (await evaluate<{ ok: boolean }>("window.goldRates.read()")).ok,
      false,
    );
    assert.equal(
      (await evaluate<{ ok: boolean }>("window.pawnDesk.list('', '')")).ok,
      false,
    );
    await input("owner-session-passphrase", "incorrect-synthetic-credential");
    await evaluate("document.getElementById('owner-session-sign-in').click()");
    await wait("!!document.querySelector('.owner-sign-in [role=alert]')");
    await login();
    assert.equal(
      (
        await evaluate<{ ok: boolean }>(
          "window.inventory.list({search:'',after:null})",
        )
      ).ok,
      true,
    );
    assert.equal(
      (await evaluate<{ ok: boolean }>("window.goldRates.read()")).ok,
      true,
    );
    let command = JSON.parse(
      readFileSync(path.join(root, "command.json"), "utf8"),
    ) as SaleCommand;
    if (phase === "initial") {
      stage = "routine-navigation";
      await route("/pawn");
      assert.equal(
        await evaluate("document.getElementById('pawn-passphrase')===null"),
        true,
      );
      assert.equal(
        (await evaluate<{ ok: boolean }>("window.pawnDesk.list('', '')")).ok,
        true,
      );
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            "window.jewelrySales.history({search:'',after:null},'')",
          )
        ).ok,
        true,
      );
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            "window.ownerCorrections.read({kind:'sale',reference:'',search:''},'')",
          )
        ).ok,
        false,
      ); // strict input validation remains active
      stage = "rates-fresh";
      const board = rt.store.read(),
        slot = board.rates.find(
          (r) => r.purpose === "SHOP_SELL" && r.purityGradeId === "15-pae",
        )!;
      const request = {
        operation: "publish_shop_rate",
        retryId: crypto.randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        expectedCurrent: slot.current,
        amountText: "8000000",
        confirm: true,
        confirmDate: board.rateDate,
      };
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.goldRates.write(${JSON.stringify(request)},'')`,
          )
        ).ok,
        false,
      );
      await delay(1100);
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.goldRates.write(${JSON.stringify(request)},${JSON.stringify(fixtureOwner)})`,
          )
        ).ok,
        true,
      );
      // Quote changed, so refresh the synthetic unsaved review explicitly; never reprice a pending request.
      command = {
        ...command,
        review: rt.sales.review({
          itemId: command.review.item.id,
          pricing: command.review.pricing,
        }),
      };
      writeFileSync(path.join(root, "command.json"), JSON.stringify(command));
      const current = rt.store
        .read()
        .rates.find(
          (r) => r.purpose === "SHOP_SELL" && r.purityGradeId === "15-pae",
        )!.current;
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.goldRates.write(${JSON.stringify({ operation: "reconfirm_shop_rate", retryId: crypto.randomUUID(), purityGradeId: "15-pae", purpose: "SHOP_SELL", expectedCurrent: current, confirm: true, confirmDate: board.rateDate })},'')`,
          )
        ).ok,
        true,
      );
      command = {
        ...command,
        review: rt.sales.review({
          itemId: command.review.item.id,
          pricing: command.review.pricing,
        }),
      };
      writeFileSync(path.join(root, "command.json"), JSON.stringify(command));
      stage = "pending-protect";
      const protectedResult = await evaluate<{ ok: boolean; value: string }>(
        `window.jewelrySales.protect(${JSON.stringify(command)})`,
      );
      assert.equal(protectedResult.ok, true);
      const pending = protectedResult.value;
      writeFileSync(path.join(root, "pending.txt"), pending);
      await evaluate(
        `localStorage.setItem('pos-jewelry-sale-pending-v1',${JSON.stringify(pending)})`,
      );
      stage = "pending-lock";
      await evaluate(`window.ownerSession.lock()`);
      assert.equal(
        rt.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
        0n,
      );
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.jewelrySales.finalize(${JSON.stringify(pending)},'')`,
          )
        ).ok,
        false,
      );
      stage = "pending-sign-in";
      await login();
      stage = "pending-recover";
      const recovered = await evaluate<{ ok: boolean; error?: string }>(
        `window.jewelrySales.recover(${JSON.stringify(pending)},'')`,
      );
      if (
        !recovered.ok &&
        [
          "authorization_denied",
          "sale_storage_unavailable",
          "sale_rate_changed",
          "sale_unavailable",
          "sale_disabled",
          "invalid_sale_input",
          "sale_clock_blocked",
        ].includes(recovered.error ?? "")
      )
        stage += "-" + recovered.error;
      assert.equal(recovered.ok, true);
      stage = "finalize-once";
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.jewelrySales.finalize(${JSON.stringify(pending)},'')`,
          )
        ).ok,
        true,
      );
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.jewelrySales.finalize(${JSON.stringify(pending)},'')`,
          )
        ).ok,
        true,
      );
      assert.equal(
        rt.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
        1n,
      );
      const saved = rt.connection.get(
        "SELECT id,reference FROM jewelry_sales",
      )!;
      assert.equal(saved.reference, "SALE-000001");
      stage = "routine-print";
      for (const language of ["en", "my"])
        assert.equal(
          (
            await evaluate<{ ok: boolean }>(
              `window.jewelrySales.print({id:${JSON.stringify(saved.id)},language:${JSON.stringify(language)}},'')`,
            )
          ).ok,
          true,
        );
      stage = "backup-fresh";
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.protectedRecovery.backup('',${JSON.stringify(fixtureKey)})`,
          )
        ).ok,
        false,
      );
      await delay(1100);
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.protectedRecovery.backup(${JSON.stringify(fixtureOwner)},${JSON.stringify(fixtureKey)})`,
          )
        ).ok,
        true,
      );
      writeFileSync(
        path.join(root, "summary.json"),
        JSON.stringify(recovery.status()),
      );
      const portable = await decryptArchive(readFileSync(archive), fixtureKey);
      assert.equal(portable.includes("OWNER-SESSION-V1"), false);
      assert.equal(portable.includes(fixtureOwner), false);
      stage = "simulated-os-expiry";
      for (const event of ["lock-screen", "suspend"]) {
        powerMonitor.emit(event);
        await wait("!!document.getElementById('owner-session-passphrase')");
        powerMonitor.emit(event === "suspend" ? "resume" : "unlock-screen");
        assert.equal(rt.store.owner.sessions!.status().active, false);
        await login();
      }
      monotonic += 600000;
      rt.store.owner.sessions!.status();
      await wait("!!document.getElementById('owner-session-passphrase')");
      await login();
      for (let k = 0; k < 96; k++) {
        monotonic += 300000;
        rt.store.owner.sessions!.activity();
      }
      await wait("!!document.getElementById('owner-session-passphrase')");
      assert.equal(rt.store.owner.sessions!.status().reason, "absolute");
      await login();
      stage = "layout";
      await route("/rates");
      for (const language of ["en", "my"]) {
        await evaluate(
          `document.querySelector('.language-selector button[lang="${language}"]').click()`,
        );
        for (const width of [375, 1280]) {
          wc.enableDeviceEmulation({
            screenPosition: "mobile",
            screenSize: { width, height: 900 },
            viewSize: { width, height: 900 },
            viewPosition: { x: 0, y: 0 },
            deviceScaleFactor: 1,
            scale: 1,
          });
          await delay(100);
          assert.equal(
            await evaluate(
              "document.documentElement.scrollWidth<=innerWidth+1",
            ),
            true,
          );
          writeFileSync(
            path.join(captures, `signed-in-${language}-${width}.png`),
            (await wc.capturePage()).toPNG(),
          );
        }
      }
      wc.disableDeviceEmulation();
      await evaluate("window.ownerSession.lock()");
      await wait("!!document.getElementById('owner-session-passphrase')");
      for (const language of ["en", "my"]) {
        await evaluate(
          `document.querySelector('.owner-sign-in .language-selector button[lang="${language}"]').click()`,
        );
        for (const width of [375, 1280]) {
          wc.enableDeviceEmulation({
            screenPosition: "mobile",
            screenSize: { width, height: 900 },
            viewSize: { width, height: 900 },
            viewPosition: { x: 0, y: 0 },
            deviceScaleFactor: 1,
            scale: 1,
          });
          await delay(100);
          assert.equal(
            await evaluate(
              "document.documentElement.scrollWidth<=innerWidth+1",
            ),
            true,
          );
          writeFileSync(
            path.join(captures, `locked-${language}-${width}.png`),
            (await wc.capturePage()).toPNG(),
          );
        }
      }
      wc.disableDeviceEmulation();
    } else {
      stage = "cold-restart-replay";
      const pending = await evaluate<string>(
        "localStorage.getItem('pos-jewelry-sale-pending-v1')",
      );
      assert.equal(typeof pending, "string");
      if (phase === "target") {
        assert.equal(recovery.status().locked, true);
        const summary = JSON.parse(
          readFileSync(path.join(root, "summary.json"), "utf8"),
        ) as RecoverySummary;
        const confirm = {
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
          bookEvents: String(summary.books!.events),
          bookLastAtUtc: summary.books!.lastAtUtc,
          correctionEvents: String(summary.corrections!.events),
          correctionLastAtUtc: summary.corrections!.lastAtUtc,
          buybackCount: String(summary.buybacks!.count),
          buybackLastReference: summary.buybacks!.lastReference,
          buybackLastAtUtc: summary.buybacks!.lastAtUtc,
          buybackNextCounter: summary.buybacks!.nextCounter,
          exchangeCount: String(summary.exchanges!.count),
          exchangeLastId: summary.exchanges!.lastId,
        };
        assert.equal(
          (
            await evaluate<{ ok: boolean }>(
              `window.protectedRecovery.confirm(${JSON.stringify(confirm)},'')`,
            )
          ).ok,
          false,
        );
        await delay(1100);
        assert.equal(
          (
            await evaluate<{ ok: boolean }>(
              `window.protectedRecovery.confirm(${JSON.stringify(confirm)},${JSON.stringify(fixtureOwner)})`,
            )
          ).ok,
          true,
        );
        assert.equal(recovery.status().locked, false);
      }
      if (phase === "reopened")
        assert.equal(
          pending,
          readFileSync(path.join(root, "pending.txt"), "utf8"),
        );
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.jewelrySales.recover(${JSON.stringify(pending)},'')`,
          )
        ).ok,
        true,
      );
      assert.equal(
        (
          await evaluate<{ ok: boolean }>(
            `window.jewelrySales.finalize(${JSON.stringify(pending)},'')`,
          )
        ).ok,
        true,
      );
      assert.equal(
        rt.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
        1n,
      );
      assert.equal(
        rt.connection.get("SELECT next_counter FROM jewelry_sale_sequence")!
          .next_counter,
        "2",
      );
    }
    assert.equal(rendererErrors, 0);
    writeFileSync(
      path.join(root, phase + ".json"),
      JSON.stringify(
        {
          phase,
          passed: true,
          node: process.versions.node,
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          sqlite: rt.connection.get("SELECT sqlite_version() AS version")!
            .version,
          osEvents: "simulated",
          time: "injected monotonic expiry; real UTC record clock",
          profileIsolation: true,
          rendererErrors,
        },
        null,
        2,
      ),
    );
    console.log("Owner session smoke passed:" + phase);
    win.destroy();
    await delay(100);
    detach?.();
    detach = undefined;
    rt.connection.close();
    runtime = undefined;
    clearTimeout(deadline);
    app.quit();
  } catch {
    if (handover) {
      detach?.();
      runtime?.connection.close();
      clearTimeout(deadline);
      return;
    }
    console.error("Owner session smoke failed:" + phase + ":" + stage);
    detach?.();
    runtime?.connection.close();
    clearTimeout(deadline);
    app.exit(1);
  }
}
void run();
