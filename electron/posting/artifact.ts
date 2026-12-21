import { createHash } from "node:crypto";
import * as nodeFs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Electron's patched fs treats .asar files as virtual directories. Artifact identity
// must hash their actual installed bytes, matching the independent Node packager.
const { lstatSync, readdirSync, readFileSync, realpathSync } = process.versions
  .electron
  ? (createRequire(import.meta.url)("original-fs") as typeof nodeFs)
  : nodeFs;

export interface VerifiedPostingArtifact {
  readonly sourceCommit: string;
}
export interface InstalledPostingArtifact extends VerifiedPostingArtifact {
  readonly digest: string;
}
const ignoredOsMetadata = new Set(["thumbs.db", "desktop.ini", ".ds_store"]);
export const manifestDigest = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

/** Full content checks at explicit checkpoints. No size/mtime authorization cache. */
export function verifyPostingArtifact(
  root: string,
  expected: string,
): VerifiedPostingArtifact {
  if (!/^[a-f0-9]{64}$/.test(expected) || !path.isAbsolute(root))
    throw new Error("artifact_invalid");
  if (
    path.resolve(realpathSync(root)).toLowerCase() !==
    path.resolve(root).toLowerCase()
  )
    throw new Error("artifact_alias");
  const inventory: { path: string; bytes: number; sha256: string }[] = [];
  let total = 0;
  const visit = (relative: string, depth: number) => {
    if (depth > 12) throw new Error("artifact_limit");
    const absolute = path.join(root, relative),
      info = lstatSync(absolute);
    if (info.isSymbolicLink() || !info.isDirectory())
      throw new Error("artifact_directory");
    for (const name of readdirSync(absolute).sort()) {
      const child = path.join(relative, name),
        file = path.join(root, child),
        stat = lstatSync(file);
      if (stat.isSymbolicLink()) throw new Error("artifact_symlink");
      if (stat.isDirectory()) visit(child, depth + 1);
      else if (stat.isFile()) {
        if (
          child === "candidate-manifest.json" ||
          ignoredOsMetadata.has(name.toLowerCase())
        )
          continue;
        total += stat.size;
        if (
          inventory.length >= 4096 ||
          total > 1024 * 1024 * 1024 ||
          stat.size > 512 * 1024 * 1024
        )
          throw new Error("artifact_limit");
        const bytes = readFileSync(file);
        if (bytes.length !== stat.size) throw new Error("artifact_changed");
        inventory.push({
          path: child.split(path.sep).join("/"),
          bytes: bytes.length,
          sha256: manifestDigest(bytes),
        });
      } else throw new Error("artifact_file");
    }
  };
  const manifestPath = path.join(root, "candidate-manifest.json"),
    info = lstatSync(manifestPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 8 * 1024 * 1024)
    throw new Error("artifact_manifest");
  const bytes = readFileSync(manifestPath);
  if (manifestDigest(bytes) !== expected) throw new Error("artifact_digest");
  const m = JSON.parse(bytes.toString("utf8")) as Record<string, unknown>;
  if (
    m.format !== "gold-shop-workstation-candidate-v2" ||
    m.postingCapability !== "owner-authorized-operational-v1" ||
    m.defaultPosting !== "disabled" ||
    m.sourceStatus !== "" ||
    m.sourceDiffSha256 !== manifestDigest("") ||
    typeof m.sourceCommit !== "string" ||
    !/^[a-f0-9]{40}$/.test(m.sourceCommit)
  )
    throw new Error("artifact_unapproved");
  visit("", 0);
  if (
    JSON.stringify(inventory) !== JSON.stringify(m.files) ||
    manifestDigest(readFileSync(manifestPath)) !== expected
  )
    throw new Error("artifact_changed");
  return { sourceCommit: m.sourceCommit };
}

/** Reads the installed candidate manifest and verifies every listed file once against it. */
export function inspectInstalledArtifact(
  root: string,
): InstalledPostingArtifact {
  if (!path.isAbsolute(root)) throw new Error("artifact_invalid");
  if (
    path.resolve(realpathSync(root)).toLowerCase() !==
    path.resolve(root).toLowerCase()
  )
    throw new Error("artifact_alias");
  const manifestPath = path.join(root, "candidate-manifest.json"),
    info = lstatSync(manifestPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 8 * 1024 * 1024)
    throw new Error("artifact_manifest");
  const digest = manifestDigest(readFileSync(manifestPath));
  const verified = verifyPostingArtifact(root, digest);
  return { digest, sourceCommit: verified.sourceCommit };
}
