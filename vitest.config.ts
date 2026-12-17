import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  // the practice flow's specs run with it on; tests/practiceClosed.test.ts turns it off for the product's answer
  test: { environment: "node", include: ["tests/**/*.test.ts"], env: { PRACTICE_CASES: "on" } },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
