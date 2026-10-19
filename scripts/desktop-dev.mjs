import { spawn } from "node:child_process";
import console from "node:console";
import process from "node:process";
import electron from "electron";
import { createServer } from "vite";
import { DEV_URL } from "../dist-electron/security.js";

// Own the server and bind the strict port before creating the desktop window.
const server = await createServer({
  server: {
    host: "127.0.0.1",
    port: Number(new globalThis.URL(DEV_URL).port),
    strictPort: true,
  },
});
let desktop;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  desktop?.kill();
  await server.close();
  process.exitCode = code;
}
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));
try {
  await server.listen();
  server.printUrls();
  const smoke = process.argv.includes("--smoke");
  // The test runner owns two sequential Electron processes for a real relaunch.
  desktop = spawn(
    smoke ? process.execPath : electron,
    smoke
      ? ["scripts/desktop-run.mjs", "--smoke", "--dev"]
      : [
          ".",
          "--dev",
          ...(process.argv.includes("--sales-lab") ? ["--sales-lab"] : []),
        ],
    {
      stdio: "inherit",
      // This child is the interactive GUI; SW_HIDE suppresses its first window show.
      windowsHide: false,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
    },
  );
  desktop.on("error", () => void stop(1));
  desktop.on("exit", (code) => void stop(code ?? 1));
} catch {
  console.error(
    "Desktop development startup failed; ensure port 5174 is available.",
  );
  await stop(1);
}
