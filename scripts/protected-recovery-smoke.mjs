import { build } from "vite";
import electron from "electron";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";
import console from "node:console";
await build({
  configFile: false,
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-electron",
    emptyOutDir: false,
    rolldownOptions: {
      input: "electron/protected-recovery-smoke.ts",
      external: ["electron"],
      output: { entryFileNames: "protected-recovery-smoke.mjs" },
    },
  },
});
const root = await mkdtemp(path.join(tmpdir(), "pos-protected-smoke-"));
async function launch(phase) {
  return new Promise((resolve) => {
    let passed = false,
      failed = false,
      tail = "",
      child;
    try {
      child = spawn(
        electron,
        [
          "dist-electron/protected-recovery-smoke.mjs",
          "--recovery-test-root",
          root,
          ...(phase ? [`--${phase}`] : []),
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
    child.stdout.on("data", (bytes) => {
      const text = bytes.toString();
      process.stdout.write(text);
      tail = (tail + text).slice(-2048);
      passed ||= tail.includes("Protected recovery smoke passed");
    });
    child.once("error", () => {
      failed = true;
    });
    child.once("close", (code) => resolve(!failed && passed && code === 0));
  });
}
try {
  async function handoverExited() {
    for (let i = 0; i < 600; i++) {
      let evidence;
      try {
        evidence = JSON.parse(
          await readFile(path.join(root, "handover-success.json"), "utf8"),
        );
      } catch {
        await delay(100);
        continue;
      }
      if (
        !Number.isSafeInteger(evidence.pid) ||
        evidence.pid <= 0 ||
        typeof evidence.profile !== "string" ||
        path.dirname(evidence.profile) !== root
      )
        return false;
      try {
        process.kill(evidence.pid, 0);
      } catch {
        return true;
      }
      await delay(100);
    }
    return false;
  }
  process.exitCode =
    (await launch("")) &&
    (await launch("verify")) &&
    (await handoverExited()) &&
    (await launch("reopened"))
      ? 0
      : 1;
} finally {
  // Retain synthetic evidence only on failure for diagnosis. Never delete non-owned paths.
  if (
    process.exitCode === 0 &&
    path.dirname(root) === path.resolve(tmpdir()) &&
    path.basename(root).startsWith("pos-protected-smoke-")
  ) {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "screenshots") continue;
      const owned = path.resolve(root, entry.name);
      if (path.dirname(owned) !== root) {
        process.exitCode = 1;
        console.error("unsafe_recovery_cleanup");
        continue;
      }
      await rm(owned, { recursive: true });
    }
    console.log(
      `Synthetic profiles removed; protected synthetic archives/screenshots retained for review: ${root}`,
    );
  } else console.error(`Recovery synthetic artifacts retained: ${root}`);
}
