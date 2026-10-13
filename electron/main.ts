import { app } from "electron";
import { launchDesktop } from "./host.js";

void launchDesktop(process.argv.includes("--dev")).catch(() => {
  // Do not log renderer input or potentially sensitive URLs.
  console.error(
    "Desktop startup failed. Build local assets or start the desktop development command.",
  );
  app.exit(1);
});
app.on("window-all-closed", () => app.quit());
