// External test driver only. Never copied into the normal application package.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, mkdir, cp } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { setTimeout, clearTimeout } from "node:timers";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { fileURLToPath } from "node:url";
import { verifyCandidate, inventory } from "./workstation-files.mjs";
import { delay, createAuthCooldownTracker } from "./first-run-auth.mjs";

export class SmokeFailure extends Error {}

/** Sign in through the owner session UI after waiting out UI lock settle and auth cooldown. */
export async function runOwnerSignIn({
  window,
  secret,
  authCooldown,
  until,
  check,
}) {
  await window.send("Page.bringToFront");
  await until(
    () =>
      window.evaluate("!!document.querySelector('#owner-session-passphrase')"),
    "signin_form_timeout",
  );
  // Let the lock event reach React before typing and honor the persisted auth cooldown.
  await authCooldown.waitUntilReady();
  await window.evaluate(
    `(()=>{const i=document.querySelector('#owner-session-passphrase');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(secret)});i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  );
  await until(
    () =>
      window.evaluate(
        "!document.querySelector('#owner-session-sign-in').disabled",
      ),
    "signin_input_timeout",
  );
  authCooldown.markAttempt();
  try {
    await window.evaluate(
      "document.querySelector('#owner-session-sign-in').click()",
    );
    await until(async () => {
      if (
        await window.evaluate(
          "!!document.querySelector('.owner-sign-in [role=alert]')",
        )
      )
        throw new SmokeFailure("signin_denied");
      return (await window.evaluate("window.ownerSession.status()"))?.active;
    }, "signin_timeout");
  } finally {
    authCooldown.markAttempt();
  }
  check(
    await window.evaluate(
      "!document.querySelector('#owner-session-passphrase')",
    ),
    "signin_secret_not_cleared",
  );
}

/** Run the full packaged first-run workstation smoke against a verified candidate kit. */
export async function main(argv = process.argv) {
  const source = argv[2],
    digest = argv[3],
    output = argv[4];
  if (
    process.platform !== "win32" ||
    !path.isAbsolute(source ?? "") ||
    !path.isAbsolute(output ?? "")
  )
    throw new SmokeFailure("invalid_first_run_smoke_arguments");
  const manifest = await verifyCandidate(source, digest);
  await mkdir(output); // exclusive invocation-owned evidence, never overwrite
  const installed = path.join(output, "Installed kit with spaces");
  await cp(source, installed, {
    recursive: true,
    force: false,
    errorOnExist: true,
  });
  await verifyCandidate(installed, digest);
  const root = await mkdtemp(path.join(tmpdir(), "pos-workstation-rehearsal-"));
  await writeFile(
    path.join(root, "synthetic-rehearsal-v1"),
    "synthetic-workstation-rehearsal-v1\n",
    { flag: "wx" },
  );
  const target = path.join(root, "gold-shop-pos-v1");
  // Generated only in this driver; never output, persisted, passed in argv or shipped.
  const secret = "စမ်းသပ်" + randomBytes(24).toString("hex");
  const results = [],
    running = new Set(),
    authCooldown = createAuthCooldownTracker();
  let stage = "start";
  function check(value, name) {
    if (!value) throw new SmokeFailure(name);
  }
  function passed(name, details = {}) {
    results.push({ name, ...details });
    console.log(name);
  }
  async function until(fn, name) {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      const value = await fn();
      if (value) return value;
      await delay(80);
    }
    throw new SmokeFailure(name);
  }
  async function launch(setup = false) {
    const args = [
      "--workstation-rehearsal-root",
      root,
      "--remote-debugging-port=0",
    ];
    const child = setup
      ? spawn(
          process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe",
          [
            "/d",
            "/s",
            "/c",
            `""${path.join(installed, "OwnerSetup.cmd")}" --workstation-rehearsal-root "${root}" --remote-debugging-port=0"`,
          ],
          {
            windowsVerbatimArguments: true,
            cwd: output,
            windowsHide: true,
            env: cleanEnvironment(),
            stdio: ["ignore", "pipe", "pipe"],
          },
        )
      : spawn(path.join(installed, "GoldShopPOS.exe"), args, {
          cwd: output,
          windowsHide: true,
          env: cleanEnvironment(),
          stdio: ["ignore", "pipe", "pipe"],
        });
    let stderr = "",
      exit;
    const done = new Promise((resolve) => {
      child.once("error", () => {
        exit = -1;
        resolve(-1);
      });
      child.once("exit", (code) => {
        exit = code ?? -1;
        resolve(exit);
      });
    });
    child.stderr.on("data", (data) => {
      stderr = (stderr + data.toString()).slice(-16000);
    });
    child.stdout.resume(); // never log raw subprocess output
    const processInfo = {
      child,
      done,
      get exit() {
        return exit;
      },
    };
    running.add(processInfo);
    const port = await until(() => {
      const found = stderr.match(
        /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//,
      );
      if (exit !== undefined)
        throw new SmokeFailure("process_exited_before_window");
      return found?.[1];
    }, "debug_endpoint_timeout");
    const page = await until(async () => {
      const pages = await (
        await globalThis.fetch(`http://127.0.0.1:${port}/json/list`)
      ).json();
      return pages.find(
        (p) => p.type === "page" && p.url.startsWith("pos://app"),
      );
    }, "local_window_timeout");
    const socket = new globalThis.WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    let id = 0;
    const pending = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      const handler = pending.get(message.id);
      if (handler) {
        pending.delete(message.id);
        clearTimeout(handler.timer);
        if (message.error) handler.reject(new SmokeFailure("cdp_failed"));
        else handler.resolve(message.result);
      }
    };
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const key = ++id;
        const timer = setTimeout(() => {
          pending.delete(key);
          reject(new SmokeFailure("cdp_timeout"));
        }, 20000);
        pending.set(key, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: key, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails)
        throw new SmokeFailure("renderer_evaluation_failed");
      return result.result.value;
    }
    async function close() {
      await evaluate("window.close()");
      const code = await Promise.race([
        done,
        delay(15000).then(() => {
          throw new SmokeFailure("normal_close_timeout");
        }),
      ]);
      socket.close();
      running.delete(processInfo);
      check(code === 0, "nonzero_normal_exit");
      check(
        !stderr.includes("Object has been destroyed") &&
          !stderr.includes("JavaScript error"),
        "shutdown_exception",
      );
    }
    async function screenshot(name, width = 1280) {
      check(
        await evaluate(
          "![...document.querySelectorAll('input[type=password]')].some(i=>i.value)",
        ),
        "screenshot_secret_guard",
      );
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await delay(160);
      const image = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        path.join(output, name + ".png"),
        Buffer.from(image.data, "base64"),
        { flag: "wx" },
      );
    }
    return { evaluate, send, close, screenshot, processInfo };
  }
  function cleanEnvironment() {
    return {
      ...process.env,
      PATH: `${process.env.SystemRoot}\\System32`,
      NODE_PATH: undefined,
      NODE_OPTIONS: undefined,
      ELECTRON_RUN_AS_NODE: undefined,
    };
  }
  async function setupReady(window, expected) {
    await until(
      async () =>
        (await window.evaluate("window.ownerSetup?.inspect()"))?.code ===
        expected,
      "setup_state_timeout",
    );
    const info = await window.evaluate("window.ownerSetup.inspect()");
    check(
      info.profile.toLowerCase() === target.toLowerCase(),
      "incorrect_profile",
    );
    check(
      await window.evaluate(
        "window.ownerSession===undefined && window.inventory===undefined",
      ),
      "setup_privilege_surface",
    );
    return info;
  }
  async function enroll(window, value, repeat = value) {
    await window.evaluate(
      `(()=>{document.querySelector('#setup-passphrase').value=${JSON.stringify(value)};document.querySelector('#setup-repeat').value=${JSON.stringify(repeat)};document.querySelector('#setup-reviewed').checked=true;document.querySelector('form').requestSubmit()})()`,
    );
    await until(
      () => window.evaluate("!document.querySelector('fieldset').disabled"),
      "enrollment_timeout",
    );
    check(
      await window.evaluate(
        "![...document.querySelectorAll('input[type=password]')].some(i=>i.value)",
      ),
      "setup_password_not_cleared",
    );
  }
  async function signIn(window) {
    await runOwnerSignIn({ window, secret, authCooldown, until, check });
  }
  async function profileFiles() {
    // Profile hashes remain local evidence; never emit credentials/verifier contents.
    return inventory(target);
  }
  try {
    stage = "bundled_runtime";
    const runtime = JSON.parse(
      execFileSync(
        path.join(installed, "GoldShopPOS.exe"),
        ["-p", "JSON.stringify(process.versions)"],
        {
          encoding: "utf8",
          cwd: output,
          windowsHide: true,
          env: { ...cleanEnvironment(), ELECTRON_RUN_AS_NODE: "1" },
        },
      ),
    );
    check(
      runtime.electron === manifest.electronVersion,
      "runtime_version_mismatch",
    );
    passed(stage, {
      electron: runtime.electron,
      node: runtime.node,
      chromium: runtime.chrome,
      sqlite: runtime.sqlite,
    });

    stage = "offline_setup";
    let window = await launch(true);
    await setupReady(window, "ready");
    await window.send("Network.enable");
    await window.send("Network.setCacheDisabled", { cacheDisabled: true });
    await window.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await window.send("Page.reload", { ignoreCache: true });
    await setupReady(window, "ready");
    const versions = await window.evaluate("navigator.userAgent");
    await window.screenshot("setup-en-desktop");
    await window.screenshot("setup-en-narrow", 390);
    await window.evaluate("document.querySelector('button[lang=my]').click()");
    await window.screenshot("setup-my-desktop", 1280);
    await window.screenshot("setup-my-narrow", 390);
    check(
      await window.evaluate("document.documentElement.scrollWidth<=innerWidth"),
      "setup_horizontal_overflow",
    );
    await window.evaluate("document.querySelector('button[lang=en]').click()");
    await enroll(window, "short");
    check(
      (
        await window.evaluate(
          "document.querySelector('#setup-status').textContent",
        )
      ).includes("at least 15"),
      "short_input_not_rejected",
    );
    await enroll(window, secret, secret + "different");
    check(
      (
        await window.evaluate(
          "document.querySelector('#setup-status').textContent",
        )
      ).includes("do not match"),
      "mismatch_not_rejected",
    );
    await enroll(window, "က".repeat(342));
    check(
      (
        await window.evaluate(
          "document.querySelector('#setup-status').textContent",
        )
      ).includes("at most 1,024"),
      "oversize_not_rejected",
    );
    passed(stage, {
      profile: target,
      browser: versions,
      wrapper: "OwnerSetup.cmd",
      network: "CDP offline with cache disabled; PATH limited to System32",
    });

    stage = "setup_excludes_normal_app";
    const blocked = spawn(
      path.join(installed, "GoldShopPOS.exe"),
      ["--workstation-rehearsal-root", root],
      {
        cwd: output,
        env: cleanEnvironment(),
        stdio: "ignore",
        windowsHide: true,
      },
    );
    const blockedCode = await Promise.race([
      new Promise((resolve) => blocked.once("exit", resolve)),
      delay(10000).then(() => {
        blocked.kill();
        throw new SmokeFailure("singleton_not_exclusive");
      }),
    ]);
    check(blockedCode === 0, "blocked_normal_exit");
    await setupReady(window, "ready");
    passed(stage);

    stage = "first_enrollment";
    await enroll(window, secret);
    await setupReady(window, "setup_already_enrolled");
    check(
      (
        await window.evaluate(
          "document.querySelector('#setup-status').textContent",
        )
      ).includes("Owner enrolled"),
      "missing_success_evidence",
    );
    check(
      await window.evaluate("document.querySelector('form').hidden"),
      "successful_form_still_available",
    );
    await window.close();
    const original = await profileFiles();
    passed(stage);

    stage = "repeat_preservation";
    window = await launch(true);
    await setupReady(window, "setup_already_enrolled");
    const repeat = await window.evaluate(
      `window.ownerSetup.enroll({profile:${JSON.stringify(target)},passphrase:${JSON.stringify(secret + "other")},repeat:${JSON.stringify(secret + "other")},reviewed:true})`,
    );
    check(repeat.code === "setup_already_enrolled", "repeat_not_denied");
    await window.close();
    check(
      JSON.stringify(original) === JSON.stringify(await profileFiles()),
      "repeat_modified_profile",
    );
    passed(stage, { unchangedFiles: original.length });

    stage = "normal_signin_routine_lock";
    window = await launch();
    await until(
      () => window.evaluate("!!window.ownerSession"),
      "normal_api_timeout",
    );
    let status = await window.evaluate("window.ownerSession.status()");
    check(
      status.enrolled && !status.active,
      "wrong_normal_profile_or_auto_login",
    );
    check(
      await window.evaluate("window.ownerSetup===undefined"),
      "normal_has_enrollment_bridge",
    );
    await window.send("Network.enable");
    await window.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await window.send("Page.reload", { ignoreCache: true });
    await signIn(window);
    const routine = await window.evaluate(
      "Promise.all([window.inventory.list({search:'',after:null}),window.goldRates.read(),window.operationalPosting.status(),window.jewelrySales.enabled()])",
    );
    check(
      routine.slice(0, 3).every((r) => r.ok) &&
        routine[0].value.items.length === 0,
      "routine_session_denied",
    );
    check(
      routine[2].value.state === "disabled" &&
        !routine[2].value.effective &&
        routine[3] === false,
      "posting_enabled",
    );
    await window.evaluate(
      "document.querySelector('#owner-session-lock').click()",
    );
    await until(
      async () =>
        !(await window.evaluate("window.ownerSession.status()")).active,
      "lock_timeout",
    );
    check(
      await window.evaluate(
        "document.querySelector('.owner-session-content').hidden",
      ),
      "lock_data_visible",
    );
    const denied = await window.evaluate(
      "window.inventory.list({search:'',after:null})",
    );
    check(
      !denied.ok && denied.error === "authorization_denied",
      "locked_read_allowed",
    );
    passed(stage, {
      automaticLogin: false,
      posting: "disabled",
      routineCredentialPrompts: 0,
    });

    stage = "normal_excludes_setup";
    const busy = await launch(true);
    await setupReady(busy, "setup_busy");
    check(
      await busy.evaluate("document.querySelector('form').hidden"),
      "busy_setup_enabled",
    );
    await busy.close();
    passed(stage);

    stage = "normal_restart";
    await signIn(window);
    await window.close();
    window = await launch();
    await until(
      () => window.evaluate("!!window.ownerSession"),
      "restart_api_timeout",
    );
    status = await window.evaluate("window.ownerSession.status()");
    check(status.enrolled && !status.active, "restart_kept_session");
    await signIn(window);
    const posting = await window.evaluate("window.operationalPosting.status()");
    check(
      posting.ok &&
        posting.value.state === "disabled" &&
        !posting.value.effective,
      "restart_posting_enabled",
    );
    await window.screenshot("normal-signed-in-desktop");
    await window.close();
    passed(stage, { normalExit: true, freshSignInRequired: true });

    stage = "artifact_integrity";
    await verifyCandidate(installed, digest);
    await verifyCandidate(source, digest);
    const evidence = {
      result: "passed",
      sourceCommit: manifest.sourceCommit,
      sourceStatus: manifest.sourceStatus,
      manifestSha256: digest,
      installed,
      root,
      automatedWindowsAccount: process.env.USERNAME,
      scope:
        "fresh isolated application profile on current Windows account, not fresh OS account",
      results,
      artifacts: await inventory(output),
    };
    await writeFile(
      path.join(output, "result.json"),
      JSON.stringify(evidence, null, 2) + "\n",
      { flag: "wx" },
    );
    passed(stage, { manifestSha256: digest });
  } catch (error) {
    const code =
      error instanceof SmokeFailure ? error.message : "first_run_check_failed";
    await writeFile(
      path.join(output, "failure.json"),
      JSON.stringify({ stage, code, passed: results }) + "\n",
      { flag: "wx" },
    );
    // Only invocation-owned children. Failure cleanup is force termination, never normal-exit evidence.
    for (const item of running) {
      if (item.exit === undefined && Number.isInteger(item.child.pid)) {
        try {
          execFileSync(
            path.join(process.env.SystemRoot, "System32/taskkill.exe"),
            ["/PID", String(item.child.pid), "/T", "/F"],
            { stdio: "ignore", windowsHide: true },
          );
        } catch {
          /* No raw process error or request data in evidence. */
        }
      }
    }
    console.error("first_run_check_failed:" + stage + ":" + code);
    process.exitCode = 1;
  }
}

function isMainEntry() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const resolvedEntry = path.resolve(entry);
    const resolvedSelf = path.resolve(fileURLToPath(import.meta.url));
    return process.platform === "win32"
      ? resolvedEntry.toLowerCase() === resolvedSelf.toLowerCase()
      : resolvedEntry === resolvedSelf;
  } catch {
    return false;
  }
}

if (isMainEntry()) {
  await main();
}
