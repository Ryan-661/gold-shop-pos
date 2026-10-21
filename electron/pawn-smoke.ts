// Test-only entry. Synthetic profiles, credentials and injected calendar; never production startup.
import assert from "node:assert/strict";
import { app, session } from "electron";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { launchDesktop } from "./host.js";
import { GoldRateStore } from "./rates/store.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { PawnStore } from "./pawn/store.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { savedPawnTicketWindow } from "./pawn/printing.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { restoreViaWorker } from "./recovery/workerRunner.js";
import {
  pawnFixtureCommand,
  pawnFixtureDraft,
} from "../src/core/pawn/desk.test-support.js";
import { PawnError, type PawnCommand } from "../src/core/pawn/desk.js";
import type { PawnResult } from "../src/services/pawnDesk.js";
import en from "../src/locales/en.json";
import my from "../src/locales/my.json";
const index = process.argv.indexOf("--pawn-test-root"),
  root = path.resolve(process.argv[index + 1] ?? ""),
  phase = process.argv.at(-1)!;
if (
  index < 0 ||
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-pawn-smoke-") ||
  !["prepare", "source", "target", "reopened"].includes(phase)
)
  throw new Error("invalid_pawn_smoke_path");
const source = path.join(root, "source"),
  target = path.join(root, "target"),
  profile = ["target", "reopened"].includes(phase) ? target : source;
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
const password = "synthetic-native-pawn-owner-passphrase",
  key = "synthetic-native-pawn-backup-passphrase";
