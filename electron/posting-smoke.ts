// Fixed synthetic native entry only. Excluded from the packaged application graph.
import assert from "node:assert/strict";
import { app } from "electron";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { launchDesktop } from "./host.js";
import {
  fixtureOwner,
  fixtureKey,
  recoveryFixture,
} from "./testing/recovery-fixtures.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { SqliteConnection } from "./storage/sqlite.js";
import { GoldRateStore } from "./rates/store.js";
import { APP_MIGRATIONS } from "./appMigrations.js";
import { JewelrySaleStore } from "./sales/store.js";
import { PawnStore } from "./pawn/store.js";
import { InventoryStore } from "./inventory/store.js";
import { DailyBooksStore } from "./books/store.js";
import { OwnerCorrectionsStore } from "./corrections/store.js";
import { attachRateIpc } from "./rates/ipc.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { attachBookIpc } from "./books/ipc.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { savedPawnTicketWindow } from "./pawn/printing.js";
import { OperationalPostingStore } from "./posting/store.js";
import { attachPostingIpc } from "./posting/ipc.js";
import { verifyPostingArtifact } from "./posting/artifact.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { restoreViaWorker } from "./recovery/workerRunner.js";
import { pawnFixtureCommand } from "../src/core/pawn/desk.test-support.js";
import type {
  PostingCommand,
  PostingRecovery,
  PostingResult,
  PostingReview,
  PostingStatus,
} from "../src/services/operationalPosting.js";
import type { PawnOutcome } from "../src/services/pawnDesk.js";
import en from "../src/locales/en.json";
import my from "../src/locales/my.json";

const arg = (name: string) =>
  process.argv[process.argv.indexOf(name) + 1] ?? "";
const root = path.resolve(arg("--posting-test-root")),
  candidate = arg("--candidate"),
  digest = arg("--expected-manifest-hash"),
  phase = process.argv.at(-1)!;
if (
  path.dirname(root) !== path.resolve(tmpdir()) ||
  !path.basename(root).startsWith("pos-posting-smoke-") ||
  ![
    "source",
    "restart",
    "target",
    "target-restart",
    "paused",
    "paused-restart",
    "rehearsal",
  ].includes(phase) ||
  !path.isAbsolute(candidate)
)
  throw new Error("invalid_posting_smoke_context");
verifyPostingArtifact(candidate, digest);
const source = path.join(root, "source"),
  target = path.join(root, "target"),
  profile =
    phase === "rehearsal"
      ? path.join(root, "synthetic")
      : phase.startsWith("target")
        ? target
        : source;
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
const notesPath = path.join(root, "notes.json"),
  archive = path.join(root, "synthetic-v5.posbackup");
