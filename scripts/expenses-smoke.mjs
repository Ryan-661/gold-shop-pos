import { spawn } from "node:child_process";
import console from "node:console";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import electron from "electron";

const root = await mkdtemp(path.join(tmpdir(), "pos-expenses-smoke-"));

async function launch(phase) {
  return new Promise((resolve) => {
    let child;
    let passed = false;
    let failed = false;
    let tail = "";
    try {
      child = spawn(
        electron,
        [
          "dist-electron/expenses-smoke.js",
          "--expenses-test-root",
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
    child.stdout.on("data", (buffer) => {
      const text = buffer.toString();
      process.stdout.write(text);
      tail = (tail + text).slice(-4096);
      passed ||= tail.includes(`Expenses smoke passed:${phase}`);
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
for (const phase of ["initial", "pending", "restore", "target", "reopened"]) {
  if (!(await launch(phase))) {
    process.exitCode = 1;
    break;
  }
}
console.log(
  `Isolated synthetic profile and layout/PDF captures retained locally: ${root}`,
);
