import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import console from "node:console";
import { clearTimeout, setTimeout } from "node:timers";
import electron from "electron";

const directory = mkdtempSync(join(tmpdir(), "pos-sqlite-recovery-electron-"));
const child = spawn(
  electron,
  [
    "dist-electron/sqlite-recovery-smoke.js",
    `--sqlite-recovery-dir=${directory}`,
  ],
  {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true, // Non-interactive test helper; no desktop window is opened.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
  },
);
let passed = false;
let output = "";
child.stdout.on("data", (data) => {
  const text = data.toString();
  process.stdout.write(text);
  output += text;
  passed = output.includes("SQLite recovery Electron smoke passed:");
});
child.stderr.on("data", (data) => process.stderr.write(data));
const timeout = setTimeout(() => child.kill(), 30_000);
child.on("error", (error) => {
  console.error("Cannot launch SQLite recovery Electron smoke", error.message);
  process.exitCode = 1;
});
child.on("close", (code) => {
  clearTimeout(timeout);
  try {
    // Wait for Electron to exit before removing its profile and SQLite handles.
    rmSync(directory, { recursive: true });
    if (existsSync(directory))
      throw new Error("Temporary SQLite directory remains");
    console.log(
      "SQLite recovery Electron smoke cleanup passed: temporary database/profile removed",
    );
    process.exitCode = code === 0 && passed ? 0 : 1;
  } catch (error) {
    console.error("SQLite recovery Electron smoke cleanup failed", error);
    process.exitCode = 1;
  }
});
process.on("SIGINT", () => child.kill());
process.on("SIGTERM", () => child.kill());
