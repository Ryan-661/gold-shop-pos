import { afterEach, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  rehearsalMarker,
  workstationRehearsalRoot,
  recoveryWorkerArguments,
  restoredLaunchArguments,
} from "./workstation";

const owned: string[] = [];
afterEach(() => {
  for (const directory of owned.splice(0)) {
    if (path.dirname(directory) !== tmpdir()) throw new Error("unsafe_cleanup");
    rmSync(directory, { recursive: true });
  }
});
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "pos-workstation-rehearsal-"));
  owned.push(root);
  writeFileSync(path.join(root, "synthetic-rehearsal-v1"), rehearsalMarker);
  return root;
}
it("ordinary startup does not redirect a profile", () => {
  expect(workstationRehearsalRoot([], tmpdir())).toBeNull();
});
it("accepts only the explicit marked synthetic namespace across restarts", () => {
  const root = fixture();
  mkdirSync(path.join(root, "gold-shop-pos-v1"));
  expect(
    workstationRehearsalRoot(["--workstation-rehearsal-root", root], tmpdir()),
  ).toBe(root);
});
it.each(["--dev", "--sales-lab", "--workstation-rehearsal-root"])(
  "rejects ambiguous or posting-capable rehearsal arguments: %s",
  (extra) => {
    expect(() =>
      workstationRehearsalRoot(
        ["--workstation-rehearsal-root", fixture(), extra],
        tmpdir(),
      ),
    ).toThrow();
  },
);
it("rejects missing/wrong markers and ordinary or nested directories", () => {
  const root = fixture();
  writeFileSync(path.join(root, "synthetic-rehearsal-v1"), "not-test-data");
  for (const candidate of [
    root,
    tmpdir(),
    path.join(root, "nested"),
    "relative",
  ])
    expect(() =>
      workstationRehearsalRoot(
        ["--workstation-rehearsal-root", candidate],
        tmpdir(),
      ),
    ).toThrow();
});
it("uses a fixed packaged worker and preserves checkout worker launch", () => {
  expect(recoveryWorkerArguments(true, "worker.js", "stage")).toEqual([
    "--protected-recovery-worker",
    "--recovery-stage",
    "stage",
  ]);
  expect(recoveryWorkerArguments(false, "worker.js", "stage")[0]).toBe(
    "worker.js",
  );
});
it("preserves the synthetic namespace on restore relaunch without packaged lab posting", () => {
  expect(
    restoredLaunchArguments(true, "app", "target", true, "test-root"),
  ).toEqual([
    "--recovery-profile",
    "target",
    "--workstation-rehearsal-root",
    "test-root",
  ]);
  expect(restoredLaunchArguments(false, "app", "target", true)).toEqual([
    "app",
    "--recovery-profile",
    "target",
    "--sales-lab",
  ]);
});
