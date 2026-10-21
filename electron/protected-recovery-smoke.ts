// Test-only Windows Electron drill. Never opens an enrolled user/lab profile.
import assert from "node:assert/strict";
import { app } from "electron";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import {
  independentTestProtection,
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "./testing/recovery-fixtures.js";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
} from "./recovery/service.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { openRateRuntime } from "./rates/runtime.js";
import { GoldRateStore } from "./rates/store.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { restoreViaWorker } from "./recovery/workerRunner.js";
import { launchDesktop } from "./host.js";
import { attachRecoveryIpc } from "./recovery/ipc.js";
import { selectedRecoveryProfile } from "./recovery/activation.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import type {
  RecoveryResult,
  RecoverySummary,
} from "../src/services/protectedRecovery.js";
const args = process.argv,
  index = args.indexOf("--recovery-test-root"),
  root = path.resolve(args[index + 1] ?? ""),
  phase = args.includes("--verify")
    ? "verify"
    : args.includes("--handover")
      ? "handover"
      : args.includes("--reopened")
        ? "reopened"
        : "prepare";
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-protected-smoke-")
)
  throw new Error("invalid_recovery_smoke_path");
const selectionBase = path.join(root, "selection-base");
const explicit = args.indexOf("--recovery-profile");
const target =
    phase === "handover" || phase === "reopened"
      ? selectedRecoveryProfile(
          selectionBase,
          phase === "handover" ? args[explicit + 1] : undefined,
        )
      : path.join(root, "target"),
  source = path.join(root, "source"),
  screenshots = path.join(root, "screenshots");
