// Deliberately separate synthetic executable graph. No operational main/profile selection.
import { app } from "electron";
import { captureRehearsalArguments } from "./rehearsalPolicy.js";
import path from "node:path";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

let evidenceRoot: string | undefined;

try {
  app.setName("Gold Shop POS — SYNTHETIC REHEARSAL ONLY");
  app.on("browser-window-created", (_event, window) => {
    window.on("page-title-updated", (event) => event.preventDefault());
    window.setTitle("Gold Shop POS — SYNTHETIC REHEARSAL ONLY");
    window.once("closed", () => {
      if (evidenceRoot)
        appendFileSync(
          path.join(evidenceRoot, "window-close-events.txt"),
          "window_closed\n",
        );
    });
  });
  if (process.argv.includes("--protected-recovery-worker")) {
    if (!process.send) throw Error("invalid_synthetic_worker");
    await import("./recovery-worker.js");
  } else {
    const { suite, root, phase } = captureRehearsalArguments(
      process.argv.slice(1),
    );
    evidenceRoot = root;
    writeFileSync(
      path.join(root, `installed-runtime-${phase}.json`),
      JSON.stringify(
        {
          suite,
          phase,
          packaged: app.isPackaged,
          executable: path.basename(process.execPath),
          versions: process.versions,
          syntheticOnly: true,
        },
        null,
        2,
      ),
    );
    process.argv = [process.execPath, `--${suite}-test-root`, root, phase];
    switch (suite) {
      case "sales": {
        const shots = readFileSync(path.join(root, "shots-path.txt"), "utf8");
        // Reuse the same strict policy for the separate owned screenshot directory.
        const { root: checked } = captureRehearsalArguments([
          "--synthetic-rehearsal",
          "sales",
          shots,
          "initial",
        ]);
        process.argv = [
          process.execPath,
          "--sale-test-profile",
          root,
          "--sale-test-shots",
          checked,
          ...(phase === "pending"
            ? ["--pending-restart"]
            : phase === "reopened"
              ? ["--reopened"]
              : []),
        ];
        await import("./sales-smoke.js");
        break;
      }
      case "owner-session":
        await import("./owner-session-smoke.js");
        break;
      case "stocktaking":
        await import("./stocktaking-smoke.js");
        break;
      case "exchange":
        await import("./exchange-smoke.js");
        break;
      case "buyback":
        await import("./buyback-smoke.js");
        break;
      case "pawn":
        await import("./pawn-smoke.js");
        break;
      case "books":
        await import("./books-smoke.js");
        break;
      case "operations":
        await import("./operations-smoke.js");
        break;
    }
  }
} catch {
  // Fixed stage only; no raw exceptions, paths, credentials or records.
  console.error("synthetic_candidate_startup_rejected");
  app.exit(1);
}
