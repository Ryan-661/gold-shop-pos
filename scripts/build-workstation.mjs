import { build } from "vite";

// Distribution graph only: excludes enrollment, fixtures and smoke entry points.
await build({
  configFile: false,
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-workstation",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        entry: "electron/workstation-entry.ts",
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
