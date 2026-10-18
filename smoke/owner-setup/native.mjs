import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import process from "node:process";
import console from "node:console";
import { Buffer } from "node:buffer";
import { setTimeout, clearTimeout } from "node:timers";
import { finished } from "node:stream/promises";
import electron from "electron";
import { launchOwnerEnrollment } from "../../electron/rates/ownerSetupProtocol.ts";

// Test-only wrapper redirects appData before importing the ACTUAL built setup
// entry. No normal setup/startup option accepts a caller-controlled profile.
const root = await mkdtemp(path.join(tmpdir(), "pos-owner-setup-native-"));
assert.equal(path.dirname(root), path.resolve(tmpdir()));
const entry = pathToFileURL(
  path.resolve("dist-electron/rate-owner-setup.js"),
).href;
const synthetic = "synthetic-native-enrollment-only-482!";
const burmese = "မြန်မာစမ်းသပ်စကားဝှက်-၄၈၂";
let cases = 0;
let runtimePrinted = false;
async function fixture(name, expectedInput) {
  const directory = path.join(root, name);
  const appData = path.join(directory, "appdata");
  await mkdir(appData, { recursive: true });
  const wrapper = path.join(directory, "entry.mjs");
  await writeFile(
    wrapper,
    `import {app} from 'electron';
import {DatabaseSync} from 'node:sqlite';
app.setPath('appData', ${JSON.stringify(appData)});
${expectedInput === undefined ? "" : `process.once('message',value=>console.log(value===${JSON.stringify(expectedInput)}?'OWNER_SETUP_INPUT_EXACT':'OWNER_SETUP_INPUT_MISMATCH'));`}
const db=new DatabaseSync(':memory:');
console.log('OWNER_SETUP_RUNTIME '+JSON.stringify({electron:process.versions.electron,node:process.versions.node,sqlite:db.prepare('SELECT sqlite_version() AS version').get().version}));db.close();
void import(${JSON.stringify(entry)});
`,
  );
  return { wrapper, profile: path.join(appData, "gold-shop-pos-dev-v1") };
}
function capturedSpawn(onChild) {
  return (executable, args, options) => {
    const child = spawn(executable, args, {
      ...options,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("close", () => {
      assert.ok(
        !output.includes(synthetic) && !output.includes(burmese),
        "No synthetic secrets in subprocess diagnostics",
      );
      if (!runtimePrinted) {
        const line = output
          .split(/\r?\n/)
          .find((line) => line.startsWith("OWNER_SETUP_RUNTIME "));
        if (line) {
          console.log(line);
          runtimePrinted = true;
        }
      }
    });
    onChild?.(child);
    return child;
  };
}
async function invoke(f, passphrase, options = {}) {
  return launchOwnerEnrollment(passphrase, electron, [f.wrapper, "--dev"], {
    spawnChild: capturedSpawn(options.onChild),
    timeoutMs: 20000,
  });
}
async function raw(
  f,
  value,
  { delay = 0, disconnect = false, stdinChunks } = {},
) {
  return new Promise((resolve) => {
    const ipc = stdinChunks === undefined;
    const child = spawn(electron, [f.wrapper, "--dev"], {
      stdio: ["pipe", "pipe", "pipe", ...(ipc ? ["ipc"] : [])],
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
    });
    let output = "",
      result;
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.stdin.on("error", () => {});
    if (ipc) child.stdin.end();
    const timer = setTimeout(() => child.kill(), 20000);
    child.on("error", () => {
      result = "spawn_failed";
    });
    child.on("message", (message) => {
      if (message.code === "setup_ready") {
        if (disconnect) child.disconnect();
        else setTimeout(() => child.send(value, () => {}), delay);
      } else result = message.code;
    });
    if (stdinChunks) {
      // Exercise the old Windows stdin path with EOF and delayed, byte-split
      // Burmese JSON. It must fail closed, never fall back to an empty secret.
      void (async () => {
        for (const chunk of stdinChunks) {
          await new Promise((resolve) => setTimeout(resolve, 2));
          if (child.stdin.destroyed) break;
          child.stdin.write(chunk);
        }
        child.stdin.end();
      })();
    }
    child.on("exit", async (code) => {
      clearTimeout(timer);
      child.stdin.destroy();
      await Promise.all([finished(child.stdout), finished(child.stderr)]);
      assert.ok(
        !output.includes(synthetic) && !output.includes(burmese),
        "No secret diagnostics",
      );
      resolve({ code, result, output });
    });
  });
}
async function snapshot(f) {
  return Promise.all(
    ["owner-enrolled-v1", "rates-v1.sqlite", "unrelated.txt"].map((name) =>
      readFile(path.join(f.profile, name)),
    ),
  );
}
async function unchanged(f, before) {
  const after = await snapshot(f);
  // A failed assertion must not dump SQLite bytes containing synthetic hashes.
  assert.ok(
    after.every((bytes, index) => bytes.equals(before[index])),
    "Existing enrollment files unchanged",
  );
}
async function passed(label) {
  cases++;
  console.log(`PASS ${label}`);
}
try {
  const valid = await fixture("first");
  assert.equal(await invoke(valid, synthetic), "setup_success");
  await writeFile(
    path.join(valid.profile, "unrelated.txt"),
    "preserve unrelated data",
  );
  const before = await snapshot(valid);
  assert.equal(
    await invoke(valid, "another-synthetic-private-passphrase"),
    "setup_already_enrolled",
  );
  await unchanged(valid, before);
  await passed(
    "real subprocess enrollment and unchanged existing credentials/files",
  );

  const unicode = await fixture("unicode-delayed", burmese);
  const unicodeResult = await raw(unicode, burmese, { delay: 250 });
  assert.equal(unicodeResult.result, "setup_success");
  assert.ok(
    unicodeResult.output.includes("OWNER_SETUP_INPUT_EXACT"),
    "Exact Burmese input reached the real setup process",
  );
  // Reopen and reject replacement through the real entry, preserving bytes.
  await writeFile(
    path.join(unicode.profile, "unrelated.txt"),
    "unicode sentinel",
  );
  const unicodeBefore = await snapshot(unicode);
  assert.equal(await invoke(unicode, burmese), "setup_already_enrolled");
  await unchanged(unicode, unicodeBefore);
  await passed(
    "delayed Burmese UTF-8 through the private Windows subprocess channel",
  );

  for (const [name, value, expected] of [
    ["invalid-type", { passphrase: synthetic }, "setup_input_invalid"],
    ["short", "😀".repeat(14), "setup_passphrase_short"],
    ["oversize", "က".repeat(342), "setup_passphrase_large"],
  ]) {
    const f = await fixture(name);
    const result = await raw(f, value);
    assert.equal(result.code, 1);
    assert.equal(result.result, expected);
    await assert.rejects(readFile(path.join(f.profile, "rates-v1.sqlite")), {
      code: "ENOENT",
    });
    await passed(name);
  }
  for (const [name, options] of [
    ["disconnected-before-input", { disconnect: true }],
    ["legacy-stdin-immediate-eof", { stdinChunks: [] }],
    [
      "legacy-stdin-delayed-chunked-utf8",
      {
        stdinChunks: [...Buffer.from(JSON.stringify(burmese))].map((byte) =>
          Buffer.from([byte]),
        ),
      },
    ],
    ["legacy-stdin-invalid-json", { stdinChunks: [Buffer.from("{invalid")] }],
  ]) {
    const f = await fixture(name);
    const result = await raw(f, synthetic, options);
    assert.equal(result.code, 1);
    assert.ok(result.output.includes("setup_input_missing"));
    await assert.rejects(readFile(path.join(f.profile, "rates-v1.sqlite")), {
      code: "ENOENT",
    });
    await passed(name);
  }
  const inconsistent = await fixture("inconsistent");
  await mkdir(inconsistent.profile, { recursive: true });
  await writeFile(
    path.join(inconsistent.profile, "owner-enrolled-v1"),
    "synthetic existing marker",
  );
  await writeFile(
    path.join(inconsistent.profile, "rates-v1.sqlite"),
    Buffer.alloc(0),
  );
  await writeFile(
    path.join(inconsistent.profile, "unrelated.txt"),
    "do not repair",
  );
  const inconsistentBefore = await snapshot(inconsistent);
  assert.equal(
    await invoke(inconsistent, synthetic),
    "setup_storage_unavailable",
  );
  await unchanged(inconsistent, inconsistentBefore);
  await passed(
    "incomplete enrollment rejects without resetting existing files",
  );

  const busy = await fixture("single-instance");
  const holderEntry = path.join(path.dirname(busy.wrapper), "holder.mjs");
  await writeFile(
    holderEntry,
    `import {app} from 'electron';
app.setPath('userData', ${JSON.stringify(busy.profile)});
if (!app.requestSingleInstanceLock()) app.exit(2);
app.whenReady().then(()=>process.send({code:'holder_ready'}));
`,
  );
  const holder = spawn(electron, [holderEntry], {
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
  });
  const holderExited = new Promise((resolve) => holder.once("exit", resolve));
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("holder_startup_timeout")),
        10000,
      );
      holder.once("error", () => {
        clearTimeout(timer);
        reject(new Error("holder_startup_failed"));
      });
      holder.once("message", (message) => {
        clearTimeout(timer);
        if (message.code === "holder_ready") resolve();
        else reject(new Error("holder_invalid_status"));
      });
    });
    assert.equal(await invoke(busy, synthetic), "setup_busy");
    await assert.rejects(readFile(path.join(busy.profile, "rates-v1.sqlite")), {
      code: "ENOENT",
    });
  } finally {
    holder.kill();
    await holderExited;
  }
  await passed(
    "single-instance rejection before any credential is sent or database opened",
  );
  console.log(
    `Owner setup native smoke passed: ${cases} cases; synthetic temporary profiles only.`,
  );
} finally {
  // Exact mkdtemp-owned root only. No normal owner profile path is a target.
  assert.equal(path.dirname(root), path.resolve(tmpdir()));
  assert.ok(path.basename(root).startsWith("pos-owner-setup-native-"));
  await rm(root, { recursive: true });
}
