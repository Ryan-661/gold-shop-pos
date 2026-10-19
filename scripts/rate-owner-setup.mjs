import process from "node:process";
import electron from "electron";
import console from "node:console";
import {
  OwnerSetupFailure,
  ownerSetupMessages,
  readOwnerSetupSecret,
  validateEnrollmentPassphrase,
  launchOwnerEnrollment,
} from "../electron/rates/ownerSetupProtocol.ts";

try {
  console.log(
    "Supervised one-time local owner enrollment. Run only on the owner-controlled Windows account. No password is echoed or passed as an argument.",
  );
  const first = validateEnrollmentPassphrase(
    await readOwnerSetupSecret(
      process.stdin,
      process.stdout,
      "Owner passphrase (15+ characters): ",
    ),
  );
  const second = await readOwnerSetupSecret(
    process.stdin,
    process.stdout,
    "Repeat passphrase: ",
  );
  if (first !== second) throw new OwnerSetupFailure("setup_mismatch");
  const code = await launchOwnerEnrollment(first, electron, [
    "dist-electron/rate-owner-setup.js",
    ...(process.argv.includes("--dev") ? ["--dev"] : []),
    ...(process.argv.includes("--sales-lab") ? ["--sales-lab"] : []),
  ]);
  console.log(`${code}: ${ownerSetupMessages[code]}`);
  process.exitCode = code === "setup_success" ? 0 : 1;
} catch (error) {
  const code =
    error instanceof OwnerSetupFailure ? error.code : "setup_startup_failed";
  console.error(`${code}: ${ownerSetupMessages[code]}`);
  process.exitCode = 1;
}
