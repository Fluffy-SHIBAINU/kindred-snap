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
    "out/**",
    "build/**",
    "next-env.d.ts",
    // private mode's browser files, copied from node_modules by scripts/copy-private-assets.mjs
    "public/pdf/**",
    "public/ocr/**",
    // vendored third-party bundles (video/*/vendor, e.g. gsap.min.js) and the private vendor/waive-data submodule
    "video/*/vendor/**",
    "vendor/**",
  ]),
]);

export default eslintConfig;
