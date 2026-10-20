import { build } from "vite";
import electron from "electron";
import process from "node:process";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import console from "node:console";
import { setTimeout, clearTimeout } from "node:timers";

// Dedicated test bundle, leaving the normal host/build entry points unchanged.
await build({
  configFile: false,
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-electron/voucher-smoke",
    emptyOutDir: true,
    rolldownOptions: {
      input: "electron/voucher-smoke.ts",
      external: ["electron"],
      output: { entryFileNames: "main.mjs" },
    },
  },
});
const profile = await mkdtemp(path.join(tmpdir(), "pos-voucher-profile-"));
try {
  const output = await mkdtemp(path.join(tmpdir(), "pos-voucher-pdfs-"));
  console.log(`Synthetic voucher artifacts: ${output}`);
  process.exitCode = await new Promise((resolve) => {
    let passed = false,
      failed = false,
      tail = "";
    const child = spawn(
      electron,
      [
        "dist-electron/voucher-smoke/main.mjs",
        "--voucher-profile",
        profile,
        "--voucher-output",
        output,
      ],
      {
        stdio: ["ignore", "pipe", "inherit"],
        windowsHide: false,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      },
    );
    const timeout = setTimeout(() => {
      failed = true;
      child.kill();
    }, 75000);
    child.stdout.on("data", (bytes) => {
      const text = bytes.toString();
      process.stdout.write(text);
      tail = (tail + text).slice(-1024);
      passed ||= tail.includes("Voucher PDF smoke passed");
    });
    child.once("error", () => {
      failed = true;
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      resolve(!failed && passed && code === 0 ? 0 : 1);
    });
  });
} finally {
  if (
    path.dirname(path.resolve(profile)) !== path.resolve(tmpdir()) ||
    !path.basename(profile).startsWith("pos-voucher-profile-")
  ) {
    process.exitCode = 1;
    console.error(
      "Unsafe voucher cleanup target; synthetic directory retained",
    );
  } else await rm(profile, { recursive: true });
}
