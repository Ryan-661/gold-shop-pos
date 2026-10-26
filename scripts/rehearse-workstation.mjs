import { mkdtemp, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { verifyCandidate } from "./workstation-files.mjs";
const candidate = process.argv[2],
  digest = process.argv[3];
if (!candidate || !path.isAbsolute(candidate))
  throw new Error("absolute_candidate_required");
await verifyCandidate(candidate, digest);
const root = await mkdtemp(path.join(tmpdir(), "pos-workstation-rehearsal-"));
await writeFile(
  path.join(root, "synthetic-rehearsal-v1"),
  "synthetic-workstation-rehearsal-v1\n",
  { flag: "wx" },
);
console.log(
  `SYNTHETIC ONLY: ${root}\nCandidate files will be checked again after exit. Live posting remains disabled.`,
);
const child = spawn(
  path.join(candidate, "GoldShopPOS.exe"),
  ["--workstation-rehearsal-root", root],
  {
    stdio: "inherit",
    windowsHide: false,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
  },
);
const code = await new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (value) => resolve(value ?? 1));
});
await verifyCandidate(candidate, digest);
console.log(
  `Rehearsal profile retained: ${root}. This same-machine run is not replacement-machine recovery acceptance.`,
);
process.exitCode = code;
