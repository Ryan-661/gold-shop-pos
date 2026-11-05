import { app } from "electron";

// A packaged executable cannot launch an arbitrary JS entry like the checkout runtime.
// Select only our fixed worker, before normal startup can touch any profile.
if (process.argv.includes("--protected-recovery-worker")) {
  if (!process.send) app.exit(1);
  else await import("./recovery-worker.js");
} else if (process.argv.includes("--owner-setup")) {
  await import("./ownerSetup/main.js");
} else {
  await import("./main.js");
}
