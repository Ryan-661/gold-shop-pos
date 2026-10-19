import { app } from "electron";
import { enrollRateOwner, rateProfilePath } from "./rates/runtime.js";
import {
  OwnerSetupFailure,
  ownerSetupMessages,
  validateEnrollmentPassphrase,
  type OwnerSetupCode,
} from "./rates/ownerSetupProtocol.js";

// Private Node child-process channel, not renderer IPC. Windows GUI Electron
// does not reliably receive inherited stdin. Secrets never travel in argv/files.
app.setPath(
  "userData",
  rateProfilePath(
    process.argv.includes("--dev"),
    process.argv.includes("--sales-lab"),
  ),
);
async function report(code: OwnerSetupCode) {
  if (process.connected && process.send) {
    await new Promise<void>((resolve) =>
      process.send!({ code }, () => resolve()),
    );
  } else console.error(`${code}: ${ownerSetupMessages[code]}`);
}
async function setup() {
  let stage: "startup" | "input" | "enrollment" = "startup";
  let inputCleanup = () => {};
  try {
    if (!app.requestSingleInstanceLock()) {
      await report("setup_busy");
      app.exit(1);
      return;
    }
    // Listen before readiness, but send no credentials until the ready handshake.
    const received = new Promise<unknown>((resolve, reject) => {
      const message = (value: unknown) => {
        inputCleanup();
        resolve(value);
      };
      const disconnected = () => {
        inputCleanup();
        reject(new OwnerSetupFailure("setup_input_missing"));
      };
      const timer = setTimeout(() => {
        inputCleanup();
        reject(new OwnerSetupFailure("setup_transport_failed"));
      }, 30_000);
      inputCleanup = () => {
        clearTimeout(timer);
        process.off("message", message);
        process.off("disconnect", disconnected);
      };
      process.once("message", message);
      process.once("disconnect", disconnected);
      if (!process.connected) disconnected();
    });
    // Handle rejection immediately even while startup is still pending.
    const captured = received.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    await app.whenReady();
    stage = "input";
    await report("setup_ready");
    const input = await captured;
    if ("error" in input) throw input.error;
    const passphrase = validateEnrollmentPassphrase(input.value);
    stage = "enrollment";
    await enrollRateOwner(app.getPath("userData"), passphrase);
    await report("setup_success");
    if (process.connected) process.disconnect();
    app.exit(0);
  } catch (error) {
    const code =
      error instanceof OwnerSetupFailure
        ? error.code
        : error instanceof Error && error.message === "owner_already_enrolled"
          ? "setup_already_enrolled"
          : error instanceof Error &&
              error.message === "rate_storage_unavailable"
            ? "setup_storage_unavailable"
            : stage === "startup"
              ? "setup_startup_failed"
              : "setup_enrollment_failed";
    await report(code);
    if (process.connected) process.disconnect();
    app.exit(1);
  } finally {
    inputCleanup();
  }
}
void setup().catch(() => {
  console.error(
    `setup_transport_failed: ${ownerSetupMessages.setup_transport_failed}`,
  );
  app.exit(1);
});
