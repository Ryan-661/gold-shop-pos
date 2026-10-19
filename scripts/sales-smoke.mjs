import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";
import console from "node:console";
import electron from "electron";
const profile = await mkdtemp(path.join(tmpdir(), "pos-sale-smoke-")),
  shots = await mkdtemp(path.join(tmpdir(), "pos-sale-layouts-"));
async function launch(phase) {
  return new Promise((resolve) => {
    let passed = false,
      output = "",
      failed = false;
    const child = spawn(
      electron,
      [
        "dist-electron/sales-smoke.js",
        "--sale-test-profile",
        profile,
        "--sale-test-shots",
        shots,
        ...(phase === "reopened"
          ? ["--reopened"]
          : phase === "pending"
            ? ["--pending-restart"]
            : []),
      ],
      {
        stdio: ["ignore", "pipe", "inherit"],
        windowsHide: false,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      },
    );
    child.stdout.on("data", (data) => {
      const text = data.toString();
      process.stdout.write(text);
      output = (output + text).slice(-4096);
      passed ||= output.includes("Jewelry sale smoke passed");
    });
    child.once("error", () => {
      failed = true;
    });
    child.once("close", (code) => resolve(!failed && code === 0 && passed));
  });
}
try {
  process.exitCode =
    (await launch("initial")) &&
    (await launch("pending")) &&
    (await launch("reopened"))
      ? 0
      : 1;
} finally {
  if (
    path.dirname(path.resolve(profile)) !== path.resolve(tmpdir()) ||
    !path.basename(profile).startsWith("pos-sale-smoke-")
  ) {
    process.exitCode = 1;
    console.error("Unsafe cleanup target; synthetic directory retained");
  } else await rm(profile, { recursive: true });
  console.log(`Sale synthetic profile removed; layouts/PDF retained: ${shots}`);
}
