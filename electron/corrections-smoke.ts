// Separate synthetic harness only. Never imported by normal application startup.
import assert from "node:assert/strict";
import { app, session } from "electron";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { launchDesktop } from "./host.js";
import {
  recoveryFixture,
  fixtureOwner,
  fixtureKey,
} from "./testing/recovery-fixtures.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { OwnerCorrectionsStore } from "./corrections/store.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { CorrectionError } from "../src/core/operations/ownerCorrections.js";
import { GoldRateStore } from "./rates/store.js";
import { JewelrySaleStore } from "./sales/store.js";
import { PawnStore } from "./pawn/store.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { savedPawnTicketWindow } from "./pawn/printing.js";
import { DailyBooksStore } from "./books/store.js";
import { attachBookIpc } from "./books/ipc.js";
import en from "../src/locales/en.json";
import my from "../src/locales/my.json";
import { InventoryStore } from "./inventory/store.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { pawnFixtureCommand } from "../src/core/pawn/desk.test-support.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { restoreViaWorker } from "./recovery/workerRunner.js";
import {
  activateRestoredProfile,
  selectedRecoveryProfile,
} from "./recovery/activation.js";
const index = process.argv.indexOf("--corrections-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1)!;
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-corrections-smoke-") ||
  !["source", "target", "reopened"].includes(phase)
)
  throw new Error("invalid_corrections_smoke_path");
const source = path.join(root, "source"),
  target = path.join(root, "target"),
  selector = path.join(root, "selector"),
  archive = path.join(root, "test.posbackup"),
  notesPath = path.join(root, "notes.json");
mkdirSync(source, { recursive: true });
mkdirSync(selector, { recursive: true });
const profile =
  phase === "source"
    ? source
    : phase === "target"
      ? target
      : selectedRecoveryProfile(selector);
