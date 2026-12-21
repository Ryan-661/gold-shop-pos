import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "dist-electron/**",
      "dist-workstation/**",
      "dist-owner-setup/**",
      "dist-rehearsal/**",
      "coverage/**",
      "node_modules/**",
      ".github/modernize/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
