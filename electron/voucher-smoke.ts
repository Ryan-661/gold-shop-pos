// Test-only rendering entry. Never opens SQLite or an enrolled application profile.
import { app } from "electron";
import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { writeFileSync } from "node:fs";
import { savedVoucherWindow } from "./sales/printing.js";
import { fixtureVoucher } from "../src/core/gold/saleVoucher.test-support.js";

const profile = process.argv[process.argv.indexOf("--voucher-profile") + 1],
  output = process.argv[process.argv.indexOf("--voucher-output") + 1];
for (const [directory, prefix] of [
  [profile, "pos-voucher-profile-"],
  [output, "pos-voucher-pdfs-"],
] as const)
  assert.ok(
    directory &&
      path.dirname(path.resolve(directory)) === path.resolve(tmpdir()) &&
      path.basename(directory).startsWith(prefix),
  );
app.setPath("userData", profile!);
// Keep this test process alive between isolated print windows; production lifecycle is unchanged.
app.on("window-all-closed", () => {});
const timeout = setTimeout(() => app.exit(1), 60000);
let stage = "startup";
async function run() {
  try {
    await app.whenReady();
    const evidence = [],
      paginationFailures: string[] = [];
    for (const kind of ["ordinary", "mixed", "long"] as const) {
      for (const language of ["en", "my"] as const) {
        stage = `${kind}-${language}:fixture`;
        const sale = fixtureVoucher(kind),
          before = JSON.stringify(sale);
        stage = `${kind}-${language}:window`;
        const window = await savedVoucherWindow(sale, language);
        try {
          stage = `${kind}-${language}:document`;
          assert.equal(
            app
              .getAppMetrics()
              .find(
                (metric) => metric.pid === window.webContents.getOSProcessId(),
              )?.sandboxed,
            true,
          );
          assert.equal(
            await window.webContents.executeJavaScript(
              "typeof require === 'undefined' && typeof process === 'undefined' && typeof window.jewelrySales === 'undefined' && typeof window.goldRates === 'undefined' && typeof window.inventory === 'undefined'",
            ),
            true,
          );
          const document = await window.webContents.executeJavaScript(
            `(()=>({text:document.body.textContent, scripts:document.scripts.length,sections:[...document.querySelectorAll('section')].map(s=>({id:s.className,rows:s.querySelectorAll('tr').length})),font:getComputedStyle(document.body).fontSize}))()`,
          );
          assert.equal(document.scripts, 0);
          assert.equal(document.sections.length, 4);
          assert.doesNotMatch(
            document.text,
            /PRIVATE_SUPPLIER|workshopCostMmk|\(required\)|\(optional\)|လိုအပ်သည်|ဥပမာ/,
          );
          assert.ok(document.text.includes("937,500"));
          assert.ok(document.text.includes("14:30:00"));
          assert.ok(
            document.text.includes(
              language === "my" ? "29 စက်တင်ဘာ 2026" : "29 Sep 2026",
            ),
          );
          assert.ok(!document.text.includes(sale.atUtc));
          assert.ok(
            await window.webContents.executeJavaScript(
              "document.querySelector('.amounts tr:nth-child(7) th').textContent.includes('100')",
            ),
          );
          stage = `${kind}-${language}:pdf`;
          const pdf = await window.webContents.printToPDF({
            pageSize: "A5",
            printBackground: true,
            preferCSSPageSize: true,
          });
          const pages = [
            ...pdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g),
          ].length;
          const filename = `voucher-${kind}-${language}.pdf`;
          writeFileSync(path.join(output!, filename), pdf);
          writeFileSync(
            path.join(output!, `voucher-${kind}-${language}.png`),
            (await window.webContents.capturePage()).toPNG(),
          );
          console.log(
            `${filename}: ${pages} actual PDF pages, ${document.font} body font`,
          );
          evidence.push({
            kind,
            language,
            filename,
            pages,
            font: document.font,
            sections: document.sections,
          });
          stage = `${kind}-${language}:unchanged`;
          assert.equal(JSON.stringify(sale), before);
          stage = `${kind}-${language}:page-count`;
          if (
            (kind === "long" && pages <= 1) ||
            (kind !== "long" && pages !== 1)
          )
            paginationFailures.push(filename);
        } finally {
          window.destroy();
        }
      }
    }
    writeFileSync(
      path.join(output!, "manifest.json"),
      JSON.stringify(
        {
          runtime: {
            electron: process.versions.electron,
            node: process.versions.node,
            chrome: process.versions.chrome,
            platform: process.platform,
          },
          evidence,
        },
        null,
        2,
      ),
    );
    stage = "pagination";
    assert.deepEqual(
      paginationFailures,
      [],
      "ordinary PDFs must be one page and long fixtures must overflow",
    );
    console.log("Voucher PDF smoke passed");
    clearTimeout(timeout);
    app.exit(0);
  } catch {
    console.error(
      `Voucher PDF smoke failed at ${stage}; inspect synthetic PDFs only.`,
    );
    clearTimeout(timeout);
    app.exit(1);
  }
}
void run();
