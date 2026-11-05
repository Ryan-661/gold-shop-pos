// Test-only candidate policy. Never imported by the operational entry.
import { lstatSync, readFileSync, realpathSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const rehearsalSuites = {
  sales: ["initial", "pending", "reopened"],
  "owner-session": [
    "initial",
    "reopened",
    "restore",
    "target",
    "target-reopened",
  ],
  stocktaking: ["initial", "reopened", "restore", "target", "target-reopened"],
  exchange: ["initial", "pending", "restore", "target", "reopened"],
  buyback: ["initial", "pending", "restore", "target", "reopened"],
  pawn: ["prepare", "source", "target", "reopened"],
  books: ["source", "target", "reopened"],
  operations: ["initial", "reopened"],
} as const;
export type RehearsalSuite = keyof typeof rehearsalSuites;
export const syntheticMarker = "consolidated-synthetic-only-v1\n";

export function captureRehearsalArguments(args: readonly string[]) {
  const [flag, suite, root, phase] = args;
  if (
    args.length !== 4 ||
    flag !== "--synthetic-rehearsal" ||
    typeof suite !== "string" ||
    !Object.hasOwn(rehearsalSuites, suite) ||
    !root ||
    !path.isAbsolute(root) ||
    path.dirname(root) !== path.resolve(tmpdir()) ||
    !new RegExp(
      `^pos-${suite === "sales" ? "sale" : suite}-smoke-[a-zA-Z0-9]+$`,
    ).test(path.basename(root)) ||
    !phase ||
    !(rehearsalSuites[suite as RehearsalSuite] as readonly string[]).includes(
      phase,
    )
  )
    throw Error("invalid_synthetic_rehearsal");
  const info = lstatSync(root),
    marker = path.join(root, "synthetic-candidate-v1");
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    path.resolve(realpathSync(root)).toLowerCase() !==
      path.resolve(root).toLowerCase() ||
    !lstatSync(marker).isFile() ||
    lstatSync(marker).isSymbolicLink() ||
    readFileSync(marker, "utf8") !== syntheticMarker
  )
    throw Error("invalid_synthetic_rehearsal");
  rejectLinks(root);
  return { suite: suite as RehearsalSuite, root, phase };
}

function rejectLinks(root: string) {
  for (const name of readdirSync(root)) {
    const file = path.join(root, name),
      info = lstatSync(file);
    if (info.isSymbolicLink()) throw Error("invalid_synthetic_rehearsal");
    if (info.isDirectory()) rejectLinks(file);
    else if (!info.isFile()) throw Error("invalid_synthetic_rehearsal");
  }
}
