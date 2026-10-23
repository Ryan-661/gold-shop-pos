import { setTimeout, clearTimeout } from "node:timers";
import electron from "electron";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
const root = await mkdtemp(path.join(tmpdir(), "pos-corrections-smoke-"));
async function launch(phase) {
  return new Promise((resolve) => {
    let child,
      passed = false,
      failed = false,
      tail = "";
    try {
      child = spawn(
        electron,
        [
          "dist-electron/corrections-smoke.js",
          "--corrections-test-root",
          root,
          phase,
        ],
        {
          stdio: ["ignore", "pipe", "inherit"],
          windowsHide: false,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
        },
      );
    } catch {
      resolve(false);
      return;
    }
    const timeout = setTimeout(() => {
      failed = true;
      child.kill();
    }, 180000);
    child.stdout.on("data", (b) => {
      const s = b.toString();
      process.stdout.write(s);
      tail = (tail + s).slice(-4096);
      passed ||= tail.includes(`Corrections smoke passed:${phase}`);
    });
    child.once("error", () => {
      failed = true;
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      resolve(passed && !failed && code === 0);
    });
  });
}
process.exitCode = 0;
for (const phase of ["source", "target", "reopened"]) {
  if (!(await launch(phase))) {
    process.exitCode = 1;
    break;
  }
}
console.log(
  `Isolated synthetic profiles, archive and layout evidence retained locally: ${root}`,
);
