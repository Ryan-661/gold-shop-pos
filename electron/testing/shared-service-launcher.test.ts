import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { launchSharedServiceSmoke } from "../../smoke/shared-service/launcher";

const owned = new Set<string>();
const sentinels = new Set<string>();
const marker = "Shared-service Electron smoke passed:";

afterEach(() => {
  vi.useRealTimers();
  for (const directory of owned) {
    // Only exact paths captured from this test's own mkdtemp/spawn invocation.
    expect(dirname(resolve(directory))).toBe(resolve(tmpdir()));
    expect(basename(directory)).toMatch(/^pos-shared-service-electron-/);
    rmSync(directory, { recursive: true, force: true });
  }
  owned.clear();
  for (const directory of sentinels) {
    expect(readFileSync(join(directory, "unrelated.txt"), "utf8")).toBe(
      "preserve me",
    );
    expect(dirname(resolve(directory))).toBe(resolve(tmpdir()));
    expect(basename(directory)).toMatch(/^pos-launch-sentinel-/);
    rmSync(directory, { recursive: true });
  }
  sentinels.clear();
});

function fixture() {
  const sentinel = mkdtempSync(join(tmpdir(), "pos-launch-sentinel-"));
  sentinels.add(sentinel);
  writeFileSync(join(sentinel, "unrelated.txt"), "preserve me");
  const events = new EventEmitter();
  const stdout = new PassThrough(),
    stderr = new PassThrough();
  const kill = vi.fn(() => true);
  const child = Object.assign(events, {
    stdout,
    stderr,
    kill,
  }) as unknown as ChildProcess;
  let directory = "";
  const spawnChild = vi.fn(
    (_executable: string, args: readonly string[], options: SpawnOptions) => {
      directory = args
        .find((arg) => arg.startsWith("--shared-service-dir="))!
        .slice("--shared-service-dir=".length);
      owned.add(directory);
      expect(existsSync(directory)).toBe(true);
      expect(options.env?.ELECTRON_RUN_AS_NODE).toBeUndefined();
      expect(options.windowsHide).toBe(true);
      return child;
    },
  );
  const removeDirectory = vi.fn((path: string) => {
    expect(path).toBe(directory);
    expect(owned.has(path)).toBe(true);
    expect(readFileSync(join(sentinel, "unrelated.txt"), "utf8")).toBe(
      "preserve me",
    );
    rmSync(path, { recursive: true });
  });
  const report = vi.fn();
  const dependencies = {
    spawnChild,
    removeDirectory,
    stdout: vi.fn(),
    stderr: vi.fn(),
    report,
  };
  return {
    events,
    stdout,
    stderr,
    kill,
    spawnChild,
    removeDirectory,
    report,
    dependencies,
    directory: () => directory,
  };
}

describe("isolated shared-service launcher ownership and lifecycle", () => {
  it("accepts success plus zero exit, forwards output, waits for close and removes listeners", async () => {
    const f = fixture();
    const signals = [
      process.listenerCount("SIGINT"),
      process.listenerCount("SIGTERM"),
    ];
    const result = launchSharedServiceSmoke(
      "synthetic-electron",
      f.dependencies,
    );
    f.stdout.write("Shared-service Electron ");
    f.stdout.write("smoke passed: synthetic summary");
    f.stderr.write("synthetic diagnostic");
    f.events.emit("exit", 0);
    expect(f.removeDirectory).not.toHaveBeenCalled();
    expect(existsSync(f.directory())).toBe(true);
    f.events.emit("close", 0);
    await expect(result).resolves.toBe(0);
    expect(f.dependencies.stdout).toHaveBeenCalledTimes(2);
    expect(f.dependencies.stderr).toHaveBeenCalledWith("synthetic diagnostic");
    expect(f.removeDirectory).toHaveBeenCalledExactlyOnceWith(f.directory());
    expect(existsSync(f.directory())).toBe(false);
    expect([
      process.listenerCount("SIGINT"),
      process.listenerCount("SIGTERM"),
    ]).toEqual(signals);
  });

  it.each([
    { title: "missing success evidence", output: "ordinary output", code: 0 },
    { title: "nonzero exit despite success evidence", output: marker, code: 1 },
    {
      title: "signal exit despite success evidence",
      output: marker,
      code: null,
    },
  ])("fails and cleans up on $title", async ({ output, code }) => {
    const f = fixture();
    const result = launchSharedServiceSmoke(
      "synthetic-electron",
      f.dependencies,
    );
    f.stdout.write(output);
    f.events.emit("close", code);
    await expect(result).resolves.toBe(1);
    expect(f.removeDirectory).toHaveBeenCalledExactlyOnceWith(f.directory());
    expect(existsSync(f.directory())).toBe(false);
  });

  it("waits for close after asynchronous launch failure and cannot accept a later success", async () => {
    const f = fixture();
    const result = launchSharedServiceSmoke(
      "synthetic-electron",
      f.dependencies,
    );
    f.events.emit("error", new Error("synthetic-private-launch-detail"));
    await Promise.resolve();
    expect(f.removeDirectory).not.toHaveBeenCalled();
    expect(existsSync(f.directory())).toBe(true);
    f.stdout.write(marker);
    f.events.emit("close", 0);
    await expect(result).resolves.toBe(1);
    expect(existsSync(f.directory())).toBe(false);
    expect(JSON.stringify(f.report.mock.calls)).not.toContain(
      "synthetic-private-launch-detail",
    );
  });

  it("removes only its owned directory when spawn throws synchronously", async () => {
    const f = fixture();
    const capture = f.spawnChild.getMockImplementation()!;
    f.spawnChild.mockImplementation((...args) => {
      capture(...args);
      throw new Error("synthetic-private-spawn-detail");
    });
    await expect(
      launchSharedServiceSmoke("synthetic-electron", f.dependencies),
    ).resolves.toBe(1);
    expect(f.removeDirectory).toHaveBeenCalledExactlyOnceWith(f.directory());
    expect(existsSync(f.directory())).toBe(false);
    expect(f.kill).not.toHaveBeenCalled();
    expect(JSON.stringify(f.report.mock.calls)).not.toContain(
      "synthetic-private-spawn-detail",
    );
  });

  it("kills on timeout, waits for close and rejects even a subsequent zero exit", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const result = launchSharedServiceSmoke(
      "synthetic-electron",
      f.dependencies,
    );
    f.stdout.write(marker);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(f.kill).toHaveBeenCalledTimes(1);
    expect(f.removeDirectory).not.toHaveBeenCalled();
    expect(existsSync(f.directory())).toBe(true);
    f.events.emit("close", 0);
    await expect(result).resolves.toBe(1);
    expect(existsSync(f.directory())).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["throws", "leaves directory"])(
    "fails closed when cleanup %s",
    async (condition) => {
      const f = fixture();
      f.removeDirectory.mockImplementation(() => {
        if (condition === "throws")
          throw new Error("synthetic-private-cleanup-detail");
      });
      const result = launchSharedServiceSmoke(
        "synthetic-electron",
        f.dependencies,
      );
      f.stdout.write(marker);
      f.events.emit("close", 0);
      await expect(result).resolves.toBe(1);
      expect(existsSync(f.directory())).toBe(true);
      expect(f.report).toHaveBeenCalledWith(
        "Shared-service Electron smoke cleanup failed",
      );
      expect(JSON.stringify(f.report.mock.calls)).not.toContain(
        "synthetic-private-cleanup-detail",
      );
    },
  );
});
