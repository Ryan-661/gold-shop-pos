import {
  spawn,
  type ChildProcess,
  type SpawnOptions,
} from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

interface LaunchDependencies {
  spawnChild(
    executable: string,
    args: readonly string[],
    options: SpawnOptions,
  ): ChildProcess;
  removeDirectory(directory: string): void;
  stdout(text: string): void;
  stderr(text: string): void;
  report(text: string): void;
}

function removeOwnedDirectory(
  directory: string,
  remove: LaunchDependencies["removeDirectory"],
): void {
  // Check the absolute target before recursive removal; no supplied destination.
  if (dirname(resolve(directory)) !== resolve(tmpdir()))
    throw new Error("Unexpected temporary directory");
  remove(directory);
  if (existsSync(directory)) throw new Error("Temporary profile remains");
}

/** Test-only lifecycle. The directory is always created/owned by this invocation. */
export async function launchSharedServiceSmoke(
  executable: string,
  overrides: Partial<LaunchDependencies> = {},
): Promise<0 | 1> {
  const dependencies: LaunchDependencies = {
    spawnChild: spawn,
    removeDirectory: (directory) => rmSync(directory, { recursive: true }),
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
    report: (text) => {
      console.log(text);
    },
    ...overrides,
  };
  const directory = mkdtempSync(join(tmpdir(), "pos-shared-service-electron-"));
  let child: ChildProcess | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let interrupted = false;
  const stop = () => {
    interrupted = true;
    child?.kill();
  };
  let outcome: 0 | 1 = 1;
  try {
    // A synchronous spawn throw still enters finally, with no live child to await.
    child = dependencies.spawnChild(
      executable,
      [
        "dist-electron/shared-service-smoke/main.mjs",
        `--shared-service-dir=${directory}`,
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      },
    );
    const running = child;
    outcome = await new Promise<0 | 1>((done) => {
      let passed = false,
        output = "",
        timedOut = false,
        launchFailed = false;
      running.stdout?.on("data", (data: Buffer) => {
        const text = data.toString();
        dependencies.stdout(text);
        output = (output + text).slice(-16_384);
        passed ||= output.includes("Shared-service Electron smoke passed:");
      });
      running.stderr?.on("data", (data: Buffer) =>
        dependencies.stderr(data.toString()),
      );
      running.once("error", () => {
        launchFailed = true;
        dependencies.report("Cannot launch shared-service Electron smoke");
        // Even an asynchronous launch error must wait for close before cleanup.
      });
      running.once("close", (code) =>
        done(
          code === 0 && passed && !timedOut && !launchFailed && !interrupted
            ? 0
            : 1,
        ),
      );
      timeout = setTimeout(() => {
        timedOut = true;
        running.kill();
      }, 30_000);
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
    });
  } catch {
    dependencies.report("Cannot launch shared-service Electron smoke");
  } finally {
    clearTimeout(timeout);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    try {
      removeOwnedDirectory(directory, dependencies.removeDirectory);
      dependencies.report(
        "Shared-service Electron smoke cleanup passed: isolated profile removed",
      );
    } catch {
      dependencies.report("Shared-service Electron smoke cleanup failed");
      outcome = 1;
    }
  }
  return outcome;
}
