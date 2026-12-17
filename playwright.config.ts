import { defineConfig } from "@playwright/test";

const env = { STORE: "memory", EXTRACTOR: "fixture", EXTERNAL_ACTIONS: "simulated" };
/** The practice flow (bill to letters) on: 3100, 3102 and 3106 run its specs. 3104 leaves it off, the product's setting. */
const practice = { PRACTICE_CASES: "on" };

/**
 * KINDRED_AUTH_BYPASS stands in for a Google session (bypassUser in src/lib/server/kindred-auth.ts). It is set here and
 * nowhere else: only for the 3102, 3104 and 3106 servers, which are `next dev` (a production build ignores it) and listen
 * on 127.0.0.1 only (it also needs a localhost Host). FAST_SCAN_E2E (src/lib/server/fastScanE2e.ts) is set for 3104 and
 * 3106 alone. 3106 has the pay step on in test mode with fake key strings: the seam's fake payments, never Stripe.
 * tests/authBypass.test.ts and tests/fastScanE2e.test.ts hold this file to that.
 */
export const BYPASS_EMAIL = "e2e-signed-in@example.test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  use: { baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 } },
  projects: [
    // signed out, on the production build
    { name: "chromium", use: { browserName: "chromium" }, testIgnore: /(signed-in|fast-scan|fast-pay)\// },
    { name: "webkit", use: { browserName: "webkit" }, testIgnore: /(signed-in|fast-scan|fast-pay)\// },
    // signed in, on the dev server with the stand-in session
    { name: "signed-in", use: { browserName: "chromium", baseURL: "http://127.0.0.1:3102" }, testMatch: /signed-in\/.*\.spec\.ts/ },
    // signed in with FAST_SCAN on and the local seam's fictional hospitals and synthetic sheets (src/lib/server/fastScanE2e.ts)
    { name: "fast-scan", use: { browserName: "chromium", baseURL: "http://127.0.0.1:3104" }, testMatch: /fast-scan\/.*\.spec\.ts/ },
    // the same, with the pay step on (PAYMENTS_SCAN=test) and the seam's fake payments
    { name: "fast-pay", use: { browserName: "chromium", baseURL: "http://127.0.0.1:3106" }, testMatch: /fast-pay\/.*\.spec\.ts/ },
  ],
  webServer: [
    // 3100: the `next build` output (`npm run e2e` builds first), today's production setting; nobody is signed in
    { command: "npm run start -- -p 3100", url: "http://localhost:3100", timeout: 120000, env: { ...env, ...practice } },
    // 3102: `next dev` on 127.0.0.1 with the stand-in session, for the signed-in specs only
    { command: "npx next dev -p 3102 -H 127.0.0.1", url: "http://127.0.0.1:3102", timeout: 180000, env: { ...env, ...practice, KINDRED_AUTH_BYPASS: BYPASS_EMAIL } },
    // 3104: a second `next dev` with Fast Scan on; its own build folder, since Next runs one dev server per folder
    {
      command: "npx next dev -p 3104 -H 127.0.0.1",
      url: "http://127.0.0.1:3104",
      timeout: 180000,
      env: { ...env, KINDRED_AUTH_BYPASS: BYPASS_EMAIL, FAST_SCAN: "on", FAST_SCAN_E2E: "1", PAYMENTS_SCAN: "off", NEXT_DIST_DIR: ".next-fastscan" },
    },
    // 3106: Fast Scan with the pay step on in test mode; fake strings in place of keys (the seam's fake payments read none)
    {
      command: "npx next dev -p 3106 -H 127.0.0.1",
      url: "http://127.0.0.1:3106",
      timeout: 180000,
      env: {
        ...env,
        ...practice,
        KINDRED_AUTH_BYPASS: BYPASS_EMAIL,
        FAST_SCAN: "on",
        FAST_SCAN_E2E: "1",
        PAYMENTS_SCAN: "test",
        STRIPE_SECRET_KEY: "sk_test_not_a_real_key",
        STRIPE_WEBHOOK_SECRET: "whsec_fake_for_tests",
        STRIPE_PRICE_FAST_SCAN: "price_fake_scan",
        NEXT_DIST_DIR: ".next-fastpay",
      },
    },
  ],
});
