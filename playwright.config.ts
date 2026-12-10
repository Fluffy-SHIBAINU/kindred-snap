import { defineConfig } from "@playwright/test";

// The server runs the `next build` output (`npm run e2e` builds first); never `next dev`.
const env = { STORE: "memory", EXTRACTOR: "fixture", EXTERNAL_ACTIONS: "simulated" };

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  use: { baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 } },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "webkit",
      use: { browserName: "webkit" },
      // WebKit on Linux drops Secure cookies over http://localhost; under `next start` the visitor cookie is Secure (src/lib/server/access.ts:58), so case-access runs in chromium only. Production is https.
      testIgnore: /case-access\.spec\.ts/,
    },
  ],
  webServer: [
    // 3100: today's production setting
    { command: "npm run start -- -p 3100", url: "http://localhost:3100", timeout: 120000, env },
  ],
});
