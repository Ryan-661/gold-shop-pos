import { app, BrowserWindow, webContents } from "electron";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { runSharedServiceChecks } from "./checks";

// Test-only entry, bundled separately. No normal host, renderer, IPC or SQLite imports.
const directory = process.argv
  .find((arg) => arg.startsWith("--shared-service-dir="))
  ?.slice("--shared-service-dir=".length);
assert(directory && isAbsolute(directory), "Isolated smoke directory required");
const profile = join(directory, "profile");
mkdirSync(profile);
app.setPath("userData", profile);
app.setPath("sessionData", profile);

void app
  .whenReady()
  .then(async () => {
    assert.equal(process.type, "browser");
    assert.equal(process.platform, "win32");
    assert.equal(process.arch, "x64");
    assert.equal(process.versions.electron, "44.7.0");
    const checks = await runSharedServiceChecks();
    assert.deepEqual(BrowserWindow.getAllWindows(), []);
    assert.deepEqual(webContents.getAllWebContents(), []);
    console.log(
      `Shared-service Electron smoke passed: ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, platform: process.platform, architecture: process.arch, checks })}`,
    );
    app.exit(0);
  })
  .catch(() => {
    // Fixed failure output: never dump a source error, credential, request or plan.
    console.error("Shared-service Electron smoke failed");
    app.exit(1);
  });
