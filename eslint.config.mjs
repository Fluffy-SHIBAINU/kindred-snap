import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-fastscan/**", // the Fast Scan Playwright dev server's own build folder (NEXT_DIST_DIR in playwright.config.ts)
    ".next-fastpay/**", // the same for the 3106 server with the pay step on
    "out/**",
    "build/**",
    "next-env.d.ts",
    // vendored third-party bundles (video/*/vendor, e.g. gsap.min.js) and the private vendor/waive-data submodule
    "video/*/vendor/**",
    "vendor/**",
  ]),
]);

export default eslintConfig;
