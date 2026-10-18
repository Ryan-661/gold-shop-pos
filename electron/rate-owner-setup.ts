import { app } from "electron";
import { enrollRateOwner, rateProfilePath } from "./rates/runtime.js";

// This entry accepts a secret from its supervised launcher pipe, never argv/IPC.
app.setPath("userData", rateProfilePath(process.argv.includes("--dev")));
async function setup() {
  if (!app.requestSingleInstanceLock()) {
    app.exit(1);
    return;
  }
  await app.whenReady();
  let exitCode = 1;
  try {
    let input = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      if (typeof chunk !== "string") throw new Error("invalid_setup_input");
      input += chunk;
      if (Buffer.byteLength(input) > 8192)
        throw new Error("invalid_setup_input");
    }
    const passphrase: unknown = JSON.parse(input);
    if (typeof passphrase !== "string") throw new Error("invalid_setup_input");
    await enrollRateOwner(app.getPath("userData"), passphrase);
    console.log(
      "Local owner enrolled. No remembered privileged login or reset is available.",
    );
    exitCode = 0;
  } catch {
    console.error(
      "Owner setup failed. Use 15 or more characters and an unenrolled profile. Existing owners cannot be replaced.",
    );
  }
  app.exit(exitCode);
}
void setup().catch(() => app.exit(1));
