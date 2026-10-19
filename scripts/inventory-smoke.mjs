import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import electron from "electron";
import console from "node:console";
const profile = await mkdtemp(path.join(tmpdir(), "pos-inventory-smoke-"));
const shots = await mkdtemp(path.join(tmpdir(), "pos-inventory-layouts-"));
let child;
const stop = () => child?.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
async function launch(reopened) {
  return new Promise((resolve) => {
    child = spawn(
      electron,
      [
        "dist-electron/inventory-smoke.js",
        "--inventory-test-profile",
        profile,
        "--inventory-test-shots",
        shots,
        ...(reopened ? ["--reopened"] : []),
      ],
      {
        stdio: ["ignore", "pipe", "inherit"],
        windowsHide: false,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      },
    );
    let failed = false,
      passed = false,
      output = "";
    child.stdout.on("data", (data) => {
      const text = data.toString();
      process.stdout.write(text);
      output = (output + text).slice(-4096);
      passed ||= output.includes("Inventory capability smoke passed");
    });
    child.once("error", () => {
      failed = true;
    });
    child.once("close", (code) => resolve(!failed && code === 0 && passed));
  });
}
try {
  const initial = await launch(false);
  process.exitCode = initial && (await launch(true)) ? 0 : 1;
} finally {
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
  if (path.dirname(path.resolve(profile)) !== path.resolve(tmpdir())) {
    process.exitCode = 1;
    console.error("Unexpected cleanup target; directory retained");
  } else await rm(profile, { recursive: true });
  console.log(
    `Inventory smoke profile removed. Synthetic layout screenshots retained: ${shots}`,
  );
}
