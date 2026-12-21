import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // Ionic/Stencil initialization must retain source order across vendor chunks.
        strictExecutionOrder: true,
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
            },
            {
              name: "vendor-i18n",
              test: /[\\/]node_modules[\\/](i18next|react-i18next)[\\/]/,
            },
            {
              name: "vendor-ionic",
              test: /[\\/]node_modules[\\/](@ionic|@stencil|@lit|ionicons)[\\/]/,
              // Only group shell dependencies; keep Ionic's dynamic imports deferred.
              tags: ["$initial"],
              maxSize: 350_000,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "electron/**/*.test.ts"],
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
