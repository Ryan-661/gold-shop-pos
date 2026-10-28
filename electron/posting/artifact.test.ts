import { afterEach, expect, it } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { manifestDigest, verifyPostingArtifact } from "./artifact";
const owned: string[] = [];
afterEach(() => {
  for (const root of owned.splice(0)) {
    if (
      path.dirname(root) !== tmpdir() ||
      !path.basename(root).startsWith("pos-posting-artifact-")
    )
      throw new Error("unsafe_cleanup");
    rmSync(root, { recursive: true, force: true });
  }
});
function fixture(extra: Record<string, unknown> = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "pos-posting-artifact-"));
  owned.push(root);
  writeFileSync(path.join(root, "program.js"), "synthetic");
  const manifest = {
    format: "gold-shop-workstation-candidate-v2",
    postingCapability: "owner-authorized-operational-v1",
    defaultPosting: "disabled",
    sourceCommit: "1".repeat(40),
    sourceStatus: "",
    sourceDiffSha256: manifestDigest(""),
    files: [
      { path: "program.js", bytes: 9, sha256: manifestDigest("synthetic") },
    ],
    ...extra,
  };
  const bytes = JSON.stringify(manifest);
  writeFileSync(path.join(root, "candidate-manifest.json"), bytes);
  return { root, digest: manifestDigest(bytes) };
}
it("verifies exact content against an independently provided expected manifest hash", () => {
  const f = fixture();
  expect(verifyPostingArtifact(f.root, f.digest).sourceCommit).toBe(
    "1".repeat(40),
  );
  expect(() => verifyPostingArtifact(f.root, "0".repeat(64))).toThrow(
    "artifact_digest",
  );
  expect(() => verifyPostingArtifact(f.root, "")).toThrow("artifact_invalid");
});
it.each([
  { format: "gold-shop-workstation-candidate-v1", livePosting: "disabled" },
  { sourceStatus: " M src/app/App.tsx" },
  { sourceDiffSha256: "0".repeat(64) },
  { defaultPosting: "active" },
  { sourceCommit: "not-a-commit" },
])("rejects ineligible capability/provenance %j", (extra) => {
  const f = fixture(extra);
  expect(() => verifyPostingArtifact(f.root, f.digest)).toThrow(
    "artifact_unapproved",
  );
});
it("rejects missing/extra files and never repairs either the artifact or manifest", () => {
  const f = fixture();
  rmSync(path.join(f.root, "program.js"));
  expect(() => verifyPostingArtifact(f.root, f.digest)).toThrow(
    "artifact_changed",
  );
  writeFileSync(path.join(f.root, "program.js"), "synthetic");
  writeFileSync(path.join(f.root, "extra.txt"), "unexpected");
  expect(() => verifyPostingArtifact(f.root, f.digest)).toThrow(
    "artifact_changed",
  );
  expect(readFileSync(path.join(f.root, "extra.txt"), "utf8")).toBe(
    "unexpected",
  );
});
it("rejects directory junctions instead of following aliases", () => {
  const f = fixture();
  const target = path.join(f.root, "target");
  mkdirSync(target);
  symlinkSync(target, path.join(f.root, "alias"), "junction");
  expect(() => verifyPostingArtifact(f.root, f.digest)).toThrow(
    "artifact_symlink",
  );
});
it("bounds manifest reads before parsing attacker-sized input", () => {
  const f = fixture();
  writeFileSync(
    path.join(f.root, "candidate-manifest.json"),
    " ".repeat(8 * 1024 * 1024 + 1),
  );
  expect(() => verifyPostingArtifact(f.root, f.digest)).toThrow(
    "artifact_manifest",
  );
});
