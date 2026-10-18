import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ReadStream } from "node:tty";
import type { ChildProcess, spawn } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  launchOwnerEnrollment,
  ownerSetupCode,
  readOwnerSetupSecret,
  validateEnrollmentPassphrase,
} from "./ownerSetupProtocol";

afterEach(() => vi.useRealTimers());
const synthetic = "synthetic-private-test-only";
function terminal(originalRaw = false) {
  const input = Object.assign(new PassThrough(), {
    isTTY: true,
    isRaw: originalRaw,
    setRawMode: vi.fn(),
  });
  const output = { write: vi.fn((text: string) => Boolean(text)) };
  return { input, output, stream: input as unknown as ReadStream };
}

describe("supervised owner setup terminal and transport", () => {
  it("counts Unicode code points and UTF-8 bytes without normalizing", () => {
    for (const text of [
      "a".repeat(15),
      "😀".repeat(15),
      "က".repeat(341),
      "a".repeat(1024),
    ])
      expect(validateEnrollmentPassphrase(text)).toBe(text);
    expect(() => validateEnrollmentPassphrase("😀".repeat(14))).toThrow(
      "setup_passphrase_short",
    );
    expect(() => validateEnrollmentPassphrase("က".repeat(342))).toThrow(
      "setup_passphrase_large",
    );
    expect(() => validateEnrollmentPassphrase("a".repeat(1025))).toThrow(
      "setup_passphrase_large",
    );
    const hook = vi.fn(() => {
      throw new Error("never invoke");
    });
    for (const value of [
      null,
      undefined,
      123,
      new String(synthetic),
      { toString: hook },
    ])
      expect(() => validateEnrollmentPassphrase(value)).toThrow(
        "setup_input_invalid",
      );
    expect(hook).not.toHaveBeenCalled();
  });

  it("decodes chunked Burmese UTF-8, hides text and restores the original mode", async () => {
    const { input, output, stream } = terminal(true);
    const pending = readOwnerSetupSecret(stream, output, "private prompt: ");
    const value = "မြန်မာစမ်းသပ်စကားဝှက်";
    for (const byte of Buffer.from(value)) input.write(Buffer.from([byte]));
    input.write("\r");
    expect(await pending).toBe(value);
    expect(output.write.mock.calls.map(([text]) => text).join("")).toBe(
      "private prompt: \n",
    );
    expect(input.setRawMode.mock.calls).toEqual([[true], [true]]);
    expect(input.listenerCount("data")).toBe(0);
  });

  it.each(["cancel", "eof", "error", "oversize", "signal", "mode failure"])(
    "restores terminal state after %s",
    async (mode) => {
      const { input, output, stream } = terminal();
      if (mode === "mode failure")
        input.setRawMode.mockImplementationOnce(() => {
          throw new Error("synthetic");
        });
      const pending = readOwnerSetupSecret(stream, output, "prompt: ");
      const rejected = expect(pending).rejects.toThrow(/^setup_/);
      if (mode === "cancel") input.write("\u0003");
      if (mode === "eof") input.end();
      if (mode === "error")
        input.emit("error", new Error("sensitive must not escape"));
      if (mode === "oversize") input.write("a".repeat(1025));
      if (mode === "signal") process.emit("SIGTERM");
      await rejected;
      expect(input.setRawMode).toHaveBeenLastCalledWith(false);
      expect(input.listenerCount("data")).toBe(0);
      expect(
        output.write.mock.calls.map(([text]) => text).join(""),
      ).not.toContain("sensitive");
    },
  );

  it("handles backspace and rejects a noninteractive input", async () => {
    const { input, output, stream } = terminal();
    const pending = readOwnerSetupSecret(stream, output, "prompt");
    input.write("ab\bcd\r");
    expect(await pending).toBe("acd");
    input.isTTY = false;
    await expect(
      readOwnerSetupSecret(stream, output, "prompt"),
    ).rejects.toThrow("setup_terminal_required");
  });

  function childFixture() {
    const events = new EventEmitter();
    const send = vi.fn(
      (_value: string, callback: (error: Error | null) => void) =>
        callback(null),
    );
    const child = Object.assign(events, {
      connected: true,
      send,
      kill: vi.fn(() => true),
    });
    const spawnChild = vi.fn(
      () => child as unknown as ChildProcess,
    ) as unknown as typeof spawn;
    return { child, send, spawnChild };
  }
  it("rejects before spawning and sends only after readiness, requiring success AND zero exit", async () => {
    const { child, send, spawnChild } = childFixture();
    await expect(
      launchOwnerEnrollment("short", "unused", [], { spawnChild }),
    ).rejects.toThrow("setup_passphrase_short");
    expect(spawnChild).not.toHaveBeenCalled();
    const pending = launchOwnerEnrollment(synthetic, "electron", ["entry"], {
      spawnChild,
    });
    expect(send).not.toHaveBeenCalled();
    expect(spawnChild).toHaveBeenCalledWith(
      "electron",
      ["entry"],
      expect.objectContaining({
        stdio: ["ignore", "inherit", "inherit", "ipc"],
        env: expect.objectContaining({ ELECTRON_RUN_AS_NODE: undefined }),
      }),
    );
    child.emit("message", { code: "setup_ready" });
    expect(send).toHaveBeenCalledWith(synthetic, expect.any(Function));
    child.emit("message", { code: "setup_success" });
    child.emit("close", 0);
    expect(await pending).toBe("setup_success");
  });
  it.each([
    "missing outcome",
    "nonzero",
    "launch error",
    "timeout",
    "send error",
    "invalid message",
  ])("fails closed for %s without leaking input", async (mode) => {
    vi.useFakeTimers();
    const { child, send, spawnChild } = childFixture();
    const pending = launchOwnerEnrollment(synthetic, "electron", [], {
      spawnChild,
      timeoutMs: 100,
    });
    if (mode === "nonzero") child.emit("message", { code: "setup_success" });
    if (mode === "launch error") child.emit("error", new Error(synthetic));
    if (mode === "timeout") vi.advanceTimersByTime(100);
    if (mode === "send error") {
      send.mockImplementationOnce((_value, callback) =>
        callback(new Error(synthetic)),
      );
      child.emit("message", { code: "setup_ready" });
    }
    if (mode === "invalid message") child.emit("message", { code: synthetic });
    child.emit("close", mode === "nonzero" ? 1 : 0);
    const result = await pending;
    expect(result).toMatch(/^setup_(transport|startup)_failed$/);
    expect(result).not.toContain(synthetic);
  });
  it("maps synchronous launch failure to a stable code", async () => {
    const spawnChild = (() => {
      throw new Error(synthetic);
    }) as typeof spawn;
    expect(
      await launchOwnerEnrollment(synthetic, "electron", [], { spawnChild }),
    ).toBe("setup_startup_failed");
  });
  it("does not invoke a code getter or read inherited status", () => {
    const getter = vi.fn();
    expect(
      ownerSetupCode(Object.create({ code: "setup_success" })),
    ).toBeUndefined();
    expect(
      ownerSetupCode(Object.defineProperty({}, "code", { get: getter })),
    ).toBeUndefined();
    expect(getter).not.toHaveBeenCalled();
  });
});
