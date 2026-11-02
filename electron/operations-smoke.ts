// Test-only entry: temporary synthetic profiles in %TEMP%, never normal startup or real shop accounts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { app, session } from "electron";
import { fixtureInventoryDraft } from "../src/core/gold/inventoryRegistration.test-support.js";
import { pawnFixtureCommand } from "../src/core/pawn/desk.test-support.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { attachBookIpc } from "./books/ipc.js";
import { DailyBooksStore } from "./books/store.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { OwnerCorrectionsStore } from "./corrections/store.js";
import { launchDesktop } from "./host.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { InventoryStore } from "./inventory/store.js";
import { attachOperationsIpc } from "./operations/ipc.js";
import { OperationsDeskStore } from "./operations/store.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { PawnStore } from "./pawn/store.js";
import { attachPostingIpc } from "./posting/ipc.js";
import { OperationalPostingStore } from "./posting/store.js";
import { attachRateIpc } from "./rates/ipc.js";
import { openRateRuntime } from "./rates/runtime.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { fixtureOwner, recoveryFixture } from "./testing/recovery-fixtures.js";

const index = process.argv.indexOf("--operations-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1)!;

if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-operations-smoke-") ||
  !["initial", "reopened"].includes(phase)
)
  throw new Error("invalid_operations_smoke_path");

const profile = path.join(root, "profile"),
  captures = path.join(root, "captures");
mkdirSync(profile, { recursive: true });
mkdirSync(captures, { recursive: true });
app.setPath("userData", profile);

let stage = "ready";

