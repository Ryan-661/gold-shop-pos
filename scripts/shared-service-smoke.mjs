import process from "node:process";
import { build } from "vite";
import electron from "electron";

// Separate Node-target bundle resolves existing extensionless shared imports.
// No edits to shared code or normal browser/Electron build configuration.
await build({
  configFile: false,
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-electron/shared-service-smoke",
    emptyOutDir: true,
    minify: false,
    rolldownOptions: {
      input: {
        main: "smoke/shared-service/main.ts",
        launcher: "smoke/shared-service/launcher.ts",
      },
      external: ["electron"],
      output: { entryFileNames: "[name].mjs" },
    },
  },
});
const { launchSharedServiceSmoke } =
  await import("../dist-electron/shared-service-smoke/launcher.mjs");
process.exitCode = await launchSharedServiceSmoke(electron);