app.setPath("userData", profile);
let stage = "ready";
async function run() {
  let code = 1;
  const timeout = setTimeout(() => {
    console.error(`Corrections smoke timeout:${phase}:${stage}`);
    app.exit(1);
  }, 150000);
  try {
    await app.whenReady();
    let db: SqliteConnection, rates: GoldRateStore, sales: JewelrySaleStore;
    if (phase === "source") {
      const f = await recoveryFixture(
        source,
        windowsSaleProtection,
        false,
        APP_MIGRATIONS,
        Date.now(),
      );
      ({ db, rates, sales } = f);
      const sale = await sales.finalize(
          sales.protect(await f.command()),
          fixtureOwner,
        ),
        pawns = new PawnStore(db, rates.owner, windowsSaleProtection, true),
        c = {
          ...pawnFixtureCommand(),
          date: rates.read().rateDate,
          retryId: randomUUID(),
          contractId: randomUUID(),
        };
      await pawns.prepare(c, fixtureOwner);
      await pawns.commit(c.retryId, true, fixtureOwner);
      const payment = {
        ...pawnFixtureCommand("payment", 0, "1", "220000"),
        date: c.date,
        retryId: randomUUID(),
        contractId: c.contractId,
        principalIntent: "200000",
      };
      await pawns.prepare(payment, fixtureOwner);
      await pawns.commit(payment.retryId, true, fixtureOwner);
      writeFileSync(
        notesPath,
        JSON.stringify({
          saleId: sale.sale.id,
          saleReference: sale.sale.reference,
          itemId: sale.sale.command.review.item.id,
          pawnId: c.contractId,
          pawnReference: "PAWN-000001",
        }),
      );
    } else {
      assert.equal(profile, target);
      db = new SqliteConnection(path.join(profile, "rates-v1.sqlite"));
      let millis = Math.max(
        Date.now(),
        Date.parse(
          String(
            db.get("SELECT clock_highwater FROM rate_identity")
              ?.clock_highwater,
          ),
        ),
      );
      rates = new GoldRateStore(
        db,
        () => new Date((millis += 2000)).toISOString(),
        APP_MIGRATIONS,
      );
      sales = new JewelrySaleStore(
        db,
        rates.owner,
        rates,
        windowsSaleProtection,
        true,
      );
    }
    const pawns = new PawnStore(db, rates.owner, windowsSaleProtection, true),
      store = new OwnerCorrectionsStore(
        db,
        rates.owner,
        sales,
        pawns,
        windowsSaleProtection,
        true,
      ),
      recovery = new ProtectedRecoveryService(
        db,
        rates,
        windowsSaleProtection,
        profile,
      ),
      inventory = new InventoryStore(db, rates.owner, (tx, id) =>
        sales.currentItemSale(tx, id),
      );
    const notes = JSON.parse(readFileSync(notesPath, "utf8")) as {
      saleId: string;
      saleReference: string;
      itemId: string;
      pawnId: string;
      pawnReference: string;
      fingerprint?: string;
      corrections?: ReturnType<OwnerCorrectionsStore["verifyRecovery"]>;
      saleRetry?: string;
      pendingId?: string;
    };
    let lose = false;
    const commitOriginal = store.commit.bind(store);
    store.commit = async (...args) => {
      const r = await commitOriginal(...args);
      if (lose) {
        lose = false;
        throw new CorrectionError("correction_storage_unavailable");
      }
      return r;
    };
    session
      .fromPartition("persist:pos-preview")
      .enableNetworkEmulation({ offline: true });
    let detach = () => {};
    const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach: (w) => {
          const correction = attachCorrectionIpc(w, store, false),
            books = attachBookIpc(
              w,
              new DailyBooksStore(
                db,
                rates.owner,
                sales,
                pawns,
                windowsSaleProtection,
                true,
              ),
              false,
            ),
            pawn = attachPawnIpc(w, pawns, false, async (detail, language) => {
              const print = await savedPawnTicketWindow(detail, language);
              try {
                const t = (language === "my" ? my : en).pawnDesk;
                assert.equal(
                  await print.webContents.executeJavaScript(
                    `document.body.textContent.includes(${JSON.stringify(t.paymentReversed)}) && document.body.textContent.includes('220,000') && document.body.textContent.includes('800,000') && document.body.textContent.includes('1,000,000')`,
                  ),
                  true,
                );
                writeFileSync(
                  path.join(root, `reversed-pawn-${language}.pdf`),
                  await print.webContents.printToPDF({
                    pageSize: "A5",
                    printBackground: true,
                    preferCSSPageSize: true,
                  }),
                );
                return true;
              } finally {
                print.destroy();
              }
            });
          detach = () => {
            correction();
            books();
            pawn();
          };
        },
      }),
      wc = window.webContents;
    const evaluate = (s: string) => wc.executeJavaScript(s) as Promise<unknown>;
    async function wait(s: string) {
      for (let i = 0; i < 250; i++) {
        if (await evaluate(s)) return;
        await delay(50);
      }
      throw new Error("ui_condition");
    }
    async function change(id: string, value: string) {
      await evaluate(
        `(()=>{const e=document.getElementById(${JSON.stringify(id)});const p=e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
    }
    const click = (id: string) =>
      evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    async function auth(id: string) {
      await change("correction-passphrase", fixtureOwner);
      await click(id);
      await wait("!document.getElementById('correction-passphrase').disabled");
    }
    async function load(kind: "sale" | "pawn", reference: string) {
      await change("correction-kind", kind);
      await change("correction-reference", reference);
      await auth("correction-load");
      await wait("document.querySelector('[data-correction-context]')");
    }
    async function plan(
      kind: "sale" | "pawn",
      reference: string,
      describe = false,
    ) {
      await load(kind, reference);
      await change("correction-operation", describe ? "describe" : "reverse");
      await change("correction-reason", "TEST correction reason");
      if (describe) {
        await change("correction-replacement", "TEST corrected spelling");
        await click("correction-same-customer");
      } else {
        await click("correction-cash");
        if (kind === "sale") await click("correction-item");
      }
      await auth("correction-prepare");
      await wait("document.querySelector('[data-correction-review]')");
    }
    async function commit() {
      await click("correction-reviewed");
      await auth("correction-commit");
      await wait("document.querySelector('[data-correction-outcome]')");
    }
    try {
      await evaluate(
        "history.pushState({},'', '/corrections');dispatchEvent(new PopStateEvent('popstate'))",
      );
      await wait("document.querySelector('[data-corrections]')");
      stage = "owner-denial";
      await change("correction-passphrase", "incorrect-synthetic-password");
      await click("correction-load");
      await wait("document.querySelector('[role=alert]')");
      if (phase === "source") {
        stage = "sale-reversal-ui";
        await plan("sale", notes.saleReference);
        notes.saleRetry = String(
          await evaluate(
            "localStorage.getItem('pos-owner-correction-pending-v1')",
          ),
        );
        assert.equal(
          await evaluate(
            "document.querySelector('[data-correction-review]').textContent.includes('937,500')",
          ),
          true,
        );
        lose = true;
        await click("correction-reviewed");
        await auth("correction-commit");
        await wait("document.querySelector('[role=alert]')");
        assert.equal(store.verifyRecovery().events, 1);
        await auth("correction-recover");
        await wait("document.querySelector('[data-correction-outcome]')");
        assert.equal(store.verifyRecovery().events, 1);
        assert.equal(inventory.detail(notes.itemId).sale, null);
        stage = "pawn-reversal-ui";
        await plan("pawn", notes.pawnReference);
        assert.equal(
          await evaluate(
            "document.querySelector('[data-correction-review]').textContent.includes('220,000')&&document.querySelector('[data-correction-review]').textContent.includes('1,000,000')",
          ),
          true,
        );
        await commit();
        assert.equal(
          (await pawns.detail(notes.pawnId, fixtureOwner)).state.principal,
          "1000000",
        );
        stage = "refund-book-link";
        await evaluate(
          "history.pushState({},'', '/daily-books');dispatchEvent(new PopStateEvent('popstate'))",
        );
        await wait("document.getElementById('book-load')");
        await change("book-passphrase", fixtureOwner);
        await click("book-load");
        await wait("document.querySelector('.record-list li')");
        assert.equal(
          await evaluate(
            `(()=>{const rows=Array.from(document.querySelectorAll('.record-list li')).filter(e=>e.textContent.includes(${JSON.stringify(en.books.kinds.sale_refund)}));return rows.length===1 && rows[0].querySelector('a').getAttribute('href')===${JSON.stringify(`/sale-history/${notes.saleId}`)};})()`,
          ),
          true,
        );
        stage = "pawn-current-history-and-print";
        await evaluate(
          "history.pushState({},'', '/pawn');dispatchEvent(new PopStateEvent('popstate'))",
        );
        await wait("document.getElementById('pawn-load')");
        await change("pawn-passphrase", fixtureOwner);
        await click("pawn-load");
        await wait(
          "document.querySelector('.pawn-ledger-row') && !document.getElementById('pawn-passphrase').disabled",
        );
        await evaluate("document.querySelector('.pawn-ledger-row').click()");
        await wait("document.querySelector('[data-pawn-detail]')");
        for (const language of ["en", "my"] as const) {
          const t = (language === "my" ? my : en).pawnDesk;
          await evaluate(
            `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(language === "my" ? "မြန်မာ" : "English")})?.click()`,
          );
          await wait(
            `document.querySelector('[data-pawn-detail]').textContent.includes(${JSON.stringify(t.paymentReversed)})`,
          );
          assert.equal(
            await evaluate(
              `document.querySelector('[data-pawn-detail]').textContent.includes(${JSON.stringify(t.historicalPrincipal)})`,
            ),
            true,
          );
          stage = "compact-pawn-summary-layout";
          for (const width of [375, 768, 1280]) {
            window.setContentSize(width, 900);
            await delay(200);
            await evaluate(
              "document.activeElement?.blur();document.querySelector('.pawn-summary').scrollIntoView({block:'start',behavior:'instant'})",
            );
            await wait(`(()=>{
              const s=document.querySelector('.pawn-summary');
              const top=s.getBoundingClientRect().top;
              const viewport=s.closest('ion-content').getBoundingClientRect();
              return top>=viewport.top-1&&top<viewport.top+3;
            })()`);
            // Scroll geometry updates before Chromium composites the new viewport.
            await evaluate(
              "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))",
            );
            await delay(250);
            const metrics = (await evaluate(`(()=>{
              const s=document.querySelector('.pawn-summary');
              const grid=s.querySelector('.pawn-summary-amounts');
              const style=getComputedStyle(s);
              const contentWidth=s.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
              const values=['current','historical','refund'].map(k=>s.querySelector('[data-summary-'+k+']').textContent);
              const links=Array.from(s.querySelectorAll('a'));
              const targets=links.map(a=>document.getElementById(a.hash.slice(1)));
              const textFits=Array.from(s.querySelectorAll('dt,dd,a')).every(e=>e.scrollWidth<=e.clientWidth+1);
              const amounts=Array.from(grid.children).map(e=>e.getBoundingClientRect());
              return {values,contentWidth,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
                textFits,targetsExist:targets.every(Boolean),
                historyBelow:targets.every(e=>Boolean(s.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)),
                noOverlap:amounts[0].right<=amounts[1].left+1||amounts[0].bottom<=amounts[1].top+1,
                pageFits:document.documentElement.scrollWidth<=innerWidth+1,
                summaryFits:s.scrollWidth<=s.clientWidth+1};
            })()`)) as {
              values: string[];
              contentWidth: number;
              columns: number;
              textFits: boolean;
              targetsExist: boolean;
              historyBelow: boolean;
              noOverlap: boolean;
              pageFits: boolean;
              summaryFits: boolean;
            };
            assert.deepEqual(metrics.values, [
              "1,000,000",
              "800,000",
              "220,000",
            ]);
            assert.equal(metrics.columns, metrics.contentWidth >= 544 ? 2 : 1);
            for (const key of [
              "textFits",
              "targetsExist",
              "historyBelow",
              "noOverlap",
              "pageFits",
              "summaryFits",
            ] as const)
              assert.equal(metrics[key], true, `${language}/${width}/${key}`);
            writeFileSync(
              path.join(root, `pawn-summary-${language}-${width}.json`),
              JSON.stringify(metrics),
            );
            writeFileSync(
              path.join(root, `pawn-summary-${language}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
            // Exercise keyboard navigation into history without posting anything.
            await evaluate("document.querySelector('.pawn-summary a').focus()");
            wc.sendInputEvent({ type: "keyDown", keyCode: "Tab" });
            wc.sendInputEvent({ type: "keyUp", keyCode: "Tab" });
            await wait(
              "document.activeElement===document.querySelectorAll('.pawn-summary a')[1]",
            );
            wc.sendInputEvent({
              type: "keyDown",
              keyCode: "Tab",
              modifiers: ["shift"],
            });
            wc.sendInputEvent({
              type: "keyUp",
              keyCode: "Tab",
              modifiers: ["shift"],
            });
            await wait(
              "document.activeElement===document.querySelector('.pawn-summary a')",
            );
            wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
            wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
            await wait("document.activeElement.id.startsWith('pawn-event-')");
          }
          await change("pawn-passphrase", fixtureOwner);
          await click("pawn-print");
          await wait("!document.getElementById('pawn-passphrase').disabled");
          assert.equal(
            await evaluate(
              `document.querySelector('[role=status]')?.textContent===${JSON.stringify(t.printed)}`,
            ),
            true,
          );
        }
        await evaluate(
          "history.pushState({},'', '/corrections');dispatchEvent(new PopStateEvent('popstate'))",
        );
        await wait("document.getElementById('correction-load')");
        stage = "bilingual-pending-layouts";
        await plan("sale", notes.saleReference, true);
        notes.pendingId = String(
          await evaluate(
            "localStorage.getItem('pos-owner-correction-pending-v1')",
          ),
        );
        for (const language of ["en", "my"]) {
          await evaluate(
            `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(language === "my" ? "မြန်မာ" : "English")})?.click()`,
          );
          for (const width of [390, 1100]) {
            window.setContentSize(width, 900);
            await delay(150);
            await evaluate(
              "document.getElementById('correction-passphrase').focus();document.querySelector('[data-correction-review]').scrollIntoView({block:'start'})",
            );
            assert.equal(
              await evaluate(
                "document.documentElement.scrollWidth<=innerWidth+1",
              ),
              true,
            );
            writeFileSync(
              path.join(root, `corrections-${language}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
          }
        }
        stage = "protected-archive-worker";
        const summary = await recovery.backup(
          archive,
          fixtureOwner,
          fixtureKey,
          { sale: null, inventory: null },
        );
        notes.fingerprint = summary.ownerFingerprint;
        notes.corrections = summary.corrections!;
        writeFileSync(notesPath, JSON.stringify(notes));
        assert.equal(
          (
            await restoreViaWorker(
              archive,
              target,
              fixtureKey,
              fixtureOwner,
              summary.ownerFingerprint,
            )
          ).locked,
          true,
        );
      } else if (phase === "target") {
        stage = "locked-pending-recovery";
        await load("sale", notes.saleReference);
        await wait("document.querySelector('[data-correction-review]')");
        await assert.rejects(() =>
          store.commit(notes.pendingId, true, fixtureOwner),
        );
        assert.equal(store.verifyRecovery().events, 2);
        renameSync(
          path.join(target, "restored-pending-v1"),
          path.join(target, "restored-pending-installed-v1"),
        );
        const summary = recovery.status();
        stage = "continuity";
        await recovery.confirm(
          {
            lastReference: summary.lastReference,
            lastAtUtc: summary.lastAtUtc,
            nextCounter: summary.nextCounter,
            complete: true,
            pendingReviewed: true,
            correctionEvents: String(notes.corrections!.events),
            correctionLastAtUtc: notes.corrections!.lastAtUtc,
            pawnLastReference: summary.pawn!.lastReference,
            pawnLastAtUtc: summary.pawn!.lastAtUtc,
            pawnNextCounter: summary.pawn!.nextCounter,
            pawnEvents: summary.pawn!.events,
            pawnLastEventAtUtc: summary.pawn!.lastEventAtUtc,
          },
          fixtureOwner,
          { sale: null, inventory: null },
        );
        await auth("correction-load");
        await wait("document.querySelector('[data-correction-review]')");
        await commit();
        await store.commit(notes.pendingId, true, fixtureOwner);
        assert.equal(store.verifyRecovery().events, 3);
        activateRestoredProfile(selector, target);
      } else {
        stage = "selected-profile-restart";
        await load("sale", notes.saleReference);
        assert.equal(store.verifyRecovery().events, 3);
        assert.equal(store.verifyRecovery().pendingCount, 0);
        await store.commit(notes.saleRetry, true, fixtureOwner);
        assert.equal(store.verifyRecovery().events, 3);
        assert.equal(sales.verifyRecovery().nextCounter, "2");
        assert.equal(pawns.verifyRecovery().nextCounter, "2");
        assert.equal(
          (await pawns.detail(notes.pawnId, fixtureOwner)).state.principal,
          "1000000",
        );
        assert.equal(inventory.detail(notes.itemId).sale, null);
        assert.equal(
          (await pawns.detail(notes.pawnId, fixtureOwner)).paymentReversals
            ?.length,
          1,
        );
      }
      stage = "security";
      assert.equal(await evaluate("typeof require"), "undefined");
      assert.equal(await evaluate("typeof process"), "undefined");
      assert.equal(
        app.getAppMetrics().find((m) => m.pid === wc.getOSProcessId())
          ?.sandboxed,
        true,
      );
      console.log(
        `Corrections smoke passed:${phase} ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite: db.get("SELECT sqlite_version() AS version")?.version, summary: store.verifyRecovery() })}`,
      );
      code = 0;
    } finally {
      detach();
      window.destroy();
      db.close();
    }
  } catch (e) {
    console.error(
      `Corrections smoke failed:${phase}:${stage}:${e instanceof CorrectionError ? e.code : e instanceof Error && e.message === "authorization_denied" ? "authorization_denied" : "check_failed"}`,
    );
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}
void run();
