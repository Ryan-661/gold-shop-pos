// Test-only integrated entry; never loads a normal profile or real customer data.
import assert from "node:assert/strict";
import { app, session } from "electron";
import path from "node:path";
import { tmpdir } from "node:os";
import { writeFileSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { launchDesktop } from "./host.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { GoldRateStore } from "./rates/store.js";
import { InventoryStore } from "./inventory/store.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { openRateRuntime } from "./rates/runtime.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { savedVoucherWindow } from "./sales/printing.js";
import { SaleError } from "../src/core/gold/jewelryCheckout.js";
function argument(name: string) {
  const i = process.argv.indexOf(name);
  return i < 0 ? "" : (process.argv[i + 1] ?? "");
}
const profile = path.resolve(argument("--sale-test-profile")),
  shots = path.resolve(argument("--sale-test-shots")),
  reopened = process.argv.includes("--reopened"),
  pendingRestart = process.argv.includes("--pending-restart"),
  restored = reopened || pendingRestart;
if (
  !argument("--sale-test-profile") ||
  !argument("--sale-test-shots") ||
  path.dirname(profile) !== path.resolve(tmpdir()) ||
  !path.basename(profile).startsWith("pos-sale-smoke-") ||
  path.dirname(shots) !== path.resolve(tmpdir()) ||
  !path.basename(shots).startsWith("pos-sale-layouts-")
)
  throw new Error("invalid_isolated_test_paths");
app.setPath("userData", profile);
async function run() {
  let code = 1,
    stage = "startup";
  const timeout = setTimeout(() => {
    console.error(`Sale smoke timeout:${stage}`);
    app.exit(1);
  }, 120000);
  try {
    await app.whenReady();
    const password = "synthetic-native-sale-owner-passphrase";
    if (!restored) {
      stage = "upgrade-fixture";
      const db = new SqliteConnection(path.join(profile, "rates-v1.sqlite"));
      try {
        const rates = new GoldRateStore(
          db,
          undefined,
          APP_MIGRATIONS.slice(0, 2),
        );
        await rates.enrollOwner(password);
        await rates.write(
          {
            operation: "publish_shop_rate",
            retryId: randomUUID(),
            purityGradeId: "15-pae",
            purpose: "SHOP_SELL",
            amountText: "8000000",
            confirm: true,
            confirmDate: rates.read().rateDate,
            expectedCurrent: null,
          },
          password,
        );
        await delay(1100);
        const inventory = new InventoryStore(db, rates.owner);
        for (const title of [
          "Synthetic combined ring",
          "Synthetic separate ring",
          "Synthetic unknown net",
        ]) {
          await inventory.register(
            {
              operation: "register_inventory",
              retryId: randomUUID(),
              draft: {
                source: "EXISTING_STOCK",
                title,
                purityId: "15-pae",
                location: null,
                supplierNote: "synthetic private supplier",
                note: null,
                measurements: {
                  gross: null,
                  stone: null,
                  netGold: title.includes("unknown")
                    ? null
                    : {
                        unit: "traditional",
                        components: { kyattha: "0", pae: "1", yway: "3" },
                      },
                },
                workshopCostMmk: null,
                makingYway: null,
                profitYway: null,
              },
            },
            password,
          );
          await delay(1100);
        }
        const evidence = {
          migrations: db.all("SELECT * FROM _pos_migrations"),
          items: db.all("SELECT * FROM inventory_items"),
          rates: db.all("SELECT * FROM rate_publications"),
          identity: db.get("SELECT * FROM rate_identity"),
        };
        writeFileSync(
          path.join(profile, "synthetic-upgrade.json"),
          JSON.stringify(evidence, (_, v: unknown) =>
            typeof v === "bigint" ? v.toString() : v,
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
    const runtime = openRateRuntime(profile, true);
    try {
      if (!restored) {
        const evidence = {
          migrations: runtime.connection.all(
            "SELECT * FROM _pos_migrations WHERE version<=2",
          ),
          items: runtime.connection.all("SELECT * FROM inventory_items"),
          rates: runtime.connection.all("SELECT * FROM rate_publications"),
          identity: runtime.connection.get("SELECT * FROM rate_identity"),
        };
        assert.deepEqual(
          JSON.parse(
            JSON.stringify(evidence, (_, v: unknown) =>
              typeof v === "bigint" ? v.toString() : v,
            ),
          ),
          JSON.parse(
            readFileSync(path.join(profile, "synthetic-upgrade.json"), "utf8"),
          ),
        );
      }
      session
        .fromPartition("persist:pos-preview")
        .enableNetworkEmulation({ offline: true });
      const normal = runtime.sales.finalize.bind(runtime.sales);
      let lost = pendingRestart;
      runtime.sales.finalize = async (envelope, credential) => {
        // Simulate shutdown after durable renderer pending storage, before any first commit.
        if (!restored && credential === password)
          throw new SaleError("sale_storage_unavailable");
        const result = await normal(envelope, credential);
        if (lost && !result.replayed) {
          lost = false;
          throw new SaleError("sale_storage_unavailable");
        }
        return result;
      };
      let detach = () => {};
      let printCalls = 0;
      const errors: string[] = [];
      const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach: (window) => {
          const rates = attachRateIpc(window, runtime.store, false),
            inventory = attachInventoryIpc(window, runtime.inventory, false),
            sales = attachSaleIpc(
              window,
              runtime.sales,
              false,
              async (sale, language) => {
                printCalls++;
                const voucher = await savedVoucherWindow(sale, language);
                try {
                  assert.equal(
                    await voucher.webContents.executeJavaScript(
                      "document.querySelectorAll('script').length",
                    ),
                    0,
                  );
                  assert.equal(
                    await voucher.webContents.executeJavaScript(
                      "document.body.textContent.includes('synthetic private supplier')",
                    ),
                    false,
                  );
                  const pdf = await voucher.webContents.printToPDF({
                    pageSize: "A5",
                    printBackground: true,
                  });
                  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
                  writeFileSync(
                    path.join(shots, `voucher-${language}.pdf`),
                    pdf,
                  );
                  writeFileSync(
                    path.join(shots, `voucher-${language}.png`),
                    (await voucher.webContents.capturePage()).toPNG(),
                  );
                } finally {
                  voucher.destroy();
                }
                return false; // Deliberate cancellation result, not a physical print-dialog claim.
              },
            );
          detach = () => {
            sales();
            inventory();
            rates();
          };
        },
      });
      const wc = window.webContents;
      wc.on("console-message", (details) => {
        if (details.level === "error") errors.push(details.message);
      });
      const evaluate = (script: string) => wc.executeJavaScript(script, true);
      async function wait(script: string) {
        for (let i = 0; i < 150; i++) {
          if (await evaluate(script)) return;
          await delay(75);
        }
        throw new Error("sale_smoke_condition_failed");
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
          `(()=>{const a=document.createElement('a');a.href=${JSON.stringify(url)};document.body.append(a);a.click();a.remove();})()`,
        );
        await wait(condition);
      }
      async function language(lang: string) {
        await evaluate(
          `document.querySelector('.language-selector button[lang="${lang}"]').click()`,
        );
        await wait(`document.documentElement.lang==='${lang}'`);
      }
      async function layouts(name: string) {
        for (const lang of ["en", "my"]) {
          await language(lang);
          await evaluate("document.fonts.ready.then(()=>true)");
          for (const width of [375, 768, 1280]) {
            wc.enableDeviceEmulation({
              screenPosition: "desktop",
              screenSize: { width, height: 1000 },
              viewPosition: { x: 0, y: 0 },
              viewSize: { width, height: 1000 },
              deviceScaleFactor: 1,
              scale: 1,
            });
            await delay(150);
            await evaluate(
              "(()=>{const e=document.querySelector('.checkout-page input:not(:disabled)');e?.focus();e?.scrollIntoView({block:'center'});})()",
            );
            assert.equal(
              await evaluate(
                "(()=>{const p=document.querySelector('.checkout-page');return p.scrollWidth<=p.clientWidth&&[...p.querySelectorAll('input:not([type=checkbox]),select,button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth;});})()",
              ),
              true,
            );
            writeFileSync(
              path.join(shots, `${name}-${lang}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
          }
        }
        wc.disableDeviceEmulation();
      }
      stage = "checkout-ui";
      await navigate("/checkout", "!!document.getElementById('sale-item')");
      const before = runtime.connection.get(
        "SELECT count(*) AS n FROM jewelry_sales",
      )!.n;
      if (!restored) {
        const item = runtime.inventory.list({
          search: "Synthetic combined",
          after: null,
        }).items[0]!;
        stage = "stock-options";
        await wait(
          "[...document.querySelectorAll('#sale-item option')].some(o=>o.textContent.includes('Synthetic unknown net')&&o.disabled)",
        );
        stage = "review";
        await enter("sale-item", item.id);
        await enter("sale-combined", "၄");
        await enter("sale-name", "စမ်းသပ် ဝယ်သူ");
        await enter("sale-address", "စမ်းသပ် ရွာ");
        await click("sale-calculate");
        await wait("!!document.querySelector('[data-sale-review]')");
        assert.equal(
          await evaluate(
            "document.querySelector('[data-sale-value=goldMmk]').textContent",
          ),
          "937,500",
        );
        await enter("sale-cash", "500000");
        await enter("sale-tender", "600000");
        await enter("sale-mmqr", "300000");
        await enter("sale-bank", "137500");
        await enter("sale-provider", "KBZPay / Wave");
        await click("sale-electronicReceived");
        stage = "checkout-layouts";
        await layouts("checkout");
        await language("en");
        stage = "fractional-payment-rejection";
        await enter("sale-cash", "499999.5");
        await enter("sale-mmqr", "300000.25");
        await enter("sale-bank", "137500.25");
        await click("sale-reviewed");
        await enter("sale-passphrase", password);
        await click("sale-finalize");
        await wait(
          "!!document.querySelector('[role=alert]')&&!document.getElementById('sale-passphrase').disabled",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          0n,
        );
        assert.equal(
          await evaluate(
            "localStorage.getItem('pos-jewelry-sale-pending-v1')===null",
          ),
          true,
        );
        await enter("sale-cash", "500000");
        await enter("sale-mmqr", "300000");
        await enter("sale-bank", "137500");
        await click("sale-reviewed");
        await enter("sale-passphrase", "incorrect-synthetic-passphrase");
        await click("sale-finalize");
        await wait(
          "!!document.querySelector('[role=alert]')&&!document.getElementById('sale-name').matches(':disabled')",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          0n,
        );
        await delay(1100);
        await click("sale-reviewed");
        await enter("sale-passphrase", password);
        await click("sale-finalize");
        await wait(
          "!!document.querySelector('[role=alert]')&&document.getElementById('sale-name').matches(':disabled')",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          0n,
        );
        assert.equal(
          runtime.connection.get(
            "SELECT next_counter FROM jewelry_sale_sequence",
          )!.next_counter,
          "1",
        );
      } else if (pendingRestart) {
        stage = "pending-recovery";
        assert.equal(before, 0n);
        assert.equal(
          await evaluate("document.getElementById('sale-name').value"),
          "",
        );
        await enter("sale-passphrase", "incorrect-synthetic-passphrase");
        await click("sale-recover");
        await wait(
          "!!document.querySelector('[role=alert]')&&!document.getElementById('sale-passphrase').disabled",
        );
        assert.equal(
          await evaluate("document.getElementById('sale-finalize').disabled"),
          true,
        );
        await delay(1100);
        await enter("sale-passphrase", password);
        await click("sale-recover");
        await wait("!!document.getElementById('sale-recovery-reviewed')");
        assert.equal(
          await evaluate("document.getElementById('sale-name').value"),
          "စမ်းသပ် ဝယ်သူ",
        );
        assert.equal(
          await evaluate("document.getElementById('sale-address').value"),
          "စမ်းသပ် ရွာ",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('[data-sale-value=payable]').textContent",
          ),
          "937,500",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('[data-sale-change]').textContent.includes('100,000')",
          ),
          true,
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          0n,
        );
        assert.equal(
          runtime.connection.get(
            "SELECT next_counter FROM jewelry_sale_sequence",
          )!.next_counter,
          "1",
        );
        await layouts("recovered-checkout");
        await language("en");
        await click("sale-recovery-reviewed");
        await delay(1100);
        await enter("sale-passphrase", password);
        await click("sale-finalize");
        await wait(
          "!!document.querySelector('[role=alert]')&&document.getElementById('sale-name').matches(':disabled')",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          1n,
        );
        assert.equal(
          runtime.connection.get(
            "SELECT next_counter FROM jewelry_sale_sequence",
          )!.next_counter,
          "2",
        );
        assert.equal(
          await evaluate(
            "localStorage.getItem('pos-jewelry-sale-pending-v1').includes('စမ်းသပ်')",
          ),
          false,
        );
        assert.equal(
          runtime.inventory.list({ search: "", after: null }).items.length,
          2,
        );
        await delay(1100);
        const board = runtime.store.read();
        await runtime.store.write(
          {
            operation: "publish_shop_rate",
            retryId: randomUUID(),
            purityGradeId: "15-pae",
            purpose: "SHOP_SELL",
            amountText: "8500000",
            confirm: true,
            confirmDate: board.rateDate,
            expectedCurrent: board.rates.find(
              (r) => r.purityGradeId === "15-pae" && r.purpose === "SHOP_SELL",
            )!.current,
          },
          password,
        );
      } else {
        assert.equal(before, 1n);
        assert.equal(
          await evaluate(
            "document.getElementById('sale-name').matches(':disabled')",
          ),
          true,
        );
        await enter("sale-passphrase", "incorrect-synthetic-passphrase");
        await click("sale-recover");
        await wait(
          "!!document.querySelector('[role=alert]')&&!document.getElementById('sale-passphrase').disabled",
        );
        assert.equal(
          await evaluate(
            "document.getElementById('sale-name').matches(':disabled')",
          ),
          true,
        );
        await delay(1100);
        await enter("sale-passphrase", password);
        await click("sale-recover");
        await wait("!!document.querySelector('[data-sale-saved]')");
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          1n,
        );
        assert.equal(
          await evaluate(
            "document.querySelector('[data-sale-voucher]').textContent.includes('937,500')",
          ),
          true,
        );
        assert.equal(
          await evaluate(
            "localStorage.getItem('pos-jewelry-sale-pending-v1')===null",
          ),
          true,
        );
        await layouts("saved-voucher");
        stage = "print-layout";
        for (const lang of ["en", "my"]) {
          await language(lang);
          await delay(1100);
          await enter("sale-print-passphrase", password);
          stage = `print-enter-${lang}`;
          window.focus();
          await evaluate(
            "document.getElementById('sale-print-passphrase').focus()",
          );
          await wait(
            "document.hasFocus() && !document.getElementById('sale-print').disabled",
          );
          wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
          wc.sendInputEvent({ type: "char", keyCode: "\r" });
          wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
          await wait(
            "!document.getElementById('sale-print-passphrase').disabled&&document.getElementById('sale-print-passphrase').value===''",
          );
        }
        assert.equal(printCalls, 2);
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          1n,
        );
        stage = "history";
        await navigate(
          "/sale-history",
          "!!document.getElementById('sale-history-passphrase')",
        );
        assert.equal(
          await evaluate("document.body.textContent.includes('စမ်းသပ် ဝယ်သူ')"),
          false,
        );
        await delay(1100);
        await enter("sale-history-passphrase", password);
        await click("sale-history-load");
        await wait("document.body.textContent.includes('SALE-000001')");
        await layouts("history");
        stage = "separate-review";
        await navigate("/checkout", "!!document.getElementById('sale-item')");
        await wait(
          "[...document.querySelectorAll('#sale-item option')].some(o=>o.textContent.includes('Synthetic separate ring'))",
        );
        const second = runtime.inventory.list({
          search: "Synthetic separate ring",
          after: null,
        }).items[0]!;
        await enter("sale-item", second.id);
        await enter("sale-mode", "separate");
        await enter("sale-making", "၃");
        await enter("sale-profit", "၁");
        await click("sale-calculate");
        await wait("!!document.querySelector('[data-sale-review]')");
        assert.equal(
          await evaluate(
            "document.querySelector('[data-sale-value=goldMmk]').textContent",
          ),
          "996,093.75",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('[data-sale-value=payable]').textContent",
          ),
          "996,100",
        );
        assert.equal(
          runtime.connection.get("SELECT count(*) AS n FROM jewelry_sales")!.n,
          1n,
        );
      }
      assert.deepEqual(errors, []);
      detach();
      window.destroy();
      console.log(
        `Jewelry sale smoke passed (${reopened ? "reopened" : pendingRestart ? "pending-restart" : "initial"}): ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite: runtime.connection.get("SELECT sqlite_version() AS version")!.version, platform: process.platform, arch: process.arch })}; actual isolated UI/preload/IPC/SQLite, DPAPI, authenticated precommit and committed recovery, exact checkout, atomic stock/numbering, private history and saved A5 PDF/cancel result.`,
      );
      code = 0;
    } finally {
      runtime.connection.close();
    }
  } catch {
    console.error(
      `Jewelry sale smoke failed:${stage}; inspect synthetic evidence.`,
    );
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}
void run();