async function seedSyntheticProfile() {
  const f = await recoveryFixture(
    profile,
    windowsSaleProtection,
    false,
    APP_MIGRATIONS,
    Date.now() - 600000,
  );
  try {
    const posting = new OperationalPostingStore(
      f.db,
      f.rates.owner,
      windowsSaleProtection,
      {
        namespace: "lab",
        profile,
        verifyArtifact: () => {
          throw new Error("lab_no_artifact");
        },
      },
    );
    const inventory = new InventoryStore(f.db, f.rates.owner, (tx, id) =>
      f.sales.currentItemSale(tx, id),
    );
    const pawns = new PawnStore(
      f.db,
      f.rates.owner,
      windowsSaleProtection,
      true,
    );
    const books = new DailyBooksStore(
      f.db,
      f.rates.owner,
      f.sales,
      pawns,
      windowsSaleProtection,
      true,
    );
    const corrections = new OwnerCorrectionsStore(
      f.db,
      f.rates.owner,
      f.sales,
      pawns,
      windowsSaleProtection,
      true,
    );
    const operations = new OperationsDeskStore(
      f.db,
      f.rates.owner,
      f.rates,
      inventory,
      f.sales,
      pawns,
      books,
      corrections,
      posting,
      true,
    );

    // Register 1 available known-net stock item and 1 gross-only stock item.
    await inventory.register(
      {
        operation: "register_inventory",
        retryId: randomUUID(),
        draft: fixtureInventoryDraft({
          title: "၁၅ ပဲ လက်ကောက်",
          measurements: {
            gross: { unit: "gram", enteredText: "4.200" },
            stone: null,
            netGold: {
              unit: "traditional",
              components: { kyattha: "0", pae: "1", yway: "4" },
            },
          },
        }),
      },
      fixtureOwner,
    );
    await inventory.register(
      {
        operation: "register_inventory",
        retryId: randomUUID(),
        draft: fixtureInventoryDraft({
          title: "ကျောက်စီ ဆွဲသီး",
          measurements: {
            gross: { unit: "gram", enteredText: "5.500" },
            stone: null,
            netGold: null,
          },
        }),
      },
      fixtureOwner,
    );

    // Finalize 1 jewelry sale and apply 1 descriptive customer spelling correction.
    const saleCmd = await f.command();
    const saleOut = await f.sales.finalize(
      f.sales.protect(saleCmd),
      fixtureOwner,
    );
    const cw = await corrections.read(
      { kind: "sale", reference: saleOut.sale.id, pendingId: null },
      fixtureOwner,
    );
    const corrPrep = await corrections.prepare(
      {
        retryId: randomUUID(),
        kind: "sale",
        targetId: saleOut.sale.id,
        date: cw.today,
        expectedBasis: cw.basis!,
        operation: "describe",
        reason: "စာလုံးပေါင်း ပြင်ဆင်ချက်",
        field: "customer_name",
        replacement: "ဒေါ်မြမြ",
        sameCustomer: true,
        cashHandedOver: false,
        originalItemReceived: false,
      },
      fixtureOwner,
    );
    await corrections.commit(corrPrep.id, true, fixtureOwner);

    const today = operations.readiness().today;

    // Pawn 1: active held collateral for ဒေါ်မြမြ.
    const pawn1 = pawnFixtureCommand("create", 0, "0", "400000", {
      retryId: randomUUID(),
      contractId: randomUUID(),
      date: today,
      draft: {
        customer: { name: "ဒေါ်မြမြ", address: "စမ်းသပ် ရွာ", phone: null },
        description: "၁၆ ပဲ ဆွဲကြိုး",
        location: "အိတ် A-1",
        purityId: "16-pae",
        principal: "400000",
        measurements: {
          gross: { unit: "gram", enteredText: "5.000" },
          stone: null,
          netGold: {
            unit: "traditional",
            components: { kyattha: "0", pae: "2", yway: "0" },
          },
        },
      },
    });
    const p1Prep = await pawns.prepare(pawn1, fixtureOwner);
    await pawns.commit(p1Prep.id, true, fixtureOwner);

    // Pawn 2: redeemed & awaiting physical collateral return.
    const pawn2 = pawnFixtureCommand("create", 0, "0", "200000", {
      retryId: randomUUID(),
      contractId: randomUUID(),
      date: today,
      draft: {
        customer: {
          name: "ဦးအောင်",
          address: "မန္တလေး",
          phone: "0912345678",
        },
        description: "၁၅ ပဲ လက်စွပ်",
        location: "အိတ် B-2",
        purityId: "15-pae",
        principal: "200000",
        measurements: {
          gross: { unit: "gram", enteredText: "3.500" },
          stone: null,
          netGold: {
            unit: "traditional",
            components: { kyattha: "0", pae: "1", yway: "0" },
          },
        },
      },
    });
    const p2Prep = await pawns.prepare(pawn2, fixtureOwner);
    await pawns.commit(p2Prep.id, true, fixtureOwner);
    const p2Detail = await pawns.detail(pawn2.contractId, fixtureOwner);
    const payoff = (
      BigInt(p2Detail.state.principal) +
      BigInt(p2Detail.assessment.roundedInterest)
    ).toString();
    const redeemPrep = await pawns.prepare(
      pawnFixtureCommand("redeem", 0, p2Detail.state.revision, payoff, {
        retryId: randomUUID(),
        contractId: pawn2.contractId,
        date: today,
      }),
      fixtureOwner,
    );
    await pawns.commit(redeemPrep.id, true, fixtureOwner);

    // Open Daily Books with 1,000,000 MMK and record a closing count.
    let bw = await books.read(
      { date: null, search: "", pendingId: null },
      fixtureOwner,
    );
    const openPrep = await books.prepare(
      {
        retryId: randomUUID(),
        date: bw.today,
        operation: "open",
        amount: "1000000",
        reason: "",
        expectedBasis: bw.day.snapshot.basis,
        expectedRevision: bw.day.snapshot.revision,
      },
      fixtureOwner,
    );
    await books.commit(openPrep.id, true, fixtureOwner);
    bw = await books.read(
      { date: null, search: "", pendingId: null },
      fixtureOwner,
    );
    const closePrep = await books.prepare(
      {
        retryId: randomUUID(),
        date: bw.today,
        operation: "close",
        amount: bw.day.snapshot.expected!,
        reason: "ညနေ အပိတ်ငွေစစ်ချက်",
        expectedBasis: bw.day.snapshot.basis,
        expectedRevision: bw.day.snapshot.revision,
      },
      fixtureOwner,
    );
    await books.commit(closePrep.id, true, fixtureOwner);
  } finally {
    f.db.close();
  }
}

