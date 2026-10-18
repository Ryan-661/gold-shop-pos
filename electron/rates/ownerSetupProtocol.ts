import { spawn, type SpawnOptions } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import type { ReadStream } from "node:tty";

/** Supervised setup transport only. Never exposed through renderer IPC. */
export const ownerSetupMessages = {
  setup_ready: "Owner setup process ready.",
  setup_success:
    "Local owner enrolled. No remembered privileged login or reset is available.",
  setup_busy: "Close the POS and any other owner setup window, then retry.",
  setup_input_missing: "No passphrase was received. Enrollment did not run.",
  setup_input_invalid: "Invalid setup input. Enrollment did not run.",
  setup_passphrase_short:
    "Use at least 15 Unicode characters for the owner passphrase.",
  setup_passphrase_large:
    "The owner passphrase must not exceed 1,024 UTF-8 bytes.",
  setup_already_enrolled:
    "This profile already has an owner. Existing owners cannot be replaced; no reset or transfer is available.",
  setup_storage_unavailable:
    "Enrollment storage is unavailable or inconsistent. Existing files were not reset. Stop and investigate; do not delete the profile.",
  setup_enrollment_failed:
    "Enrollment could not complete. Do not delete or reenroll the profile; investigate its state first.",
  setup_startup_failed:
    "Owner setup could not start. Check the installed runtime and build.",
  setup_transport_failed:
    "The setup connection failed or timed out. Its outcome may be uncertain; check the profile before retrying.",
  setup_cancelled: "Owner setup cancelled.",
  setup_mismatch: "The two passphrases did not match. Enrollment did not run.",
  setup_terminal_required:
    "Owner setup requires an interactive owner-controlled terminal.",
} as const;

export type OwnerSetupCode = keyof typeof ownerSetupMessages;
export class OwnerSetupFailure extends Error {
  readonly code: OwnerSetupCode;
  constructor(code: OwnerSetupCode) {
    super(code);
    this.code = code;
  }
}

export function validateEnrollmentPassphrase(value: unknown): string {
  if (typeof value !== "string")
    throw new OwnerSetupFailure("setup_input_invalid");
  if (Buffer.byteLength(value, "utf8") > 1024)
    throw new OwnerSetupFailure("setup_passphrase_large");
  if (Array.from(value).length < 15)
    throw new OwnerSetupFailure("setup_passphrase_short");
  return value;
}

export function ownerSetupCode(value: unknown): OwnerSetupCode | undefined {
  if (!value || typeof value !== "object") return;
  const descriptor = Object.getOwnPropertyDescriptor(value, "code");
  if (
    descriptor &&
    Object.hasOwn(descriptor, "value") &&
    typeof descriptor.value === "string" &&
    Object.hasOwn(ownerSetupMessages, descriptor.value)
  )
    return descriptor.value as OwnerSetupCode;
}

/** No echo; restore the caller's original terminal mode on every settled path. */
export function readOwnerSetupSecret(
  input: ReadStream,
  output: Pick<NodeJS.WriteStream, "write">,
  prompt: string,
): Promise<string> {
  if (!input.isTTY || !input.setRawMode)
    return Promise.reject(new OwnerSetupFailure("setup_terminal_required"));
  return new Promise((resolve, reject) => {
    const originalRaw = input.isRaw;
    const decoder = new StringDecoder("utf8");
    let value = "";
    const finish = (code?: OwnerSetupCode) => {
      input.off("data", data);
      input.off("end", ended);
      input.off("close", ended);
      input.off("error", failed);
      process.off("SIGINT", cancelled);
      process.off("SIGTERM", cancelled);
      try {
        input.setRawMode(originalRaw);
        input.pause();
        output.write("\n");
        if (code) reject(new OwnerSetupFailure(code));
        else resolve(value);
      } catch {
        reject(new OwnerSetupFailure("setup_terminal_required"));
      }
    };
    const cancelled = () => finish("setup_cancelled");
    const ended = () => finish("setup_input_missing");
    const failed = () => finish("setup_terminal_required");
    const data = (buffer: Buffer) => {
      const text = decoder.write(buffer);
      for (const ch of text) {
        if (ch === "\u0003") {
          cancelled();
          return;
        }
        if (ch === "\r" || ch === "\n") {
          finish();
          return;
        }
        if (ch === "\b" || ch === "\u007f")
          value = Array.from(value).slice(0, -1).join("");
        else if (ch >= " ") value += ch;
        if (Buffer.byteLength(value, "utf8") > 1024) {
          finish("setup_passphrase_large");
          return;
        }
      }
    };
    try {
      output.write(prompt);
      input.on("data", data);
      input.once("end", ended);
      input.once("close", ended);
      input.once("error", failed);
      process.once("SIGINT", cancelled);
      process.once("SIGTERM", cancelled);
      input.setRawMode(true);
      input.resume();
    } catch {
      failed();
    }
  });
}

/** Parent owns a private Node channel. No secret is sent before child readiness.
 * Options are main/test-only dependencies, never command-line/profile switches.
 */
export async function launchOwnerEnrollment(
  passphraseInput: unknown,
  executable: string,
  args: readonly string[],
  options: {
    spawnChild?: typeof spawn;
    stdio?: SpawnOptions["stdio"];
    timeoutMs?: number;
  } = {},
): Promise<OwnerSetupCode> {
  const passphrase = validateEnrollmentPassphrase(passphraseInput);
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = (options.spawnChild ?? spawn)(executable, args, {
        stdio: options.stdio ?? ["ignore", "inherit", "inherit", "ipc"],
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
      });
    } catch {
      resolve("setup_startup_failed");
      return;
    }
    let sent = false;
    let result: OwnerSetupCode | undefined;
    const stop = () => {
      result = "setup_transport_failed";
      child.kill();
    };
    const timer = setTimeout(stop, options.timeoutMs ?? 30_000);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    child.on("message", (message: unknown) => {
      const code = ownerSetupCode(message);
      if (!code) {
        stop();
        return;
      }
      if (code === "setup_ready") {
        if (sent || !child.connected || !child.send) {
          stop();
          return;
        }
        sent = true;
        try {
          child.send(passphrase, (error) => {
            if (error) stop();
          });
        } catch {
          stop();
        }
      } else result = code;
    });
    child.once("error", () => {
      result = "setup_startup_failed";
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve(
        code === 0 && result === "setup_success"
          ? "setup_success"
          : result && result !== "setup_success"
            ? result
            : "setup_transport_failed",
      );
    });
  });
}
