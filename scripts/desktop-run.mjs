import { spawn } from "node:child_process";
import process from "node:process";
import electron from "electron";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const smoke = process.argv.includes("--smoke");
const args = smoke ? ["dist-electron/smoke.js"] : ["."];
if (!smoke && process.argv.includes("--sales-lab")) args.push("--sales-lab");
if (smoke && process.argv.includes("--dev")) args.push("--dev");
let child;
function launch(launchArgs) {
  return new Promise((resolve) => {
    // VS Code can pass this flag to children; always launch the GUI host.
    child = spawn(electron, launchArgs, {
      stdio: "inherit",
      // This child is interactive; SW_HIDE suppresses its first window show.
      windowsHide: false,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
    });
    child.once("error", () => resolve(1));
    child.once("exit", (code) => resolve(code ?? 1));
  });
}
process.on("SIGINT", () => child?.kill());
process.on("SIGTERM", () => child?.kill());

if (smoke) {
  // Test-only profile; never use or remove the ordinary desktop profile.
  const profile = await mkdtemp(path.join(os.tmpdir(), "pos-display-smoke-"));
  try {
    const first = await launch([...args, "--smoke-profile", profile]);
    process.exitCode = first;
    if (first === 0)
      process.exitCode = await launch([...args, "--display-relaunch", profile]);
  } finally {
    // Both processes have exited and released Chromium's storage handles.
    await rm(profile, { recursive: true, force: true });
  }
} else {
  process.exitCode = await launch(args);
}
