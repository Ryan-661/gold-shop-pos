import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import {
  inventory,
  manifestName,
  sha256,
  verifyCandidate,
  verifySyntheticCandidate,
} from "./workstation-files.mjs";

if (process.platform !== "win32" || process.arch !== "x64")
  throw new Error("windows_x64_packaging_only");
const root = process.cwd();
const output = process.argv[2];
const synthetic = process.argv[3] === "--synthetic-rehearsal";
if (process.argv.length !== (synthetic ? 4 : 3))
  throw new Error("invalid_packaging_arguments");
const graph = synthetic ? "dist-rehearsal" : "dist-workstation";
if (!output || !path.isAbsolute(output))
  throw new Error("absolute_fresh_output_directory_required");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const runtime = path.join(root, "node_modules/electron/dist");
const installed = JSON.parse(
  await readFile(path.join(root, "node_modules/electron/package.json"), "utf8"),
);
if (
  installed.version !== pkg.devDependencies.electron ||
  (await readFile(path.join(runtime, "version"), "utf8")).trim() !==
    installed.version
)
  throw new Error("pinned_runtime_mismatch");
// Check the allowlisted source trees before copying; never follow a junction to user data.
for (const directory of [
  runtime,
  path.join(root, "dist"),
  path.join(root, graph),
  path.join(root, "node_modules/@fontsource/noto-sans-myanmar"),
])
  await inventory(directory);
if (!synthetic) await inventory(path.join(root, "dist-owner-setup"));
await mkdir(output); // exclusive destination; no overwrite or cleanup of existing files
for (const name of await readdir(runtime))
  await cp(path.join(runtime, name), path.join(output, name), {
    recursive: true,
    force: false,
    errorOnExist: true,
  });
await rename(
  path.join(output, "electron.exe"),
  path.join(
    output,
    synthetic ? "GoldShopPOS-SYNTHETIC.exe" : "GoldShopPOS.exe",
  ),
);
// Electron's default demo app is never used by the candidate. Its bytes are harmless but unnecessary.
const application = path.join(output, "resources/app");
await mkdir(application);
await cp(path.join(root, "dist"), path.join(application, "dist"), {
  recursive: true,
});
await cp(path.join(root, graph), path.join(application, "dist-electron"), {
  recursive: true,
});
if (!synthetic) {
  await cp(
    path.join(root, "dist-owner-setup"),
    path.join(application, "dist-owner-setup"),
    { recursive: true },
  );
  await writeFile(
    path.join(output, "OwnerSetup.cmd"),
    '@echo off\r\n"%~dp0GoldShopPOS.exe" --owner-setup %*\r\n',
    { flag: "wx" },
  );
  await writeFile(
    path.join(output, "FIRST-RUN.txt"),
    "OFFLINE SUPERVISED OWNER SETUP — POSTING REMAINS DISABLED\r\n" +
      "Keep this whole portable kit together in a fresh versioned directory. No Node/npm installation is needed.\r\n" +
      "1. Close the POS. On the intended owner's Windows account, open OwnerSetup.cmd.\r\n" +
      "2. Review the displayed account and exact application profile. Stop if either is wrong.\r\n" +
      "3. Enter and repeat a private passphrase in that window only. Never put it in command arguments.\r\n" +
      "4. After success, close setup and open GoldShopPOS.exe. Sign in there.\r\n" +
      "An existing owner or inconsistent profile must not be reset, replaced or deleted.\r\n" +
      "Restore an existing protected backup through the supported supervised recovery path instead of enrolling a replacement owner.\r\n" +
      "Enrollment is not permission to enter real opening data, activate posting or perform cutover.\r\n",
    { flag: "wx" },
  );
}
await cp(
  path.join(root, "node_modules/@fontsource/noto-sans-myanmar"),
  path.join(application, "node_modules/@fontsource/noto-sans-myanmar"),
  { recursive: true },
);
await writeFile(
  path.join(application, "package.json"),
  JSON.stringify(
    {
      name: synthetic ? "gold-shop-pos-SYNTHETIC-REHEARSAL" : pkg.name,
      version: pkg.version,
      private: true,
      type: "module",
      main: "dist-electron/entry.js",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const sourceDiff = execFileSync("git", ["diff", "HEAD", "--", "."], {
  maxBuffer: 32 * 1024 * 1024,
});
await writeFile(
  path.join(output, "REHEARSAL-ONLY.txt"),
  (synthetic
    ? "SYNTHETIC TEST DRIVER ONLY — NEVER AN OPERATIONAL RELEASE\nFixed test fixtures; fresh marked temporary profiles only. No normal application launch.\n"
    : "FIRST WORKSTATION CANDIDATE — DEFAULT POSTING DISABLED\n") +
    "Unsigned portable Windows x64 rehearsal package, not an accepted release.\n" +
    "Extract/copy into a new versioned application directory; verify the independent manifest digest before and after use.\n" +
    "Do not copy TEST data or credentials into a real profile. Use the external workstation rehearsal launcher.\n" +
    "No auto-update, Windows installer registration or approved activation. Removing app files must not remove profiles/backups.\n",
);
const manifest = {
  format: synthetic
    ? "gold-shop-synthetic-rehearsal-candidate-v1"
    : "gold-shop-workstation-candidate-v2",
  version: pkg.version,
  electronVersion: installed.version,
  platform: "win32-x64",
  postingCapability: synthetic
    ? "synthetic-fixtures-only"
    : "owner-authorized-operational-v1",
  defaultPosting: "disabled",
  sourceCommit,
  sourceDiffSha256: sha256(sourceDiff),
  // A dirty checkout is explicit. A reviewed commit/fresh build is still required at release freeze.
  sourceStatus: execFileSync("git", ["status", "--porcelain"], {
    encoding: "utf8",
  }),
  sourceFiles: [
    ...(await inventory(path.join(root, "src"))).map((f) => ({
      ...f,
      path: "src/" + f.path,
    })),
    ...(await inventory(path.join(root, "electron"))).map((f) => ({
      ...f,
      path: "electron/" + f.path,
    })),
    ...(await inventory(path.join(root, "scripts"))).map((f) => ({
      ...f,
      path: "scripts/" + f.path,
    })),
  ],
  lockfileSha256: sha256(await readFile(path.join(root, "package-lock.json"))),
  files: await inventory(output),
};
const bytes = JSON.stringify(manifest, null, 2) + "\n";
const digest = sha256(bytes);
await writeFile(path.join(output, manifestName), bytes, { flag: "wx" });
await writeFile(output + ".manifest.sha256", digest + "\n", { flag: "wx" });
await (synthetic ? verifySyntheticCandidate : verifyCandidate)(output, digest);
console.log(
  JSON.stringify({
    candidate: output,
    manifestSha256: digest,
    files: manifest.files.length,
    status: "rehearsal candidate only; no release/cutover",
  }),
);
