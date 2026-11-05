import { build } from "vite";

// Separate from dist-workstation: fixtures must never enter the operational graph.
await build({
  configFile: false,
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-rehearsal",
    emptyOutDir: true,
    minify: false,
    rolldownOptions: {
      input: {
        entry: "electron/rehearsal-entry.ts",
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
    outDir: "dist-rehearsal",
    emptyOutDir: false,
    rolldownOptions: {
      external: ["electron"],
      output: { format: "cjs", entryFileNames: "preload.cjs" },
    },
  },
});