const readiness = {
  technical: "SYNTHETIC technical evidence",
  recovery: "SIMULATED replacement-machine gate",
  human: "SIMULATED personal/printer gate",
  opening: "SIMULATED opening approval",
  singleWriter: "SIMULATED single-writer handover",
};
let stage = "startup";
async function run() {
  const artifactVerificationMs: number[] = [];
  let code = 1;
  const timeout = setTimeout(() => {
    console.error(`Posting smoke timeout:${phase}:${stage}`);
    app.exit(1);
  }, 240000);
  let db: SqliteConnection | undefined;
  try {
    await app.whenReady();
    let rates: GoldRateStore;
    if (phase === "source" || phase === "rehearsal") {
      const f = await recoveryFixture(profile, windowsSaleProtection, true);
      db = f.db;
      rates = f.rates;
    } else {
      db = new SqliteConnection(path.join(profile, "rates-v1.sqlite"));
      rates = new GoldRateStore(db, undefined, APP_MIGRATIONS);
    }
    const posting = new OperationalPostingStore(
      db,
      rates.owner,
      windowsSaleProtection,
      {
        namespace: phase === "rehearsal" ? "synthetic" : "operational",
        profile,
        verifyArtifact: (expected) => {
          const started = performance.now();
          try {
            return verifyPostingArtifact(candidate, expected);
          } finally {
            artifactVerificationMs.push(performance.now() - started);
          }
        },
      },
    );
    const sales = new JewelrySaleStore(
        db,
        rates.owner,
        rates,
        windowsSaleProtection,
        false,
        true,
      ),
      pawns = new PawnStore(
        db,
        rates.owner,
        windowsSaleProtection,
        false,
        true,
      ),
      books = new DailyBooksStore(
        db,
        rates.owner,
        sales,
        pawns,
        windowsSaleProtection,
        false,
        true,
      ),
      corrections = new OwnerCorrectionsStore(
        db,
        rates.owner,
        sales,
        pawns,
        windowsSaleProtection,
        false,
        true,
      ),
      recovery = new ProtectedRecoveryService(
        db,
        rates,
        windowsSaleProtection,
        profile,
      );
    let detach = () => {};
    const window = await launchDesktop(false, phase === "source", {
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      attach: (w) => {
        const detachers = [
          attachPostingIpc(w, posting, false),
          attachRateIpc(w, rates, false),
          attachInventoryIpc(
            w,
            new InventoryStore(db!, rates.owner, (tx, id) =>
              sales.currentItemSale(tx, id),
            ),
            false,
          ),
          attachSaleIpc(w, sales, false),
          attachPawnIpc(w, pawns, false, async (detail, language) => {
            const ticket = await savedPawnTicketWindow(detail, language);
            try {
              writeFileSync(
                path.join(root, `pawn-${language}.pdf`),
                await ticket.webContents.printToPDF({
                  pageSize: "A5",
                  printBackground: true,
                }),
              );
              return true;
            } finally {
              ticket.destroy();
            }
          }),
          attachBookIpc(w, books, false),
          attachCorrectionIpc(w, corrections, false),
        ];
        detach = () => detachers.reverse().forEach((d) => d());
      },
    });
    const wc = window.webContents;
    wc.setBackgroundThrottling(false);
    const evaluate = <T>(script: string): Promise<T> =>
      wc.executeJavaScript(script);
    async function wait(script: string) {
      for (let i = 0; i < 120; i++) {
        if (await evaluate<boolean>(script)) return;
        await delay(100);
      }
      throw new Error("ui_timeout");
    }
    const set = async (id: string, value: string) =>
      evaluate(
        `(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
    const click = (id: string) =>
      evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    async function post<T>(method: string, args: unknown[]): Promise<T> {
      await delay(1100);
      const result = await evaluate<PostingResult<T>>(
        `window.operationalPosting[${JSON.stringify(method)}](...${JSON.stringify(args)})`,
      );
      if (!result.ok) throw new Error(result.error);
      return result.value;
    }
    const state = () => post<PostingStatus>("status", []);
    async function transition(
      action: PostingCommand["action"],
      review: PostingReview | null = null,
    ) {
      const s = posting.status(),
        command: PostingCommand = {
          requestId: randomUUID(),
          action,
          instanceId: s.instanceId,
          expectedRevision: s.revision,
          reason: "TEST native posting boundary",
          review,
        };
      await post("prepare", [command, fixtureOwner]);
      return post<PostingRecovery>("commit", [command.requestId, fixtureOwner]);
    }
    try {
      await evaluate(
        "history.pushState(null,'','/settings');dispatchEvent(new PopStateEvent('popstate'))",
      );
      await wait("!!document.getElementById('posting-passphrase')");
      if (phase === "source") {
        stage = "default-disabled-and-denial";
        assert.equal(posting.status().effective, false);
        await delay(1100);
        const denied = await evaluate<PostingResult<unknown>>(
          `window.operationalPosting.prepare(${JSON.stringify({ requestId: randomUUID(), action: "designate", instanceId: posting.status().instanceId, expectedRevision: posting.status().revision, reason: "TEST denied authorization", review: null })},'wrong-synthetic-owner-credential')`,
        );
        assert.equal(denied.ok, false);
        stage = "ui-designation";
        await delay(1100);
        await set("posting-reason", "TEST native designation");
        await set("posting-passphrase", fixtureOwner);
        await click("posting-confirm");
        await click("posting-prepare");
        await wait("!!document.getElementById('posting-commit')");
        assert.equal(
          await evaluate("document.getElementById('posting-passphrase').value"),
          "",
        );
        await delay(1100);
        await set("posting-passphrase", fixtureOwner);
        await click("posting-final-confirm");
        await click("posting-commit");
        await wait("!!document.getElementById('posting-digest')");
        assert.equal(
          await evaluate("document.getElementById('posting-digest').value"),
          "",
        );
        stage = "bilingual-review-layout";
        await evaluate("document.fonts.ready.then(()=>true)");
        wc.focus();
        for (const [language, locale] of [
          ["en", en],
          ["my", my],
        ] as const) {
          await evaluate(
            `document.querySelector('button[lang="${language}"]').click()`,
          );
          await wait(
            `document.getElementById('posting-title').textContent===${JSON.stringify(locale.posting.title)}`,
          );
          for (const width of [375, 768, 1280]) {
            window.setContentSize(width, 900);
            await delay(200);
            await evaluate(
              "document.querySelector('.posting-controls').scrollIntoView({block:'start'});document.getElementById('posting-passphrase').focus()",
            );
            await evaluate(
              "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
            );
            await delay(250);
            assert.equal(
              await evaluate(
                "document.documentElement.scrollWidth<=innerWidth+1",
              ),
              true,
            );
            wc.sendInputEvent({ type: "keyDown", keyCode: "Tab" });
            wc.sendInputEvent({ type: "keyUp", keyCode: "Tab" });
            await delay(50);
            assert.equal(
              await evaluate("document.activeElement.id"),
              "posting-action",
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
            await delay(50);
            assert.equal(
              await evaluate("document.activeElement.id"),
              "posting-passphrase",
            );
            writeFileSync(
              path.join(root, `posting-${language}-${width}.png`),
              (await wc.capturePage()).toPNG(),
            );
          }
        }
        stage = "ui-activation-independent-digest";
        await set("posting-digest", digest);
        for (const key of Object.keys(readiness) as (keyof typeof readiness)[])
          await set(`posting-${key}`, readiness[key]);
        await delay(1100);
        await set("posting-passphrase", fixtureOwner);
        await click("posting-review");
        await wait(
          `document.querySelector('.posting-controls').textContent.includes(${JSON.stringify(my.posting.message.reviewed)})`,
        );
        await delay(1100);
        await set("posting-reason", "TEST native activation");
        await set("posting-passphrase", fixtureOwner);
        await click("posting-confirm");
        await click("posting-prepare");
        await wait("!!document.getElementById('posting-commit')");
        await delay(1100);
        await set("posting-passphrase", fixtureOwner);
        await click("posting-final-confirm");
        await click("posting-commit");
        await wait("!document.getElementById('posting-commit')");
        assert.equal((await state()).effective, true);
        const activationId = String(
          db.get(
            "SELECT request_id FROM posting_events ORDER BY rowid DESC LIMIT 1",
          )?.request_id,
        );
        stage = "synthetic-financial-write";
        const pawn = pawnFixtureCommand("create", 0, "0", "1000000", {
          retryId: randomUUID(),
          contractId: randomUUID(),
          date: pawns.status().date,
        });
        await delay(1100);
        await pawns.prepare(pawn, fixtureOwner);
        await delay(1100);
        const loan: PawnOutcome = await pawns.commit(
          pawn.retryId,
          true,
          fixtureOwner,
        );
        assert.equal(loan.detail.state.principal, "1000000");
        for (const language of ["en", "my"] as const) {
          await delay(1100);
          const printed = await evaluate<{ ok: boolean }>(
            `window.pawnDesk.print(${JSON.stringify(pawn.contractId)},${JSON.stringify(language)},${JSON.stringify(fixtureOwner)})`,
          );
          assert.equal(printed.ok, true);
        }
        writeFileSync(
          notesPath,
          JSON.stringify({
            activationId,
            pawnId: pawn.contractId,
            reference: loan.detail.state.contract.reference,
            instanceId: posting.status().instanceId,
          }),
        );
      } else if (phase === "restart") {
        stage = "active-restart-and-protected-export";
        const notes = JSON.parse(readFileSync(notesPath, "utf8")) as {
          pawnId: string;
          reference: string;
        };
        assert.equal((await state()).effective, true);
        await delay(1100);
        await assert.rejects(
          pawns.detail(notes.pawnId, "wrong-synthetic-owner-credential"),
        );
        await delay(1100);
        assert.equal(
          (await pawns.detail(notes.pawnId, fixtureOwner)).state.contract
            .reference,
          notes.reference,
        );
        await delay(1100);
        const summary = await recovery.backup(
          archive,
          fixtureOwner,
          fixtureKey,
          { sale: null, inventory: null },
        );
        const restored = await restoreViaWorker(
          archive,
          target,
          fixtureKey,
          fixtureOwner,
          summary.ownerFingerprint,
          false,
        );
        assert.equal(restored.locked, true);
        assert.equal(restored.posting?.state, "disabled");
      } else if (phase === "target" || phase === "target-restart") {
        stage = "target-continuity";
        if (phase === "target") {
          assert.equal((await state()).effective, false);
          renameSync(
            path.join(target, "restored-pending-v1"),
            path.join(target, "restored-pending-installed-v1"),
          );
          await delay(1100);
          const summary = recovery.status();
          await recovery.confirm(
            {
              lastReference: summary.lastReference,
              lastAtUtc: summary.lastAtUtc,
              nextCounter: summary.nextCounter,
              pawnLastReference: summary.pawn!.lastReference,
              pawnLastAtUtc: summary.pawn!.lastAtUtc,
              pawnNextCounter: summary.pawn!.nextCounter,
              pawnEvents: summary.pawn!.events,
              pawnLastEventAtUtc: summary.pawn!.lastEventAtUtc,
              complete: true,
              pendingReviewed: true,
            },
            fixtureOwner,
            { sale: null, inventory: null },
          );
          assert.equal((await state()).effective, false);
          await delay(1100);
          await assert.rejects(
            pawns.prepare(
              pawnFixtureCommand("create", 0, "0", "1000000", {
                date: pawns.status().date,
                retryId: randomUUID(),
                contractId: randomUUID(),
              }),
              fixtureOwner,
            ),
          );
          const review = await post<PostingReview>("review", [
            digest,
            readiness,
            fixtureOwner,
          ]);
          await transition("activate", review);
          assert.equal((await state()).effective, true);
        } else {
          // The target was separately activated in the prior process.
          assert.equal(posting.status().state, "active");
          assert.equal(posting.status().effective, true);
        }
      } else if (phase === "paused") {
        stage = "pause-and-historical-retry";
        assert.equal((await state()).effective, true);
        const notes = JSON.parse(readFileSync(notesPath, "utf8")) as {
          activationId: string;
        };
        await transition("deactivate");
        const replay = await post<PostingRecovery>("commit", [
          notes.activationId,
          fixtureOwner,
        ]);
        assert.equal(replay.historicalState?.state, "active");
        assert.equal(replay.current.effective, false);
      } else if (phase === "paused-restart") {
        stage = "disabled-restart";
        assert.equal((await state()).effective, false);
        assert.equal(posting.status().state, "disabled");
        await delay(1100);
        await assert.rejects(
          rates.owner.run("commit_pawn", fixtureOwner, () => true),
        );
      } else {
        stage = "rehearsal-isolation";
        assert.equal(posting.status().purpose, "synthetic");
        assert.equal(posting.canPost(), false);
        const s = posting.status(),
          c = {
            requestId: randomUUID(),
            action: "designate",
            instanceId: s.instanceId,
            expectedRevision: s.revision,
            reason: "TEST prohibited promotion",
            review: null,
          };
        await delay(1100);
        await assert.rejects(posting.prepare(c, fixtureOwner));
      }
      assert.equal(await evaluate("typeof require"), "undefined");
      assert.equal(await evaluate("typeof process"), "undefined");
      writeFileSync(
        path.join(root, `${phase}-result.json`),
        JSON.stringify({
          phase,
          status: posting.status(),
          artifactSource: verifyPostingArtifact(candidate, digest).sourceCommit,
          simulatedGatesOnly: true,
          artifactVerificationMs,
        }),
      );
      console.log(`Posting smoke passed:${phase}`);
      code = 0;
    } finally {
      detach();
      window.destroy();
    }
  } catch {
    console.error(`Posting smoke failed:${phase}:${stage}:check_failed`);
  } finally {
    clearTimeout(timeout);
    db?.close();
    app.exit(code);
  }
}
void run();