let stage = "ready";
async function run() {
  let code = 1;
  const timeout = setTimeout(() => {
    console.error(`Pawn smoke timeout:${phase}:${stage}`);
    app.exit(1);
  }, 150000);
  try {
    await app.whenReady();
    let millis =
      phase === "prepare"
        ? Date.parse("2025-01-01T05:00:00Z")
        : (JSON.parse(readFileSync(path.join(root, "clock.json"), "utf8"))
            .millis as number);
    const clock = () => new Date((millis += 2000)).toISOString(),
      db = new SqliteConnection(path.join(profile, "rates-v1.sqlite")),
      rates = new GoldRateStore(db, clock, APP_MIGRATIONS),
      pawns = new PawnStore(db, rates.owner, windowsSaleProtection, true);
    const normalCommit = pawns.commit.bind(pawns);
    let loseResponse = phase === "source";
    pawns.commit = async (id, reviewed, credential) => {
      const saved = await normalCommit(id, reviewed, credential);
      if (loseResponse && !saved.replayed) {
        loseResponse = false;
        throw new PawnError("pawn_storage_unavailable");
      }
      return saved;
    };
    try {
      if (phase === "prepare") {
        await rates.enrollOwner(password);
        writeFileSync(
          path.join(profile, "owner-enrolled-v1"),
          "local-owner-enrolled-v1\n",
          { flag: "wx" },
        );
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
      }
      session
        .fromPartition("persist:pos-preview")
        .enableNetworkEmulation({ offline: true });
      let detach = () => {};
      const window = await launchDesktop(false, true, {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        attach: (w) => {
          detach = attachPawnIpc(w, pawns, false, async (detail, language) => {
            const print = await savedPawnTicketWindow(detail, language);
            try {
              writeFileSync(
                path.join(root, `ticket-${phase}-${language}.pdf`),
                await print.webContents.printToPDF({
                  pageSize: "A5",
                  printBackground: true,
                  preferCSSPageSize: true,
                }),
              );
              const overflow = {
                ...detail,
                state: {
                  ...detail.state,
                  contract: {
                    ...detail.state.contract,
                    draft: {
                      ...detail.state.contract.draft,
                      description: "စမ်းသပ် ပစ္စည်း TEST description ".repeat(
                        12,
                      ),
                      customer: {
                        ...detail.state.contract.draft.customer,
                        address: "စမ်းသပ် လိပ်စာ TEST village ".repeat(9),
                      },
                    },
                  },
                },
              };
              const long = await savedPawnTicketWindow(overflow, language);
              try {
                writeFileSync(
                  path.join(root, `ticket-overflow-${language}.pdf`),
                  await long.webContents.printToPDF({
                    pageSize: "A5",
                    printBackground: true,
                    preferCSSPageSize: true,
                  }),
                );
              } finally {
                long.destroy();
              }
              return true;
            } finally {
              print.destroy();
            }
          });
        },
      });
      try {
        const wc = window.webContents,
          evaluate = (s: string) => wc.executeJavaScript(s) as Promise<unknown>;
        async function wait(s: string) {
          for (let i = 0; i < 160; i++) {
            if (await evaluate(s)) return;
            await delay(50);
          }
          throw new Error(
            `pawn_condition:${stage}:${s}:${await evaluate("document.getElementById('pawn-field-error')?.textContent ?? ''")}`,
          );
        }
        await evaluate(
          "history.pushState({},'', '/pawn');dispatchEvent(new PopStateEvent('popstate'))",
        );
        await wait("document.querySelector('[data-pawn-desk]')");
        async function change(id: string, value: string) {
          await evaluate(
            `(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`,
          );
          await delay(30);
        }
        const click = (id: string) =>
          evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
        const secret = () => change("pawn-passphrase", password);
        async function load() {
          await secret();
          assert.equal(
            await evaluate("document.getElementById('pawn-load').disabled"),
            false,
            "load_button_should_enable",
          );
          await click("pawn-load");
          await wait(
            "document.getElementById('pawn-new') && !document.getElementById('pawn-passphrase').disabled",
          );
        }
        async function api<T>(s: string): Promise<T> {
          const result = (await evaluate(
            `window.pawnDesk.${s}`,
          )) as PawnResult<T>;
          assert.equal(
            result.ok,
            true,
            `pawn_api:${stage}:${!result.ok ? result.error : ""}`,
          );
          if (!result.ok) throw new Error("pawn_api_failed");
          return result.value;
        }
        const counts = () => db.get("SELECT count(*) AS n FROM pawn_events")!.n;
        async function checkReview(unknown: boolean, reference: string | null) {
          for (const language of ["en", "my"] as const) {
            const t = (language === "my" ? my : en).pawnDesk;
            await evaluate(
              `document.querySelector('button[lang="${language}"]').click()`,
            );
            await wait(
              `document.querySelector('[data-pawn-prepared]').textContent.includes(${JSON.stringify(t.rate)})`,
            );
            const text = (await evaluate(
              "document.querySelector('[data-pawn-prepared]').textContent",
            )) as string;
            const rows = (await evaluate(
              "Object.fromEntries(Array.from(document.querySelectorAll('[data-pawn-prepared] dt'),e=>[e.textContent,e.nextElementSibling.textContent]))",
            )) as Record<string, string>;
            assert.equal(
              rows[t.reference],
              reference ??
                (unknown ? t.referenceUnknown : t.unassignedReference),
            );
            assert.equal(rows[t.rate], "2");
            assert.equal(text.includes(t.reviewHint), !unknown);
            if (unknown) assert.equal(text.includes(t.uncertain), true);
            window.setSize(390, 900);
            await delay(150);
            await evaluate(
              "document.activeElement?.blur();document.querySelector('[data-pawn-prepared] dl').scrollIntoView({block:'start'})",
            );
            await delay(150);
            writeFileSync(
              path.join(
                root,
                `review-${phase}-${unknown ? "unknown" : "prepared"}-${language}.png`,
              ),
              (await wc.capturePage()).toPNG(),
            );
          }
        }
        if (phase === "prepare") {
          stage = "ui-create";
          await load();
          await change("pawn-name", "TEST pawn customer");
          await change("pawn-address", "စမ်းသပ် ရွာ");
          await change("pawn-description", "TEST customer ring");
          await change("pawn-location", "TEST pouch A");
          await change("pawn-principal", "1000000");
          await click("pawn-netGold-known");
          await change("pawn-netGold-unit", "traditional");
          await change("pawn-netGold-yway", "11.05");
          await click("pawn-fill-cash");
          await secret();
          await click("pawn-prepare");
          await wait("document.activeElement?.id==='pawn-netGold-yway'");
          for (const language of ["en", "my"]) {
            await evaluate(
              `document.querySelector('button[lang="${language}"]').click()`,
            );
            for (const width of [390, 1280]) {
              window.setSize(width, 900);
              await delay(200);
              await evaluate(
                "document.getElementById('pawn-netGold-yway').focus();document.getElementById('pawn-netGold-yway').scrollIntoView({block:'center'})",
              );
              await delay(100);
              writeFileSync(
                path.join(root, `geometry-${language}-${width}.json`),
                JSON.stringify(
                  await evaluate(
                    "(()=>{const e=document.getElementById('pawn-netGold-yway');return {r:e.getBoundingClientRect().toJSON(),width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,active:document.activeElement?.id};})()",
                  ),
                ),
              );
              writeFileSync(
                path.join(root, `focused-${language}-${width}.png`),
                (await wc.capturePage()).toPNG(),
              );
              assert.equal(
                await evaluate(
                  "(()=>{const r=document.getElementById('pawn-netGold-yway').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()",
                ),
                true,
                "focused_component_inside_viewport",
              );
              writeFileSync(
                path.join(root, `pawn-invalid-${language}-${width}.png`),
                (await wc.capturePage()).toPNG(),
              );
            }
          }
          await change("pawn-netGold-pae", "1");
          await change("pawn-netGold-yway", "3");
          await click("pawn-prepare");
          await wait("document.querySelector('[data-pawn-prepared]')");
          await checkReview(false, null);
          assert.equal(counts(), 0n);
          assert.equal(
            db.get("SELECT next_counter FROM pawn_sequence")!.next_counter,
            "1",
          );
          const pending = (await pawns.pending(password))[0]!;
          writeFileSync(
            path.join(root, "request.json"),
            JSON.stringify({
              id: pending.id,
              contractId: pending.command.contractId,
            }),
          );
          await change("pawn-passphrase", "wrong-synthetic-passphrase");
          await click("pawn-commit");
          assert.equal(counts(), 0n);
        } else if (phase === "source") {
          stage = "restart-before-commit";
          const request = JSON.parse(
            readFileSync(path.join(root, "request.json"), "utf8"),
          ) as { id: string; contractId: string };
          await load();
          await wait("document.getElementById('pawn-reviewed').disabled");
          await checkReview(true, null);
          await secret();
          await click("pawn-recover");
          await wait("!document.getElementById('pawn-reviewed').disabled");
          assert.equal(counts(), 0n);
          await click("pawn-reviewed");
          await secret();
          await wait("!document.getElementById('pawn-commit').disabled");
          window.focus();
          wc.focus();
          await evaluate("document.getElementById('pawn-passphrase').focus()");
          wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
          wc.sendInputEvent({ type: "char", keyCode: "\r" });
          wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
          await wait(
            "document.getElementById('pawn-field-error') && !document.getElementById('pawn-passphrase').disabled",
          );
          assert.equal(counts(), 1n);
          assert.equal(
            await evaluate("document.getElementById('pawn-reviewed').disabled"),
            true,
          );
          await checkReview(true, null);
          await secret();
          await click("pawn-recover");
          await wait(
            "document.querySelector('[data-pawn-detail]') && !document.querySelector('[data-pawn-prepared]')",
          );
          assert.equal(counts(), 1n);
          assert.equal(
            (await pawns.detail(request.contractId, password)).state.contract
              .reference,
            "PAWN-000001",
          );
          stage = "bilingual-layout";
          for (const language of ["en", "my"]) {
            await evaluate(
              `document.querySelector('button[lang="${language}"]').click()`,
            );
            for (const width of [390, 1280]) {
              window.setSize(width, 900);
              await delay(150);
              await writeFileSync(
                path.join(root, `pawn-${language}-${width}.png`),
                (await wc.capturePage()).toPNG(),
              );
              assert.equal(
                await evaluate(
                  "document.querySelector('[data-pawn-desk]').textContent.includes('pawnDesk.')",
                ),
                false,
              );
            }
          }
          await secret();
          await click("pawn-print");
          await wait("!document.getElementById('pawn-passphrase').disabled");
          await evaluate(
            "document.querySelector('button[lang=\"en\"]').click()",
          );
          await secret();
          await click("pawn-print");
          await wait("!document.getElementById('pawn-passphrase').disabled");
          async function action(
            operation: PawnCommand["operation"],
            amount: string,
            patch: Partial<PawnCommand> = {},
          ) {
            const detail = await pawns.detail(request.contractId, password),
              c = {
                ...pawnFixtureCommand(
                  operation,
                  0,
                  detail.state.revision,
                  amount,
                ),
                retryId: randomUUID(),
                contractId: request.contractId,
                date: pawns.status().date,
                ...patch,
              };
            await api(
              `prepare(${JSON.stringify(c)},${JSON.stringify(password)})`,
            );
            await api(
              `commit(${JSON.stringify(c.retryId)},true,${JSON.stringify(password)})`,
            );
            return c;
          }
          stage = "principal-brackets";
          millis += 35 * 86400000;
          await action("payment", "230000", { principalIntent: "200000" });
          millis += 10 * 86400000;
          assert.equal(
            (await pawns.detail(request.contractId, password)).assessment
              .roundedInterest,
            "0",
          );
          millis += 86400000;
          assert.equal(
            (await pawns.detail(request.contractId, password)).assessment
              .roundedInterest,
            "8000",
          );
          const redemption = await action("redeem", "808000");
          assert.equal(
            (await pawns.detail(request.contractId, password)).assessment
              .status,
            "paid_awaiting_return",
          );
          await action("return", "0");
          assert.equal(
            (await pawns.detail(request.contractId, password)).assessment
              .status,
            "redeemed",
          );
          await api(
            `commit(${JSON.stringify(redemption.retryId)},true,${JSON.stringify(password)})`,
          );
          assert.equal(counts(), 4n);
          stage = "partial-interest-and-extension";
          const second = {
            ...pawnFixtureCommand(),
            retryId: randomUUID(),
            contractId: randomUUID(),
            date: pawns.status().date,
            draft: { ...pawnFixtureDraft, principal: "1005000" },
            payment: {
              cash: "1005000",
              tender: "1005000",
              mmqr: "0",
              bank: "0",
              electronicVerified: false,
            },
          };
          await pawns.prepare(second, password);
          await pawns.commit(second.retryId, true, password);
          request.contractId = second.contractId;
          millis += 35 * 86400000;
          await action("payment", "10000", { settleInterest: false });
          millis += 11 * 86400000;
          assert.equal(
            (await pawns.detail(second.contractId, password)).assessment
              .roundedInterest,
            "30200",
          );
          millis += 135 * 86400000;
          const overdue = await pawns.detail(second.contractId, password);
          assert.equal(overdue.assessment.status, "overdue");
          await action("extend", overdue.assessment.roundedInterest);
          const extended = await pawns.detail(second.contractId, password);
          assert.equal(extended.state.dueDate, "2026-02-11");
          assert.equal(
            extended.state.contract.policy.monthlyInterestRate.numerator,
            "1",
          );
          stage = "pending-and-backup";
          const pending = {
            ...pawnFixtureCommand(
              "redeem",
              0,
              extended.state.revision,
              "1005000",
            ),
            retryId: randomUUID(),
            contractId: second.contractId,
            date: pawns.status().date,
          };
          await pawns.prepare(pending, password);
          const service = new ProtectedRecoveryService(
              db,
              rates,
              windowsSaleProtection,
              profile,
            ),
            archive = path.join(root, "pawn.posbackup");
          await service.backup(archive, password, key, {
            sale: null,
            inventory: null,
          });
          const summary = service.status();
          writeFileSync(
            path.join(root, "reconciliation.json"),
            JSON.stringify({
              id: pending.retryId,
              contractId: second.contractId,
              summary,
            }),
          );
          await restoreViaWorker(
            archive,
            target,
            key,
            password,
            summary.ownerFingerprint!,
          );
        } else {
          stage = "restored-history";
          const saved = JSON.parse(
            readFileSync(path.join(root, "reconciliation.json"), "utf8"),
          ) as { id: string; contractId: string };
          const service = new ProtectedRecoveryService(
            db,
            rates,
            windowsSaleProtection,
            profile,
          );
          await load();
          assert.equal((await pawns.list("TEST", password)).items.length, 2);
          assert.equal(
            db.get("SELECT count(*) AS n FROM inventory_items")!.n,
            0n,
          );
          if (phase === "target") {
            await checkReview(true, "PAWN-000002");
            assert.equal(service.status().locked, true);
            await assert.rejects(
              () => pawns.commit(saved.id, true, password),
              /authorization_denied/,
            );
            const before = counts();
            await api(
              `recover(${JSON.stringify(saved.id)},${JSON.stringify(password)})`,
            );
            assert.equal(counts(), before);
            renameSync(
              path.join(profile, "restored-pending-v1"),
              path.join(profile, "restored-pending-installed-v1"),
            );
            const s = service.status(),
              p = s.pawn!;
            await service.confirm(
              {
                lastReference: s.lastReference,
                lastAtUtc: s.lastAtUtc,
                nextCounter: s.nextCounter,
                complete: true,
                pendingReviewed: true,
                pawnLastReference: p.lastReference,
                pawnLastAtUtc: p.lastAtUtc,
                pawnNextCounter: p.nextCounter,
                pawnEvents: p.events,
                pawnLastEventAtUtc: p.lastEventAtUtc,
              },
              password,
            );
            await api(
              `commit(${JSON.stringify(saved.id)},true,${JSON.stringify(password)})`,
            );
          }
          const before = counts();
          const recovered = await pawns.recover(saved.id, password);
          assert.equal(recovered.status, "committed");
          await api(
            `commit(${JSON.stringify(saved.id)},true,${JSON.stringify(password)})`,
          );
          assert.equal(counts(), before);
          assert.equal(pawns.verifyRecovery().nextCounter, "3");
          assert.equal(
            (await pawns.detail(saved.contractId, password)).assessment.status,
            "paid_awaiting_return",
          );
          assert.equal(service.status().locked, false);
        }
        stage = "reload-security";
        await evaluate("window.__pawnReloadMarker=true");
        window.focus();
        wc.focus();
        const loaded = once(wc, "did-finish-load");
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
        assert.equal(
          await evaluate("window.__pawnReloadMarker===undefined"),
          true,
        );
        assert.equal(new URL(wc.getURL()).pathname, "/pawn");
        assert.equal(await evaluate("typeof require"), "undefined");
        assert.equal(
          await evaluate("typeof window.pawnDesk.commit"),
          "function",
        );
        writeFileSync(
          path.join(root, "clock.json"),
          JSON.stringify({ millis }),
        );
        console.log(
          `Pawn smoke passed:${phase}; Electron ${process.versions.electron}; Node ${process.versions.node}; SQLite ${db.get("SELECT sqlite_version() AS version")!.version}`,
        );
        code = 0;
      } finally {
        detach();
        window.destroy();
      }
    } finally {
      db.close();
    }
  } catch (error) {
    console.error(
      `Pawn smoke failed:${phase}:${stage}`,
      error instanceof Error ? error.message : "unknown",
    );
  } finally {
    clearTimeout(timeout);
    app.exit(code);
  }
}
void run();