app.setPath(
  "userData",
  phase === "prepare" ? path.join(root, "preparation-renderer") : target,
);
async function run() {
  let stage = "ready";
  const timeout = setTimeout(() => {
    console.error(`Protected recovery smoke timeout:${phase}:${stage}`);
    app.exit(1);
  }, 150000);
  try {
    await app.whenReady();
    if (phase === "prepare") {
      stage = "synthetic-source";
      await mkdir(source);
      await mkdir(screenshots);
      const f = await recoveryFixture(source, windowsSaleProtection, true);
      try {
        const command = await f.command(),
          saved = await f.sales.finalize(
            f.sales.protect(command),
            fixtureOwner,
          );
        assert.equal(saved.sale.reference, "SALE-000001");
        const pending = await f.command();
        const first = path.join(root, "source.posbackup");
        const service = new ProtectedRecoveryService(
          f.db,
          f.rates,
          windowsSaleProtection,
          source,
        );
        stage = "native-backup";
        await service.backup(first, fixtureOwner, fixtureKey, {
          sale: f.sales.protect(pending),
          inventory: null,
        });
        const bytes = await readFile(first),
          independent = independentTestProtection(),
          intermediate = path.join(root, "independent-key");
        stage = "independent-key-restore";
        const summary = await restoreProtectedArchive(
          first,
          intermediate,
          fixtureKey,
          fixtureOwner,
          independent,
          service.status().ownerFingerprint,
        );
        assert.equal(summary.locked, true);
        assert.deepEqual(await readFile(first), bytes);
        const db = new SqliteConnection(
          path.join(intermediate, "rates-v1.sqlite"),
        );
        try {
          const rates = new GoldRateStore(db, f.clock, APP_MIGRATIONS);
          const second = new ProtectedRecoveryService(
            db,
            rates,
            independent,
            intermediate,
          );
          const data = JSON.parse(
            independent.open(
              await readFile(path.join(intermediate, "restored-pending-v1")),
            ),
          ) as { sale: string; inventory: null };
          await second.backup(
            path.join(root, "portable.posbackup"),
            fixtureOwner,
            fixtureKey,
            data,
          );
          stage = "windows-target-restore";
          await restoreViaWorker(
            path.join(root, "portable.posbackup"),
            target,
            fixtureKey,
            fixtureOwner,
            service.status().ownerFingerprint,
          );
        } finally {
          db.close();
        }
      } finally {
        f.db.close();
      }
    } else {
      const runtime = openRateRuntime(target, true),
        service = new ProtectedRecoveryService(
          runtime.connection,
          runtime.store,
          windowsSaleProtection,
          target,
        );
      const detachers: (() => void)[] = [];
      try {
        const window = await launchDesktop(false, false, {
          preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
          attach: (window) => {
            detachers.push(
              attachRecoveryIpc(
                window,
                service,
                false,
                true,
                {
                  backup: async () => path.join(root, `ui-${phase}.posbackup`),
                  restore: async () => ({
                    archive: path.join(root, "handover.posbackup"),
                    parent: root,
                  }),
                },
                selectionBase,
                (profile) =>
                  app.relaunch({
                    execPath: process.execPath,
                    args: [
                      fileURLToPath(import.meta.url),
                      "--recovery-test-root",
                      root,
                      "--handover",
                      "--recovery-profile",
                      profile,
                    ],
                  }),
              ),
            );
            detachers.push(attachSaleIpc(window, runtime.sales, false));
            detachers.push(attachRateIpc(window, runtime.store, false));
            detachers.push(
              attachInventoryIpc(window, runtime.inventory, false),
            );
          },
        });
        const wc = window.webContents;
        const evaluate = <T>(script: string) =>
          wc.executeJavaScript(script) as Promise<T>;
        const credential = JSON.stringify(fixtureOwner),
          key = JSON.stringify(fixtureKey);
        const inspect = () =>
          evaluate<RecoveryResult<RecoverySummary>>(
            `window.protectedRecovery.inspect(${credential})`,
          );
        await delay(500);
        stage = "local-verification";
        service.status();
        stage = "local-authorization";
        await runtime.store.owner.run(
          "read_jewelry_sales",
          fixtureOwner,
          () => undefined,
          () => false,
        );
        await delay(1100);
        stage = "ipc-inspection";
        const checked = await inspect();
        if (!checked.ok)
          console.error(
            `Protected recovery inspection denied:${checked.error}`,
          );
        assert.ok(checked.ok);
        if (phase === "verify") {
          assert.equal(checked.value.locked, true);
          assert.equal(checked.value.lastReference, "SALE-000001");
          assert.equal(checked.value.pendingCount, 1);
          stage = "pending-recovery";
          const envelope = await evaluate<string>(
            "localStorage.getItem('pos-jewelry-sale-pending-v1')",
          );
          assert.ok(envelope);
          await delay(1100);
          const recovered = await evaluate<{
            ok: boolean;
            value: { status: string };
          }>(
            `window.jewelrySales.recover(${JSON.stringify(envelope)},${credential})`,
          );
          assert.ok(recovered.ok);
          assert.equal(recovered.value.status, "not_committed");
          const blocked = await evaluate<{ ok: boolean }>(
            `window.jewelrySales.finalize(${JSON.stringify(envelope)},${credential})`,
          );
          assert.equal(blocked.ok, false);
          assert.equal(
            runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!
              .n,
            1n,
          );
          stage = "bilingual-ui";
          await evaluate(
            "history.pushState({},'', '/settings'); dispatchEvent(new PopStateEvent('popstate'))",
          );
          for (
            let i = 0;
            i < 100 &&
            !(await evaluate("!!document.getElementById('recovery-owner')"));
            i++
          )
            await delay(50);
          for (const language of ["en", "my"]) {
            await evaluate(
              `Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(language === "en" ? "English" : "မြန်မာ")}).click()`,
            );
            for (const width of [375, 768, 1280]) {
              window.setContentSize(width, 900);
              await delay(180);
              assert.ok(
                await evaluate(
                  "document.documentElement.scrollWidth <= innerWidth",
                ),
              );
              await writeFile(
                path.join(screenshots, `${language}-${width}.png`),
                (await wc.capturePage()).toPNG(),
              );
            }
          }
          // Inspect the new restore field itself, including focused narrow Burmese layout.
          await evaluate(
            `(() => { const e=document.getElementById('recovery-mode');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'restore');e.dispatchEvent(new Event('change',{bubbles:true})); })()`,
          );
          await delay(80);
          for (const language of ["en", "my"]) {
            await evaluate(
              `Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(language === "en" ? "English" : "မြန်မာ")}).click()`,
            );
            for (const width of [375, 768, 1280]) {
              window.setContentSize(width, 900);
              await evaluate(
                "(() => { const e=document.getElementById('recovery-fingerprint');e.focus();e.scrollIntoView({block:'center'}); })()",
              );
              await delay(120);
              assert.ok(
                await evaluate(
                  "document.activeElement.id==='recovery-fingerprint' && document.documentElement.scrollWidth <= innerWidth",
                ),
              );
              await writeFile(
                path.join(screenshots, `restore-${language}-${width}.png`),
                (await wc.capturePage()).toPNG(),
              );
            }
          }
          stage = "ui-backup";
          await delay(1100);
          await evaluate(
            `(() => { const set=(id,value)=>{const e=document.getElementById(id);const p=e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,value);e.dispatchEvent(new Event('change',{bubbles:true}));e.dispatchEvent(new Event('input',{bubbles:true}));};set('recovery-mode','backup'); })()`,
          );
          await delay(80);
          await evaluate(
            `(() => { const set=(id,value)=>{const e=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}));};set('recovery-owner',${credential});set('recovery-key',${key});set('recovery-repeat',${key}); })()`,
          );
          await delay(80);
          await evaluate("document.getElementById('recovery-submit').click()");
          for (
            let i = 0;
            i < 120 &&
            !(await evaluate(
              "document.getElementById('recovery-owner').value==='' && !document.querySelector('fieldset').disabled",
            ));
            i++
          )
            await delay(100);
          assert.ok(
            (await readFile(path.join(root, "ui-verify.posbackup"))).length >
              100,
          );
          stage = "continuity";
          await delay(1100);
          const confirmation = {
            lastReference: checked.value.lastReference,
            lastAtUtc: checked.value.lastAtUtc,
            nextCounter: checked.value.nextCounter,
            complete: true,
            pendingReviewed: true,
          };
          await evaluate(
            "localStorage.removeItem('pos-jewelry-sale-pending-v1')",
          );
          const missingPending = await evaluate<{ ok: boolean; error: string }>(
            `window.protectedRecovery.confirm(${JSON.stringify(confirmation)},${credential})`,
          );
          assert.equal(missingPending.ok, false);
          assert.equal(missingPending.error, "recovery_continuity_required");
          assert.equal(service.status().locked, true);
          await evaluate(
            `localStorage.setItem('pos-jewelry-sale-pending-v1',${JSON.stringify(envelope)})`,
          );
          const unlocked = await evaluate<{ ok: boolean }>(
            `window.protectedRecovery.confirm(${JSON.stringify(confirmation)},${credential})`,
          );
          assert.ok(unlocked.ok);
          stage = "continued-sale";
          await delay(1100);
          const next = await evaluate<{
            ok: boolean;
            error?: string;
            value: { sale: { reference: string } };
          }>(
            `window.jewelrySales.finalize(${JSON.stringify(envelope)},${credential})`,
          );
          if (!next.ok)
            console.error(`Recovery continuation denied:${next.error}`);
          assert.ok(next.ok);
          assert.equal(next.value.sale.reference, "SALE-000002");
          await delay(1100);
          const replay = await evaluate<{
            ok: boolean;
            value: { replayed: boolean };
          }>(
            `window.jewelrySales.finalize(${JSON.stringify(envelope)},${credential})`,
          );
          assert.ok(replay.ok);
          assert.equal(replay.value.replayed, true);
          await evaluate(
            "localStorage.removeItem('pos-jewelry-sale-pending-v1')",
          );
          // Re-read installed evidence after resolution: no resurrection or blanket missing-file success.
          const reloaded = once(wc, "did-finish-load");
          wc.reload();
          await reloaded;
          await delay(500);
          stage = "handover-archive";
          await delay(1100);
          await service.backup(
            path.join(root, "handover.posbackup"),
            fixtureOwner,
            fixtureKey,
            { sale: null, inventory: null },
          );
          stage = "ipc-restore";
          await delay(1100);
          const restored = await evaluate<{ ok: boolean }>(
            `window.protectedRecovery.restore(${credential},${key},${JSON.stringify(checked.value.ownerFingerprint)})`,
          );
          assert.ok(restored.ok);
          stage = "ipc-open-and-relaunch";
          const holdQuit = (event: Electron.Event) => event.preventDefault();
          app.on("before-quit", holdQuit);
          try {
            assert.ok(
              (
                await evaluate<{ ok: boolean }>(
                  "window.protectedRecovery.openRestored()",
                )
              ).ok,
            );
            assert.notEqual(selectedRecoveryProfile(selectionBase), target);
          } finally {
            app.removeListener("before-quit", holdQuit);
          }
        } else {
          assert.equal(selectedRecoveryProfile(selectionBase), target);
          assert.equal(checked.value.locked, phase === "handover");
          assert.equal(checked.value.sales, 2);
          assert.equal(checked.value.nextCounter, "3");
          assert.equal(checked.value.lastReference, "SALE-000002");
          if (phase === "handover") {
            stage = "handover-continuity";
            await delay(1100);
            const confirmation = {
              lastReference: checked.value.lastReference,
              lastAtUtc: checked.value.lastAtUtc,
              nextCounter: checked.value.nextCounter,
              complete: true,
              pendingReviewed: true,
            };
            assert.ok(
              (
                await evaluate<{ ok: boolean }>(
                  `window.protectedRecovery.confirm(${JSON.stringify(confirmation)},${credential})`,
                )
              ).ok,
            );
            assert.equal(service.status().locked, false);
          }
        }
        for (const detach of detachers.splice(0).reverse()) detach();
        window.destroy();
      } finally {
        for (const detach of detachers.reverse()) detach();
        runtime.connection.close();
      }
    }
    console.log(
      `Protected recovery smoke passed (${phase}): ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite: process.versions.sqlite, platform: process.platform })}; independent-key portability and native same-account DPAPI evidence; actual different-account/machine drill remains pending.`,
    );
    clearTimeout(timeout);
    if (phase === "handover")
      await writeFile(
        path.join(root, "handover-success.json"),
        JSON.stringify({ pid: process.pid, profile: target }),
      );
    if (phase === "verify") app.quit();
    else app.exit(0);
  } catch {
    console.error(`Protected recovery smoke failed:${phase}:${stage}`);
    clearTimeout(timeout);
    app.exit(1);
  }
}
void run();
