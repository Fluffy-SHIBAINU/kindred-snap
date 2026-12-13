import { defineConfig } from "@playwright/test";

const env = { STORE: "memory", EXTRACTOR: "fixture", EXTERNAL_ACTIONS: "simulated" };

/**
 * KINDRED_AUTH_BYPASS stands in for a Google session (bypassUser in src/lib/server/kindred-auth.ts). It is set here and
 * nowhere else: only for the 3102 and 3104 servers, which are `next dev` (a production build ignores it) and listen on
 * 127.0.0.1 only (it also needs a localhost Host). FAST_SCAN_E2E (src/lib/server/fastScanE2e.ts) is set for 3104 alone.
 * tests/authBypass.test.ts and tests/fastScanE2e.test.ts hold this file to that.
 */
export const BYPASS_EMAIL = "e2e-signed-in@example.test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  use: { baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 } },
  projects: [
    // signed out, on the production build
    { name: "chromium", use: { browserName: "chromium" }, testIgnore: /(signed-in|fast-scan)\// },
    { name: "webkit", use: { browserName: "webkit" }, testIgnore: /(signed-in|fast-scan)\// },
    // signed in, on the dev server with the stand-in session
    { name: "signed-in", use: { browserName: "chromium", baseURL: "http://127.0.0.1:3102" }, testMatch: /signed-in\/.*\.spec\.ts/ },
    // signed in with FAST_SCAN on and the local seam's fictional hospitals and synthetic sheets (src/lib/server/fastScanE2e.ts)
    { name: "fast-scan", use: { browserName: "chromium", baseURL: "http://127.0.0.1:3104" }, testMatch: /fast-scan\/.*\.spec\.ts/ },
  ],
  webServer: [
    // 3100: the `next build` output (`npm run e2e` builds first), today's production setting; nobody is signed in
    { command: "npm run start -- -p 3100", url: "http://localhost:3100", timeout: 120000, env },
    // 3102: `next dev` on 127.0.0.1 with the stand-in session, for the signed-in specs only
    { command: "npx next dev -p 3102 -H 127.0.0.1", url: "http://127.0.0.1:3102", timeout: 180000, env: { ...env, KINDRED_AUTH_BYPASS: BYPASS_EMAIL } },
    // 3104: a second `next dev` with Fast Scan on; its own build folder, since Next runs one dev server per folder
    {
      command: "npx next dev -p 3104 -H 127.0.0.1",
      url: "http://127.0.0.1:3104",
      timeout: 180000,
      env: { ...env, KINDRED_AUTH_BYPASS: BYPASS_EMAIL, FAST_SCAN: "on", FAST_SCAN_E2E: "1", PAYMENTS_SCAN: "off", NEXT_DIST_DIR: ".next-fastscan" },
    },
  ],
});
