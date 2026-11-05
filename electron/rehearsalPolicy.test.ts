import { expect, it } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { captureRehearsalArguments, syntheticMarker } from "./rehearsalPolicy";

it("requires a fixed suite/phase, exact marked temporary root and no extra operational flags", () => {
  const root = mkdtempSync(path.join(tmpdir(), "pos-stocktaking-smoke-"));
  const args = ["--synthetic-rehearsal", "stocktaking", root, "initial"];
  try {
    expect(() => captureRehearsalArguments(args)).toThrow();
    writeFileSync(path.join(root, "synthetic-candidate-v1"), syntheticMarker);
    expect(captureRehearsalArguments(args)).toEqual({
      suite: "stocktaking",
      root,
      phase: "initial",
    });
    for (const invalid of [
      [...args, "--sales-lab"],
      [args[0]!, "__proto__", root, "initial"],
      [args[0]!, "stocktaking", root, "arbitrary"],
      [args[0]!, "stocktaking", path.dirname(root), "initial"],
    ])
      expect(() => captureRehearsalArguments(invalid)).toThrow(
        "invalid_synthetic_rehearsal",
      );
    writeFileSync(path.join(root, "synthetic-candidate-v1"), "wrong");
    expect(() => captureRehearsalArguments(args)).toThrow(
      "invalid_synthetic_rehearsal",
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

it("rejects nested junctions before a harness can open a profile", () => {
  const root = mkdtempSync(path.join(tmpdir(), "pos-stocktaking-smoke-"));
  try {
    writeFileSync(path.join(root, "synthetic-candidate-v1"), syntheticMarker);
    mkdirSync(path.join(root, "owned"));
    symlinkSync(
      path.join(root, "owned"),
      path.join(root, "source"),
      "junction",
    );
    expect(() =>
      captureRehearsalArguments([
        "--synthetic-rehearsal",
        "stocktaking",
        root,
        "initial",
      ]),
    ).toThrow("invalid_synthetic_rehearsal");
  } finally {
    rmSync(root, { recursive: true });
  }
});
