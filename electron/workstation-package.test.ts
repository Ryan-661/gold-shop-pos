import { expect, it } from "vitest";
import { mkdtemp, writeFile, mkdir, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  inventory,
  manifestName,
  sha256,
  verifyCandidate,
  verifySyntheticCandidate,
} from "../scripts/workstation-files.mjs";

it("keeps synthetic artifacts separate from operational candidate verification", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pos-package-verification-"));
  try {
    const manifest = JSON.stringify({
      format: "gold-shop-synthetic-rehearsal-candidate-v1",
      postingCapability: "synthetic-fixtures-only",
      defaultPosting: "disabled",
      files: [],
    });
    await writeFile(path.join(root, manifestName), manifest);
    await expect(verifyCandidate(root, sha256(manifest))).rejects.toThrow(
      "candidate_files_changed",
    );
    await expect(
      verifySyntheticCandidate(root, sha256(manifest)),
    ).resolves.toMatchObject({ postingCapability: "synthetic-fixtures-only" });
    await writeFile(path.join(root, "modified.txt"), "changed");
    await expect(
      verifySyntheticCandidate(root, sha256(manifest)),
    ).rejects.toThrow("candidate_files_changed");
  } finally {
    await rm(root, { recursive: true });
  }
});

it("binds the installed files to an independent digest, rejects changes/extras and never repairs them", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pos-package-verification-"));
  if (path.dirname(root) !== tmpdir()) throw new Error("unsafe_cleanup");
  try {
    await mkdir(path.join(root, "resources"));
    const binary = path.join(root, "resources", "app.js");
    await writeFile(binary, "synthetic candidate");
    const manifest = JSON.stringify({
      format: "gold-shop-workstation-candidate-v1",
      livePosting: "disabled",
      files: await inventory(root),
    });
    await writeFile(path.join(root, manifestName), manifest);
    const expected = sha256(manifest);
    await expect(verifyCandidate(root, expected)).resolves.toMatchObject({
      livePosting: "disabled",
    });
    await expect(verifyCandidate(root, "0".repeat(64))).rejects.toThrow(
      "manifest_digest_mismatch",
    );
    await writeFile(binary, "modified candidate");
    await expect(verifyCandidate(root, expected)).rejects.toThrow(
      "candidate_files_changed",
    );
    expect(await readFile(binary, "utf8")).toBe("modified candidate");
    await writeFile(binary, "synthetic candidate");
    await writeFile(path.join(root, "extra.txt"), "unreviewed file");
    await expect(verifyCandidate(root, expected)).rejects.toThrow(
      "candidate_files_changed",
    );
    await expect(verifyCandidate(root, "")).rejects.toThrow(
      "independent_manifest_digest_required",
    );
  } finally {
    await rm(root, { recursive: true });
  }
});
