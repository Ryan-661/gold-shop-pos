import { build } from "vite";
import path from "node:path";
import process from "node:process";

// Fixed normal/setup/restore entries only; excludes fixtures and smoke entry points.
await build({
  configFile: false,
  plugins: [
    {
      name: "normal-entry-module-evidence",
      generateBundle(_options, bundle) {
        const modules = [
          ...new Set(
            Object.values(bundle).flatMap((item) =>
              item.type === "chunk" ? Object.keys(item.modules) : [],
            ),
          ),
        ]
          .map((id) => path.relative(process.cwd(), id).replaceAll("\\", "/"))
          .filter((id) => /^(electron|src)\//.test(id))
          .sort();
        if (
          modules.some((id) => /(^|\/)[^/]*(smoke|fixture|\.test\.)/i.test(id))
        )
          throw Error("test_module_in_normal_package");
        this.emitFile({
          type: "asset",
          fileName: "normal-entry-modules.json",
          source: JSON.stringify(modules, null, 2) + "\n",
        });
      },
    },
  ],
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-workstation",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        entry: "electron/workstation-entry.ts",
        "owner-setup": "electron/ownerSetup/main.ts",
        "recovery-worker": "electron/recovery-worker.ts",
      },
      external: ["electron"],
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name]-[hash].js",
      },
    },
  },
});
await build({
  configFile: false,
  build: {
    ssr: "electron/ownerSetup/preload.cts",
    target: "node24",
    outDir: "dist-workstation",
    emptyOutDir: false,
    rolldownOptions: {
      external: ["electron"],
      output: { format: "cjs", entryFileNames: "owner-setup-preload.cjs" },
    },
  },
});
await build({
  configFile: false,
  build: {
    outDir: "dist-owner-setup",
    emptyOutDir: true,
    rolldownOptions: { input: "owner-setup.html" },
  },
});
const { rename } = await import("node:fs/promises");
await rename(
  "dist-owner-setup/owner-setup.html",
  "dist-owner-setup/index.html",
);
await build({
  configFile: false,
  build: {
    ssr: "electron/preload.cts",
    target: "node24",
    outDir: "dist-workstation",
    emptyOutDir: false,
    rolldownOptions: {
      external: ["electron"],
      output: { format: "cjs", entryFileNames: "preload.cjs" },
    },
  },
});
