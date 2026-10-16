import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import console from "node:console";
import { clearTimeout, setTimeout } from "node:timers";
import { build } from "vite";
import electron from "electron";

// Separate Node-target bundle resolves existing extensionless shared imports.
// No edits to shared code or normal browser/Electron build configuration.
await build({
  configFile: false,
  build: {
    ssr: "smoke/shared-service/main.ts",
    target: "node24",
    outDir: "dist-electron/shared-service-smoke",
    emptyOutDir: true,
    minify: false,
    rolldownOptions: {
      external: ["electron"],
      output: { entryFileNames: "main.mjs" },
    },
  },
});
const directory = mkdtempSync(join(tmpdir(), "pos-shared-service-electron-"));
const child = spawn(
  electron,
  [
    "dist-electron/shared-service-smoke/main.mjs",
    `--shared-service-dir=${directory}`,
  ],
  {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
  },
);
let passed = false,
  output = "",
  timedOut = false;
child.stdout.on("data", (data) => {
  const text = data.toString();
  process.stdout.write(text);
  output = (output + text).slice(-16_384);
  passed = passed || output.includes("Shared-service Electron smoke passed:");
});
child.stderr.on("data", (data) => process.stderr.write(data));
const timeout = setTimeout(() => {
  timedOut = true;
  child.kill();
}, 30_000);
child.on("error", () => {
  console.error("Cannot launch shared-service Electron smoke");
});
child.on("close", (code) => {
  clearTimeout(timeout);
  try {
    // This exact mkdtemp-owned path is removed only after the child has exited.
    rmSync(directory, { recursive: true });
    assertRemoved();
    console.log(
      "Shared-service Electron smoke cleanup passed: isolated profile removed",
    );
    process.exitCode = code === 0 && passed && !timedOut ? 0 : 1;
  } catch {
    console.error("Shared-service Electron smoke cleanup failed");
    process.exitCode = 1;
  }
});
function assertRemoved() {
  if (existsSync(directory)) throw new Error("Temporary profile remains");
}
process.on("SIGINT", () => child.kill());
process.on("SIGTERM", () => child.kill());
