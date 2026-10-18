// Test-only entry: actual sandbox/preload/IPC/database path, isolated synthetic profile.
import assert from "node:assert/strict";
import { app, session } from "electron";
import { fileURLToPath } from "node:url";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { launchDesktop } from "./host.js";
import { openRateRuntime } from "./rates/runtime.js";
import { GoldRateStore } from "./rates/store.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { InventoryError } from "./inventory/store.js";

function argument(name: string) {
  const index = process.argv.indexOf(name);
  return index < 0 ? "" : (process.argv[index + 1] ?? "");
}
const profile = path.resolve(argument("--inventory-test-profile"));
const shots = path.resolve(argument("--inventory-test-shots"));
if (
  !argument("--inventory-test-profile") ||
  path.dirname(profile) !== path.resolve(tmpdir()) ||
  !path.basename(profile).startsWith("pos-inventory-smoke-") ||
  path.dirname(shots) !== path.resolve(tmpdir()) ||
  !path.basename(shots).startsWith("pos-inventory-layouts-")
)
  throw new Error("invalid_isolated_test_paths");
const reopened = process.argv.includes("--reopened");
app.setPath("userData", profile);
async function run() {
  let code = 1;
  const timeout = setTimeout(() => {
    console.error("Inventory smoke timeout");
    app.exit(1);
  }, 120000);
  try {
    await app.whenReady();
    const password = "synthetic-native-inventory-owner-passphrase";
    if (!reopened) {
      // Reproduce a real V1 enrolled rate database before applying the new migration.
      const db = new SqliteConnection(path.join(profile, "rates-v1.sqlite"));
      try {
        const old = new GoldRateStore(db);
        await old.enrollOwner(password);
        await old.write(
          {
            operation: "publish_shop_rate",
            retryId: randomUUID(),
            purityGradeId: "15-pae",
            purpose: "SHOP_SELL",
            amountText: "8000000",
            expectedCurrent: null,
            confirm: true,
            confirmDate: old.read().rateDate,
          },
          password,
        );
        const unchanged = {
          identity: db.get("SELECT * FROM rate_identity"),
          history: db.all("SELECT * FROM _pos_migrations"),
          rates: [
            "rate_publications",
            "rate_current",
            "rate_confirmations",
            "rate_audit",
            "rate_retries",
          ].map((table) => db.all(`SELECT * FROM ${table}`)),
        };
        writeFileSync(
          path.join(profile, "synthetic-upgrade-evidence.json"),
          JSON.stringify(unchanged, (_, value: unknown) =>
            typeof value === "bigint" ? value.toString() : value,
          ),
        );
      } finally {
        db.close();
      }
      writeFileSync(
        path.join(profile, "owner-enrolled-v1"),
        "local-owner-enrolled-v1\n",
        { flag: "wx" },
      );
    }
    const runtime = openRateRuntime(profile);
    try {
      if (!reopened) {
        const actual = {
          identity: runtime.connection.get("SELECT * FROM rate_identity"),
          history: runtime.connection.all(
            "SELECT * FROM _pos_migrations WHERE version=1",
          ),
          rates: [
            "rate_publications",
            "rate_current",
            "rate_confirmations",
            "rate_audit",
            "rate_retries",
          ].map((table) => runtime.connection.all(`SELECT * FROM ${table}`)),
        };
        assert.deepEqual(
          JSON.parse(
            JSON.stringify(actual, (_, value: unknown) =>
              typeof value === "bigint" ? value.toString() : value,
            ),
          ),
          JSON.parse(
            readFileSync(
              path.join(profile, "synthetic-upgrade-evidence.json"),
              "utf8",
            ),
          ),
        );
      }
      session
        .fromPartition("persist:pos-preview")
        .enableNetworkEmulation({ offline: true });
      const errors: string[] = [];
      app.on("web-contents-created", (_event, wc) =>
        wc.on("console-message", (details) => {
          if (details.level === "error") errors.push(details.message);
        }),
      );
      // Simulate a response lost AFTER a real commit, without bypassing authentication.
      const normalRegister = runtime.inventory.register.bind(runtime.inventory);
      runtime.inventory.register = async (request, credential) => {
        const result = await normalRegister(request, credential);
        if (
          !reopened &&
          request.draft.title === "Synthetic uncertain registration" &&
          !result.replayed
        )
          throw new InventoryError("inventory_storage_unavailable");
        return result;
      };
      let detach = () => {};
      const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach(w) {
          const a = attachRateIpc(w, runtime.store, false),
            b = attachInventoryIpc(w, runtime.inventory, false);
          detach = () => {
            a();
            b();
          };
        },
      });
      const wc = window.webContents;
      const evaluate = (script: string) =>
        wc.executeJavaScript(script) as Promise<unknown>;
      async function waitFor(script: string) {
        for (let i = 0; i < 200; i++) {
          if (await evaluate(script)) return;
          await delay(75);
        }
        throw new Error(`inventory_condition_failed:${script}`);
      }
      async function enter(id: string, value: string) {
        await evaluate(
          `(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`,
        );
      }
      async function click(id: string) {
        await evaluate(
          `document.getElementById(${JSON.stringify(id)}).click()`,
        );
      }
      async function navigate(url: string, condition: string) {
        await evaluate(
          `(()=>{const a=document.createElement('a');a.href=${JSON.stringify(url)};a.textContent='test navigation';document.body.append(a);a.click();a.remove();})()`,
        );
        await waitFor(condition);
      }
      async function language(lang: string) {
        await evaluate(
          `document.querySelector('.language-selector button[lang="${lang}"]').click()`,
        );
        await waitFor(`document.documentElement.lang==='${lang}'`);
      }
      async function layouts(page: string) {
        for (const lang of ["en", "my"]) {
          await language(lang);
          await evaluate("document.fonts.ready.then(()=>true)");
          for (const width of [375, 768, 1280]) {
            wc.enableDeviceEmulation({
              screenPosition: "desktop",
              screenSize: { width, height: 1000 },
              viewPosition: { x: 0, y: 0 },
              deviceScaleFactor: 1,
              viewSize: { width, height: 1000 },
              scale: 1,
            });
            await delay(150);
            await evaluate(
              "(()=>{const e=document.querySelector('.inventory-page input[aria-invalid=true]')??document.querySelector('.inventory-page input:not([type=checkbox]):not([disabled])');e?.focus();e?.scrollIntoView({block:'center'});})()",
            );
            assert.equal(
              await evaluate(
                "(()=>{const p=document.querySelector('.inventory-page');return p.scrollWidth<=p.clientWidth&&[...p.querySelectorAll('input:not([type=checkbox]),select,button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth;});})()",
              ),
              true,
              `${page}-${lang}-${width}`,
            );
            mkdirSync(shots, { recursive: true });
            writeFileSync(
              path.join(shots, `${page}-${lang}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
          }
        }
        wc.disableDeviceEmulation();
      }
      assert.equal(window.isVisible(), true);
      assert.equal(
        await evaluate(
          "typeof process==='undefined'&&typeof require==='undefined'&&Object.keys(window.inventory).sort().join(',')==='detail,list,register'",
        ),
        true,
      );
      await navigate(
        "/inventory/new",
        "!!document.querySelector('#inventory-source')",
      );
      if (!reopened) {
        await enter("inventory-source", "EXISTING_STOCK");
        await enter("inventory-title", "Synthetic gross-only stock");
        await click("inventory-gross-known");
        await enter("inventory-gross-grams", "5.0001");
        await click("inventory-reviewed");
        await enter("inventory-passphrase", password);
        await click("inventory-finalize");
        await waitFor("!!document.querySelector('[role=alert]')");
        // Assert application-driven focus/scroll before the layout helper moves focus.
        await waitFor(
          "(()=>{const e=document.activeElement;if(e?.id!=='inventory-gross-grams'||e.matches(':disabled'))return false;const r=e.getBoundingClientRect(),h=document.querySelector('main ion-header')?.getBoundingClientRect().bottom??0;return r.top>=h&&r.bottom<=innerHeight&&e.getAttribute('aria-describedby').includes('inventory-field-error');})()",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM inventory_items")!
            .n,
          0n,
        );
        await layouts("registration-error");
        await language("en");
        await enter("inventory-gross-unit", "traditional");
        await enter("inventory-gross-yway", "11.05");
        await click("inventory-reviewed");
        await enter("inventory-passphrase", password);
        await click("inventory-finalize");
        // No layout-helper focus: the application must select the bad component.
        await waitFor(
          "(()=>{const e=document.activeElement;if(e?.id!=='inventory-gross-yway'||e.matches(':disabled'))return false;const r=e.getBoundingClientRect(),h=document.querySelector('main ion-header')?.getBoundingClientRect().bottom??0;return r.top>=h&&r.bottom<=innerHeight&&e.getAttribute('aria-invalid')==='true'&&e.getAttribute('aria-describedby').includes('inventory-field-error')&&['kyattha','pae'].every(k=>document.getElementById('inventory-gross-'+k).getAttribute('aria-invalid')==='false');})()",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM inventory_items")!
            .n,
          0n,
        );
        await enter("inventory-gross-unit", "gram");
        await enter("inventory-gross-grams", "၅.၀၀၀");
        await click("inventory-reviewed");
        await enter("inventory-passphrase", "incorrect-synthetic-passphrase");
        await click("inventory-finalize");
        await waitFor(
          "!!document.querySelector('[role=alert]')&&!document.querySelector('#inventory-passphrase').disabled",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM inventory_items")!
            .n,
          0n,
        );
        await delay(1100);
        await enter("inventory-passphrase", password);
        await click("inventory-finalize");
        await waitFor(
          "!!document.querySelector('[data-inventory-registered]')",
        );
        await layouts("gross-only-detail");
        assert.equal(
          runtime.inventory.list({ search: "", after: null }).totals
            .missingNetGold,
          1,
        );
        await navigate(
          "/inventory/new",
          "!!document.querySelector('#inventory-source')",
        );
        await enter("inventory-source", "NEW_INTAKE");
        await enter("inventory-title", "Synthetic net-only stock");
        await click("inventory-netGold-known");
        await enter("inventory-netGold-unit", "traditional");
        await enter("inventory-netGold-pae", "1");
        await enter("inventory-netGold-yway", "3");
        await enter("inventory-workshopCostMmk", "0");
        await enter("inventory-makingYway", "3.25");
        await enter("inventory-profitYway", "1.2");
        await click("inventory-reviewed");
        await enter("inventory-passphrase", password);
        await delay(1100);
        await click("inventory-finalize");
        await waitFor(
          "!!document.querySelector('[data-inventory-registered]')",
        );
        await evaluate(
          "document.querySelector('.inventory-page details').open=true",
        );
        await layouts("net-only-detail");
        await navigate(
          "/inventory",
          "!!document.querySelector('[data-inventory-totals]')",
        );
        await layouts("list");
        assert.equal(
          runtime.inventory.list({ search: "", after: null }).items.length,
          2,
        );
        await navigate(
          "/inventory/new",
          "!!document.querySelector('#inventory-source')",
        );
        await enter("inventory-source", "EXISTING_STOCK");
        await enter("inventory-title", "Synthetic uncertain registration");
        await click("inventory-reviewed");
        await enter("inventory-passphrase", password);
        await delay(1100);
        await click("inventory-finalize");
        await waitFor(
          "!!document.querySelector('[role=status]')&&document.querySelector('#inventory-source').closest('fieldset').disabled&&!document.querySelector('#inventory-passphrase').disabled",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM inventory_items")!
            .n,
          3n,
        );
        // Wrong credentials cannot resolve a committed-but-uncertain operation.
        await delay(1100);
        await enter("inventory-passphrase", "incorrect-synthetic-passphrase");
        await click("inventory-finalize");
        await waitFor(
          "!document.querySelector('#inventory-passphrase').disabled&&!!document.querySelector('[role=alert]')",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('#inventory-source').closest('fieldset').disabled",
          ),
          true,
        );
        await language("my");
      } else {
        await waitFor(
          "document.documentElement.lang==='my'&&document.querySelector('#inventory-title').value==='Synthetic uncertain registration'",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('#inventory-source').closest('fieldset').disabled",
          ),
          true,
        );
        await enter("inventory-passphrase", password);
        await click("inventory-finalize");
        await waitFor(
          "!!document.querySelector('[data-inventory-registered]')",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM inventory_items")!
            .n,
          3n,
        );
        assert.equal(
          runtime.connection.get(
            "SELECT count(*) AS n FROM inventory_registration_history",
          )!.n,
          3n,
        );
        await language("en");
        await navigate(
          "/inventory",
          "!!document.querySelector('[data-inventory-totals]')",
        );
        await enter("inventory-search", "net-only");
        await evaluate(
          "document.querySelector('.inventory-search button').click()",
        );
        await waitFor(
          "document.querySelectorAll('.inventory-list li').length===1",
        );
        const item = runtime.inventory.list({ search: "net-only", after: null })
          .items[0]!;
        assert.deepEqual(item.measurements.netGold!.conversion.exactValue, {
          numerator: "7184903",
          denominator: "5120000",
        });
        assert.equal(item.workshopCostMmk!.numerator, "0");
        assert.equal(item.measurements.gross, null);
        assert.equal(runtime.inventory.detail(item.id).history.length, 1);
        await navigate("/sales", "!!document.querySelector('#physicalYway')");
        await enter("physicalPae", "1");
        await enter("physicalYway", "3");
        await enter("workshopMakingYway", "3");
        await enter("shopProfitYway", "1");
        await evaluate(
          "document.querySelector('.jewelry-preview-submit').click()",
        );
        await waitFor("!!document.querySelector('.preview-price-row dd')");
        assert.equal(
          await evaluate(
            "document.querySelector('.preview-price-row dd').textContent",
          ),
          "937,500 MMK",
        );
        assert.equal(
          runtime.store
            .read()
            .rates.find(
              (rate) =>
                rate.purityGradeId === "15-pae" && rate.purpose === "SHOP_SELL",
            )!.current!.quote.mmkPerKyattha.numerator,
          "8000000",
        );
      }
      assert.deepEqual(errors, []);
      console.log(
        `Inventory capability smoke passed (${reopened ? "reopened" : "initial"}): ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite: runtime.connection.get("SELECT sqlite_version() AS version")?.version, platform: process.platform, arch: process.arch })}; offline actual UI/IPC, owner denial/save, optional exact evidence, atomic retry recovery, migration compatibility, rates and restart persistence.`,
      );
      detach();
      window.destroy();
      code = 0;
    } finally {
      runtime.connection.close();
    }
  } catch (error) {
    console.error(
      error instanceof Error &&
        error.message.startsWith("inventory_condition_failed:")
        ? error.message
        : "Inventory smoke failed; inspect synthetic evidence.",
    );
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}
void run();
