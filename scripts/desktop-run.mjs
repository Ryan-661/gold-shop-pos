import { spawn } from "node:child_process";
import process from "node:process";
import electron from "electron";

const smoke = process.argv.includes("--smoke");
const args = smoke ? ["dist-electron/smoke.js"] : ["."];
if (smoke && process.argv.includes("--dev")) args.push("--dev");
// VS Code can pass this flag to children; this command always launches the GUI host.
const child = spawn(electron, args, {
  stdio: "inherit",
  // This child is the interactive GUI; SW_HIDE suppresses its first window show.
  windowsHide: false,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
});
child.on("error", () => {
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
process.on("SIGINT", () => child.kill());
process.on("SIGTERM", () => child.kill());
