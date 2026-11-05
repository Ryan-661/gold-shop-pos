import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, cp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { setTimeout, clearTimeout } from "node:timers";
import {
  rehearsalSuites,
  syntheticMarker,
} from "../electron/rehearsalPolicy.ts";
import { verifySyntheticCandidate } from "./workstation-files.mjs";

const [candidate, digest, evidenceArg] = process.argv.slice(2);
if (process.platform !== "win32" || !candidate || !path.isAbsolute(candidate))
  throw Error("absolute_windows_synthetic_candidate_required");
const manifest = await verifySyntheticCandidate(candidate, digest);
const evidence =
  evidenceArg ??
  (await mkdtemp(path.join(tmpdir(), "pos-consolidated-evidence-")));
if (!path.isAbsolute(evidence))
  throw Error("absolute_evidence_directory_required");
await mkdir(evidence, { recursive: true });
const statePath = path.join(evidence, "run.json");
let state;
try {
  state = JSON.parse(await readFile(statePath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  state = {
    candidate,
    manifestSha256: digest,
    sourceCommit: manifest.sourceCommit,
    startedUtc: new Date().toISOString(),
    roots: {},
    results: [],
  };
}
if (state.manifestSha256 !== digest || state.candidate !== candidate)
  throw Error("resume_artifact_mismatch");
async function save() {
  await writeFile(statePath, JSON.stringify(state, null, 2) + "\n");
}
async function launch(suite, root, phase) {
  return new Promise((resolve) => {
    let output = "",
      failed = false;
    const child = spawn(
      path.join(candidate, "GoldShopPOS-SYNTHETIC.exe"),
      ["--synthetic-rehearsal", suite, root, phase],
      {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: false,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      },
    );
    const timer = setTimeout(() => {
      failed = true;
      child.kill();
    }, 240000);
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (bytes) => {
        const text = bytes.toString();
        output += text;
        process.stdout.write(text);
      });
    child.once("error", () => {
      failed = true;
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      const prefix =
        suite === "sales"
          ? "Jewelry sale smoke passed"
          : `${suite === "owner-session" ? "Owner session" : suite[0].toUpperCase() + suite.slice(1)} smoke passed:${phase}`;
      resolve({
        suite,
        phase,
        code,
        passed: !failed && code === 0 && output.includes(prefix),
        completedUtc: new Date().toISOString(),
        output,
      });
    });
  });
}
for (const [suite, phases] of Object.entries(rehearsalSuites)) {
  let root = state.roots[suite];
  if (!root) {
    root = await mkdtemp(
      path.join(tmpdir(), `pos-${suite === "sales" ? "sale" : suite}-smoke-`),
    );
    await writeFile(
      path.join(root, "synthetic-candidate-v1"),
      syntheticMarker,
      { flag: "wx" },
    );
    state.roots[suite] = root;
    if (suite === "sales") {
      const shots = await mkdtemp(path.join(tmpdir(), "pos-sale-smoke-"));
      await writeFile(
        path.join(shots, "synthetic-candidate-v1"),
        syntheticMarker,
        { flag: "wx" },
      );
      await writeFile(path.join(root, "shots-path.txt"), shots, { flag: "wx" });
      state.saleCaptures = shots;
    }
    await save();
  }
  for (const phase of phases) {
    if (
      state.results.some(
        (r) => r.suite === suite && r.phase === phase && r.passed,
      )
    )
      continue;
    if (state.results.some((r) => r.suite === suite && r.phase === phase))
      throw Error("failed_phase_requires_review_and_fresh_evidence_root");
    await verifySyntheticCandidate(candidate, digest);
    console.log(`Installed synthetic rehearsal: ${suite}/${phase}`);
    const result = await launch(suite, root, phase);
    state.results.push(result);
    await save();
    await verifySyntheticCandidate(candidate, digest);
    if (!result.passed) {
      console.error(
        `Stopped at ${suite}/${phase}; evidence retained: ${evidence}`,
      );
      process.exitCode = 1;
      break;
    }
  }
  if (process.exitCode) break;
}
await cp(
  path.join(candidate, "candidate-manifest.json"),
  path.join(evidence, "candidate-manifest.json"),
);
console.log(
  JSON.stringify({
    evidence,
    passed: !process.exitCode,
    phases: state.results.length,
  }),
);
