// Test-only entry. Synthetic credentials and isolated profiles never reach normal main.ts.
import assert from "node:assert/strict";
import { app, session } from "electron";
import { fileURLToPath } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchDesktop } from "./host.js";
import { enrollRateOwner, openRateRuntime } from "./rates/runtime.js";
import { attachRateIpc } from "./rates/ipc.js";

const profile =
  process.argv[process.argv.indexOf("--rate-test-profile") + 1] ?? "";
const shots = process.argv[process.argv.indexOf("--rate-test-shots") + 1] ?? "";
const reopened = process.argv.includes("--reopened");
if (!profile || !path.isAbsolute(profile) || !shots)
  throw new Error("Missing isolated test paths");
app.setPath("userData", profile);
async function run() {
  const timeout = setTimeout(() => app.exit(1), 90_000);
  let code = 1;
  try {
    await app.whenReady();
    const password = "synthetic-native-rate-smoke-passphrase";
    if (!reopened) await enrollRateOwner(profile, password);
    const runtime = openRateRuntime(profile);
    try {
      session
        .fromPartition("persist:pos-preview")
        .enableNetworkEmulation({ offline: true });
      const errors: string[] = [];
      app.on("web-contents-created", (_event, wc) =>
        wc.on("console-message", (details) => {
          if (details.level === "error") errors.push(details.message);
        }),
      );
      let detach = () => {};
      const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach: (w) => {
          detach = attachRateIpc(w, runtime.store, false);
        },
      });
      const wc = window.webContents;
      const evaluate = (script: string) =>
        wc.executeJavaScript(script) as Promise<unknown>;
      async function waitFor(script: string) {
        for (let i = 0; i < 150; i++) {
          if (await evaluate(script)) return;
          await delay(100);
        }
        throw new Error("Rate UI condition timed out");
      }
      async function enter(id: string, value: string) {
        await evaluate(
          `(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
        );
      }
      async function route(value: string) {
        await evaluate(`document.querySelector('a[href="${value}"]').click()`);
        await waitFor(
          value === "/rates"
            ? "!!document.querySelector('.rate-card')"
            : "!!document.querySelector('#physicalYway')",
        );
      }
      async function language(value: string) {
        await evaluate(
          `document.querySelector('.language-selector button[lang="${value}"]').click()`,
        );
        await waitFor(`document.documentElement.lang==='${value}'`);
      }
      async function publish(purity: string, purpose: string, amount: string) {
        const key = `${purity}-${purpose}`;
        await enter(`${key}-amount`, amount);
        await enter(`${key}-passphrase`, password);
        await evaluate(
          `document.querySelector('[data-rate-slot="${key}"] input[type=checkbox]').click()`,
        );
        await evaluate(
          `document.querySelector('[data-rate-slot="${key}"] button[type=submit]').click()`,
        );
        await waitFor(
          `document.getElementById('${key}-amount').disabled===false&&document.querySelector('[data-rate-slot="${key}"] .rate-valid')!==null`,
        );
        await delay(1100); // Actual persisted throttle; test does not disable it.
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
              "document.querySelector('.page-container input')?.focus()",
            );
            assert.equal(
              await evaluate(
                "(()=>{const p=document.querySelector('.page-container');return p.scrollWidth<=p.clientWidth&&[...p.querySelectorAll('input:not([type=checkbox]),select,button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth;});})()",
              ),
              true,
              `${page} ${lang} ${width}`,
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
      assert.equal(window.isMinimized(), false);
      assert.equal(
        await evaluate(
          "typeof window.require==='undefined'&&typeof process==='undefined'&&Object.keys(window.goldRates).sort().join(',')==='history,onChanged,read,write'",
        ),
        true,
      );
      await route("/rates");
      if (!reopened) {
        await publish("15-pae", "SHOP_BUY", "7700000");
        await publish("15-pae", "SHOP_SELL", "8000000");
        await publish("16-pae", "SHOP_BUY", "8300000");
        await publish("16-pae", "SHOP_SELL", "9000000");
        await enter("15-pae-SHOP_BUY-passphrase", password);
        await evaluate(
          "document.querySelector('[data-rate-slot=\"15-pae-SHOP_BUY\"] input[type=checkbox]').click()",
        );
        await evaluate(
          "document.querySelector('[data-rate-slot=\"15-pae-SHOP_BUY\"] .rate-actions button[type=button]').click()",
        );
        await waitFor(
          "document.getElementById('15-pae-SHOP_BUY-passphrase').disabled===false&&document.querySelector('[data-rate-slot=\"15-pae-SHOP_BUY\"] [role=status]')!==null",
        );
        assert.equal(
          runtime.store.history({
            purityGradeId: "15-pae",
            purpose: "SHOP_BUY",
          })[0]!.confirmations.length,
          2,
        );
        await layouts("rates");
      } else {
        assert.equal(
          runtime.store.read().rates.every((r) => r.valid),
          true,
        );
        assert.equal(
          runtime.store.history({
            purityGradeId: "15-pae",
            purpose: "SHOP_SELL",
          }).length,
          2,
        );
        // The persisted verifier must authenticate a fresh action after process exit.
        await enter("15-pae-SHOP_SELL-passphrase", password);
        await evaluate(
          "document.querySelector('[data-rate-slot=\"15-pae-SHOP_SELL\"] input[type=checkbox]').click()",
        );
        await evaluate(
          "document.querySelector('[data-rate-slot=\"15-pae-SHOP_SELL\"] .rate-actions button[type=button]').click()",
        );
        await waitFor(
          "document.getElementById('15-pae-SHOP_SELL-passphrase').disabled===false&&document.querySelector('[data-rate-slot=\"15-pae-SHOP_SELL\"] [role=status]')!==null",
        );
        assert.equal(
          runtime.store.history({
            purityGradeId: "15-pae",
            purpose: "SHOP_SELL",
          })[0]!.confirmations.length,
          2,
        );
      }
      await route("/sales");
      for (const [id, value] of Object.entries({
        physicalPae: "1",
        physicalYway: "3",
        workshopMakingYway: "3",
        shopProfitYway: "1",
      }))
        await enter(id, value);
      async function price(expected: string) {
        await evaluate(
          "document.querySelector('.jewelry-preview-submit').click()",
        );
        await waitFor("!!document.querySelector('.preview-price-row dd')");
        assert.equal(
          await evaluate(
            "document.querySelector('.preview-price-row dd').textContent",
          ),
          `${expected} MMK`,
        );
      }
      await price(reopened ? "996,093.75" : "937,500");
      assert.equal(
        await evaluate(
          "document.getElementById('shopSellRateMmkPerKyattha').readOnly",
        ),
        true,
      );
      if (!reopened) {
        await layouts("preview");
        await language("en");
        // A real service commit while this unsaved preview is open must invalidate it.
        const board = runtime.store.read(),
          entry = board.rates.find(
            (r) => r.purityGradeId === "15-pae" && r.purpose === "SHOP_SELL",
          )!;
        const request = {
          operation: "publish_shop_rate" as const,
          retryId: "synthetic-native-replacement",
          purityGradeId: "15-pae" as const,
          purpose: "SHOP_SELL" as const,
          expectedCurrent: entry.current,
          confirmDate: board.rateDate,
          confirm: true as const,
          amountText: "8500000",
        };
        const denied = await evaluate(
          `window.goldRates.write(${JSON.stringify(request)},'incorrect-test-only-passphrase')`,
        );
        assert.deepEqual(denied, { ok: false, error: "authorization_denied" });
        await delay(1100);
        const outcome = await evaluate(
          `window.goldRates.write(${JSON.stringify(request)},${JSON.stringify(password)})`,
        );
        assert.equal((outcome as { ok: boolean }).ok, true);
        await waitFor("!document.querySelector('.preview-results')");
        await price("996,093.75");
        await delay(1100);
        const retry = await evaluate(
          `window.goldRates.write(${JSON.stringify(request)},${JSON.stringify(password)})`,
        );
        assert.equal(
          (retry as { value: { replayed: boolean } }).value.replayed,
          true,
        );
      }
      await language("my");
      await evaluate("document.documentElement.dataset.rateReloadProbe='old'");
      const loaded = new Promise<void>((resolve) =>
        wc.once("did-finish-load", () => resolve()),
      );
      window.focus();
      wc.focus();
      wc.sendInputEvent({
        type: "keyDown",
        keyCode: "R",
        modifiers: ["control"],
      });
      wc.sendInputEvent({
        type: "keyUp",
        keyCode: "R",
        modifiers: ["control"],
      });
      await loaded;
      await waitFor(
        "document.documentElement.lang==='my'&&!!document.querySelector('#physicalYway')",
      );
      assert.equal(
        await evaluate(
          "location.pathname==='/sales'&&!document.documentElement.dataset.rateReloadProbe",
        ),
        true,
      );
      assert.equal(
        await evaluate("document.getElementById('physicalYway').value"),
        "0",
      );
      assert.equal(
        await evaluate(
          "document.getElementById('shopSellRateMmkPerKyattha').value",
        ),
        "8,500,000",
      );
      window.minimize();
      assert.equal(window.isMinimized(), true);
      window.restore();
      await delay(200);
      assert.equal(window.isVisible(), true);
      assert.equal(window.isMinimized(), false);
      assert.deepEqual(errors, []);
      console.log(
        `Rate capability smoke passed (${reopened ? "reopened" : "initial"}): ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite: runtime.connection.get("SELECT sqlite_version() AS version")?.version, platform: process.platform, architecture: process.arch })}; renderer offline, owner verification, durable exact rates, preview refresh, Ctrl+R and bilingual layouts.`,
      );
      detach();
      window.destroy();
      code = 0;
    } finally {
      runtime.connection.close();
    }
  } catch {
    console.error(
      "Rate capability smoke failed; inspect the isolated test run.",
    );
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}
void run();