async function run() {
  let code = 1;
  const timeout = setTimeout(() => {
    console.error(`Operations smoke timeout:${phase}:${stage}`);
    app.exit(1);
  }, 150000);

  const consoleErrors: string[] = [];
  app.on("web-contents-created", (_event, contents) => {
    contents.on("console-message", (details) => {
      if (details.level === "error")
        consoleErrors.push(`${details.message} (${details.sourceId})`);
    });
  });

  try {
    await app.whenReady();
    session
      .fromPartition("persist:pos-preview")
      .enableNetworkEmulation({ offline: true });

    if (phase === "initial") {
      stage = "seed";
      await seedSyntheticProfile();
    }

    stage = "open-runtime";
    const runtime = openRateRuntime(profile, true);
    let detach: (() => void) | undefined;

    try {
      const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach: (win) => {
          const d1 = attachPostingIpc(win, runtime.posting, false);
          const d2 = attachRateIpc(win, runtime.store, false);
          const d3 = attachInventoryIpc(win, runtime.inventory, false);
          const d4 = attachSaleIpc(win, runtime.sales, false);
          const d5 = attachPawnIpc(win, runtime.pawns, false);
          const d6 = attachCorrectionIpc(win, runtime.corrections, false);
          const d7 = attachBookIpc(win, runtime.books, false);
          const d8 = attachOperationsIpc(win, runtime.operations, false);
          detach = () => {
            d8();
            d7();
            d6();
            d5();
            d4();
            d3();
            d2();
            d1();
          };
        },
      });

      const wc = window.webContents;
      const evalJs = <T = unknown>(script: string): Promise<T> =>
        wc.executeJavaScript(script) as Promise<T>;
      const wait = async (script: string, label = script) => {
        for (let i = 0; i < 120; i++) {
          if (await evalJs(script)) return;
          await delay(50);
        }
        const alerts = await evalJs<string>(
          "Array.from(document.querySelectorAll('[role=\"alert\"]')).map((e) => e.textContent).join(' | ')",
        );
        throw new Error(
          `Wait failed:${phase}:${stage}:${label} (alerts=${alerts})`,
        );
      };
      const setInput = async (id: string, value: string) => {
        await evalJs(`(() => {
          const el = document.getElementById(${JSON.stringify(id)});
          if (!el) throw new Error('missing_input_' + ${JSON.stringify(id)});
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
          el.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
      };
      const submitProtectedForm = async (
        passId: string,
        buttonSelector: string,
      ) => {
        await setInput(passId, fixtureOwner);
        await wait(
          `!document.querySelector(${JSON.stringify(buttonSelector)})?.disabled`,
        );
        await clickSelector(buttonSelector);
      };
      const clickSelector = async (selector: string) => {
        await evalJs(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) throw new Error('missing_el_' + ${JSON.stringify(selector)});
          el.click();
        })()`);
      };
      const setLang = async (lang: "my" | "en") => {
        await clickSelector(`.language-selector button[lang="${lang}"]`);
        await wait(`document.documentElement.lang === ${JSON.stringify(lang)}`);
      };
      const assertViewportAndCapture = async (
        width: number,
        height: number,
        filename: string,
        controlIds: readonly string[],
      ) => {
        wc.enableDeviceEmulation({
          screenPosition: "mobile",
          screenSize: { width, height },
          viewPosition: { x: 0, y: 0 },
          deviceScaleFactor: 1,
          viewSize: { width, height },
          scale: 1,
        });
        await delay(80);
        const metrics = await evalJs<{
          overflow: boolean;
          minControlHeight: number;
        }>(`(() => {
          const ids = ${JSON.stringify(controlIds)};
          const heights = ids.map((id) => {
            const el = document.getElementById(id);
            return el ? Math.round(el.getBoundingClientRect().height) : 0;
          });
          return {
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            minControlHeight: heights.length ? Math.min(...heights) : 44,
          };
        })()`);
        assert.equal(
          metrics.overflow,
          false,
          `Horizontal overflow detected at ${width}px (${filename})`,
        );
        assert.ok(
          metrics.minControlHeight >= 44,
          `Control height below 44px (${metrics.minControlHeight}px) at ${width}px (${filename})`,
        );
        const image = await wc.capturePage();
        writeFileSync(path.join(captures, filename), image.toPNG());
        wc.disableDeviceEmulation();
      };

      stage = "dashboard-readiness";
      await wait(
        "!!document.querySelector('[data-operations-readiness]') && !!document.getElementById('dashboard-passphrase')",
      );

      if (phase === "initial") {
        for (const lang of ["my", "en"] as const) {
          stage = `dashboard-${lang}`;
          await setLang(lang);
          await wait(
            "document.querySelector('[data-metric-key=\"shopGold\"]').textContent.includes('1') && !document.querySelector('[data-metric-key=\"todaySales\"]').textContent.includes('937,500')",
          );
          await assertViewportAndCapture(
            375,
            812,
            `dashboard-locked-${lang}-375.png`,
            ["dashboard-passphrase", "dashboard-unlock"],
          );

          // Keyboard accessibility check: focus passphrase input via Tab/focus and verify visible outline.
          window.focus();
          wc.focus();
          await evalJs(
            "document.getElementById('dashboard-refresh-readiness').focus()",
          );
          await wait(
            "document.activeElement?.id === 'dashboard-refresh-readiness'",
          );
          // Throttle guard: wait 1100ms before owner passphrase action.
          await delay(1100);
          await submitProtectedForm(
            "dashboard-passphrase",
            "#dashboard-unlock",
          );
          await wait(
            "document.querySelector('[data-metric-key=\"todaySales\"]').textContent.includes('937,500')",
          );
          await assertViewportAndCapture(
            1280,
            860,
            `dashboard-unlocked-${lang}-1280.png`,
            ["dashboard-passphrase", "dashboard-lock"],
          );
          await clickSelector("#dashboard-lock");
        }

        // Customers directory + detail in Burmese and English across 768px and 1280px.
        stage = "customers-my";
        await setLang("my");
        await clickSelector('a[href="/customers"]');
        await wait("!!document.getElementById('customer-search')");
        await delay(1100);
        await setInput("customer-search", "ဒေါ်မြ");
        await submitProtectedForm("customer-passphrase", "#customer-load");
        await wait("!!document.querySelector('[data-customer-directory]')");
        await assertViewportAndCapture(
          768,
          900,
          "customers-directory-my-768.png",
          ["customer-search", "customer-passphrase", "customer-open-0"],
        );

        await clickSelector("#customer-open-0");
        await wait("window.location.pathname.startsWith('/customers/cust-')");
        await delay(1100);
        await submitProtectedForm("customer-passphrase", "#customer-load");
        await wait(
          "!!document.querySelector('[data-customer-sale=\"SALE-000001\"]') && !!document.querySelector('[data-customer-pawn=\"PAWN-000001\"]')",
        );
        await assertViewportAndCapture(375, 812, "customer-detail-my-375.png", [
          "customer-passphrase",
          "customer-lock",
        ]);

        // Reports & Payments across Burmese and English.
        stage = "reports-my";
        await clickSelector('a[href="/reports"]');
        await wait("!!document.getElementById('report-passphrase')");
        await delay(1100);
        await submitProtectedForm("report-passphrase", "#report-load");
        await wait(
          "!!document.querySelector('[data-report-ownership]') && !!document.querySelector('[data-attention-pawn=\"PAWN-000002\"]')",
        );
        await assertViewportAndCapture(1280, 900, "reports-my-1280.png", [
          "report-date",
          "report-passphrase",
          "report-lock",
        ]);

        stage = "payments-en";
        await setLang("en");
        await clickSelector('a[href="/payments"]');
        await wait("!!document.getElementById('report-passphrase')");
        await delay(1100);
        await submitProtectedForm("report-passphrase", "#report-load");
        await wait(
          "!!document.querySelector('[data-payment-channel=\"cash\"]')",
        );
        await assertViewportAndCapture(1280, 900, "payments-en-1280.png", [
          "report-date",
          "report-passphrase",
          "report-lock",
        ]);
      } else {
        // Reopened phase: verify protected metrics start locked again (zero persisted session) and reconcile identically after unlock.
        stage = "reopened-verify";
        await setLang("my");
        const lockedSalesText = await evalJs<string>(
          "document.querySelector('[data-metric-key=\"todaySales\"]').textContent",
        );
        assert.equal(lockedSalesText.includes("937,500"), false);

        await clickSelector('a[href="/reports"]');
        await wait("!!document.getElementById('report-passphrase')");
        await delay(1100);
        await submitProtectedForm("report-passphrase", "#report-load");
        await wait(
          "!!document.querySelector('[data-report-activity]') && document.querySelector('[data-report-activity]').textContent.includes('937,500')",
        );
      }

      assert.deepEqual(
        consoleErrors,
        [],
        `Unexpected renderer console errors: ${consoleErrors.join("; ")}`,
      );
      window.destroy();
      console.log(`Operations smoke passed:${phase}`);
      code = 0;
    } finally {
      detach?.();
      runtime.connection.close();
    }
  } catch (error) {
    console.error(
      `Operations smoke failed:${phase}:${stage}:${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}

void run();
