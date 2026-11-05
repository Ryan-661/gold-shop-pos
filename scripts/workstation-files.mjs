import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const manifestName = "candidate-manifest.json";
export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

export async function inventory(root, relative = "") {
  const rootInfo = await lstat(path.join(root, relative));
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory())
    throw new Error("candidate_symlink_or_directory_rejected");
  const entries = [];
  for (const name of (await readdir(path.join(root, relative))).sort()) {
    const file = path.join(relative, name);
    const info = await lstat(path.join(root, file));
    if (info.isSymbolicLink()) throw new Error("candidate_symlink_rejected");
    if (info.isDirectory()) entries.push(...(await inventory(root, file)));
    else if (info.isFile()) {
      if (file === manifestName) continue;
      entries.push({
        path: file.split(path.sep).join("/"),
        bytes: info.size,
        sha256: sha256(await readFile(path.join(root, file))),
      });
    } else throw new Error("candidate_special_file_rejected");
  }
  return entries;
}

/** Independent expected manifest digest; no rebuild, repair or implicit acceptance. */
export async function verifyCandidate(root, expectedDigest) {
  return verifyFiles(root, expectedDigest, false);
}

// A separate verifier prevents test fixtures being accepted as an operational artifact.
export async function verifySyntheticCandidate(root, expectedDigest) {
  return verifyFiles(root, expectedDigest, true);
}

async function verifyFiles(root, expectedDigest, synthetic) {
  if (!/^[a-f0-9]{64}$/.test(expectedDigest ?? ""))
    throw new Error("independent_manifest_digest_required");
  const info = await lstat(root);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new Error("invalid_candidate_directory");
  const manifestPath = path.join(root, manifestName);
  if ((await lstat(manifestPath)).isSymbolicLink())
    throw new Error("candidate_symlink_rejected");
  const bytes = await readFile(manifestPath);
  if (sha256(bytes) !== expectedDigest)
    throw new Error("manifest_digest_mismatch");
  const manifest = JSON.parse(bytes.toString("utf8"));
  if (
    !(synthetic
      ? manifest.format === "gold-shop-synthetic-rehearsal-candidate-v1" &&
        manifest.postingCapability === "synthetic-fixtures-only" &&
        manifest.defaultPosting === "disabled"
      : (manifest.format === "gold-shop-workstation-candidate-v1" &&
          manifest.livePosting === "disabled") ||
        (manifest.format === "gold-shop-workstation-candidate-v2" &&
          manifest.postingCapability === "owner-authorized-operational-v1" &&
          manifest.defaultPosting === "disabled")) ||
    JSON.stringify(await inventory(root)) !== JSON.stringify(manifest.files)
  )
    throw new Error("candidate_files_changed");
  return manifest;
}
