import { build } from "vite";

// Bundle shared exact/service code with its existing extensionless imports.
await build({
  configFile: false,
  build: {
    ssr: true,
    target: "node24",
    outDir: "dist-electron",
    emptyOutDir: true,
    minify: false,
    rolldownOptions: {
      input: {
        main: "electron/main.ts",
        "owner-session-smoke": "electron/owner-session-smoke.ts",
        "stocktaking-smoke": "electron/stocktaking-smoke.ts",
        smoke: "electron/smoke.ts",
        security: "electron/security.ts",
        "sqlite-smoke": "electron/sqlite-smoke.ts",
        "sqlite-recovery-smoke": "electron/sqlite-recovery-smoke.ts",
        "rate-owner-setup": "electron/rate-owner-setup.ts",
        "rates-smoke": "electron/rates-smoke.ts",
        "inventory-smoke": "electron/inventory-smoke.ts",
        "sales-smoke": "electron/sales-smoke.ts",
        "recovery-worker": "electron/recovery-worker.ts",
        "pawn-smoke": "electron/pawn-smoke.ts",
        "books-smoke": "electron/books-smoke.ts",
        "corrections-smoke": "electron/corrections-smoke.ts",
        "posting-smoke": "electron/posting-smoke.ts",
        "operations-smoke": "electron/operations-smoke.ts",
        "exchange-smoke": "electron/exchange-smoke.ts",
        "buyback-smoke": "electron/buyback-smoke.ts",
        "expenses-smoke": "electron/expenses-smoke.ts",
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
    outDir: "dist-electron",
    emptyOutDir: false,
    minify: false,
    rolldownOptions: {
      external: ["electron"],
      output: { format: "cjs", entryFileNames: "preload.cjs" },
    },
  },
});
