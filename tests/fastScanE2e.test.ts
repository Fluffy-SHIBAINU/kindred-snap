import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config from "../playwright.config";
import { E2E_HOSPITALS, fastScanE2e } from "@/lib/server/fastScanE2e";

/**
 * The local Playwright seam for Fast Scan (src/lib/server/fastScanE2e.ts): fictional hospitals, their cleared entries and
 * a fake Waive. It must never reach a deployment: a production build ignores it, it is off unless FAST_SCAN_E2E is
 * exactly "1", and only the 3104 Playwright server sets it.
 */

describe("the Fast Scan e2e seam", () => {
  it("is off in a production build, even with the variable set", () => {
    expect(fastScanE2e({ NODE_ENV: "production", FAST_SCAN_E2E: "1" })).toBeNull();
  });

  it("is off unless the variable is exactly 1", () => {
    for (const v of [undefined, "", "0", "true", "on", " 1"]) expect(fastScanE2e({ NODE_ENV: "development", FAST_SCAN_E2E: v })).toBeNull();
    expect(fastScanE2e({ NODE_ENV: "development", FAST_SCAN_E2E: "1" })).not.toBeNull();
  });

  it("names only fictional hospitals, none of them in the real hospital file, and none of them on the real cleared list", async () => {
    const file = JSON.parse(readFileSync("fixtures/hospital-list.json", "utf8")) as { hospitals: Array<{ ccn: string }> };
    const real = new Set(file.hospitals.map((h) => h.ccn));
    expect(Object.values(E2E_HOSPITALS).filter((h) => real.has(h.ccn))).toEqual([]);
    const cleared = new Set((await import("@/lib/cleared")).CLEARED.map((e) => e.ccn));
    expect(Object.values(E2E_HOSPITALS).filter((h) => cleared.has(h.ccn))).toEqual([]);
  });

  it("is set by two Playwright servers only: `next dev` on 127.0.0.1, ports 3104 and 3106 (pay step on, fake key strings)", () => {
    const servers = [config.webServer].flat().filter((s) => s != null);
    const withIt = servers.filter((s) => s.env && "FAST_SCAN_E2E" in s.env);
    expect(withIt.map((s) => s.command)).toEqual(["npx next dev -p 3104 -H 127.0.0.1", "npx next dev -p 3106 -H 127.0.0.1"]);
    // no real key: the 3106 server's Stripe settings are placeholders the seam's fake payments never read
    expect(withIt[1].env?.STRIPE_SECRET_KEY).toBe("sk_test_not_a_real_key");
  });

  it("no tracked file sets it outside the Playwright config: no env file, no Vercel or CI config", () => {
    const files = execFileSync("git", ["grep", "-l", "FAST_SCAN_E2E"], { encoding: "utf8" }).trim().split("\n");
    const allowed = (f: string) => ["playwright.config.ts", "src/lib/server/fastScanE2e.ts"].includes(f) || /^tests\/[\w.-]+\.test\.ts$/.test(f);
    expect(files.filter((f) => !allowed(f))).toEqual([]);
  });
});
