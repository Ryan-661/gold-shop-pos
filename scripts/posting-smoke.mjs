import electron from "electron";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { setTimeout, clearTimeout } from "node:timers";
import { verifyCandidate } from "./workstation-files.mjs";
const candidate = process.argv[2],
  digest = process.argv[3];
if (!candidate || !path.isAbsolute(candidate))
  throw new Error("absolute_candidate_required");
await verifyCandidate(candidate, digest);
const root = await mkdtemp(path.join(tmpdir(), "pos-posting-smoke-"));
process.exitCode = 0;
for (const phase of [
  "source",
  "restart",
  "target",
  "target-restart",
  "paused",
  "paused-restart",
  "rehearsal",
]) {
  const passed = await new Promise((resolve) => {
    let good = false,
      tail = "";
    const child = spawn(
      electron,
      [
        "dist-electron/posting-smoke.js",
        "--posting-test-root",
        root,
        "--candidate",
        candidate,
        "--expected-manifest-hash",
        digest,
        phase,
      ],
      {
        stdio: ["ignore", "pipe", "inherit"],
        windowsHide: phase !== "source",
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      },
    );
    const timer = setTimeout(() => child.kill(), 270000);
    child.stdout.on("data", (b) => {
      const s = b.toString();
      process.stdout.write(s);
      tail = (tail + s).slice(-4096);
      good ||= tail.includes(`Posting smoke passed:${phase}`);
    });
    child.once("error", () => {
      good = false;
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve(good && code === 0);
    });
  });
  if (!passed) {
    process.exitCode = 1;
    break;
  }
}
await verifyCandidate(candidate, digest);
console.log(`Synthetic posting evidence retained outside Git: ${root}`);
