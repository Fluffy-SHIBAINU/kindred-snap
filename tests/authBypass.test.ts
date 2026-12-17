import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../playwright.config";

/**
 * The local stand-in session (KINDRED_AUTH_BYPASS, bypassUser) wired into the viewer lookup. It works only outside a
 * production build and only for a localhost Host, is off unless the variable is set, and is set only for the 3102
 * Playwright server, which listens on 127.0.0.1.
 */

const head = vi.hoisted(() => ({ host: "localhost:3102" as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [] }),
  headers: async () => new Headers(head.host ? { host: head.host } : {}),
}));

import { getViewer, viewerFor } from "@/lib/server/supabaseAuth";

const noSession = async () => null;
// the stand-in carries the KINDRED_AUTH_BYPASS email, as a real session carries its own
const STAND_IN = { id: "kindred:bypass", role: "helper", email: "a@example.test" };

afterEach(() => {
  vi.unstubAllEnvs();
  head.host = "localhost:3102";
});

describe("viewerFor: the stand-in session", () => {
  it("is off unless the variable is set", async () => {
    expect(await viewerFor(undefined, "localhost:3102", { NODE_ENV: "development" }, noSession)).toBeNull();
    expect(await viewerFor(undefined, "localhost:3102", { NODE_ENV: "development", KINDRED_AUTH_BYPASS: "" }, noSession)).toBeNull();
  });

  it("works outside production for a localhost Host", async () => {
    for (const host of ["localhost:3102", "127.0.0.1:3102", "[::1]:3102", "localhost"]) {
      expect(await viewerFor(undefined, host, { NODE_ENV: "development", KINDRED_AUTH_BYPASS: "a@example.test" }, noSession)).toEqual(STAND_IN);
    }
  });

  it("KINDRED_AUTH_BYPASS_APPLE=1 makes it an Apple account, for the app's Apple delete path; still never in production", async () => {
    const env = { NODE_ENV: "development", KINDRED_AUTH_BYPASS: "a@example.test", KINDRED_AUTH_BYPASS_APPLE: "1" };
    expect(await viewerFor(undefined, "127.0.0.1:3102", env, noSession)).toEqual({ ...STAND_IN, id: "kindred:apple:bypass" });
    expect(await viewerFor(undefined, "127.0.0.1:3102", { ...env, NODE_ENV: "production" }, noSession)).toBeNull();
  });

  it("does nothing for any other Host, or none", async () => {
    for (const host of ["snap.kindred-ai.dev", "kindred-snap.vercel.app", "localhost.evil.example", "10.0.0.2:3102", null]) {
      expect(await viewerFor(undefined, host, { NODE_ENV: "development", KINDRED_AUTH_BYPASS: "a@example.test" }, noSession)).toBeNull();
    }
  });

  it("does nothing in a production build, even on localhost", async () => {
    expect(await viewerFor(undefined, "localhost:3100", { NODE_ENV: "production", KINDRED_AUTH_BYPASS: "a@example.test" }, noSession)).toBeNull();
  });

  it("a real session wins over it", async () => {
    const verify = async (token: string | null | undefined) => (token === "t" ? { sub: "google-sub", email: "x@example.test", exp: 0 } : null);
    expect(await viewerFor("t", "localhost:3102", { NODE_ENV: "development", KINDRED_AUTH_BYPASS: "a@example.test" }, verify)).toEqual({ id: "kindred:google-sub", role: "helper", email: "x@example.test" });
  });
});

describe("getViewer, as the pages call it", () => {
  it("a production build with the variable set treats a localhost request as signed out", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("KINDRED_AUTH_BYPASS", "a@example.test");
    expect(await getViewer()).toBeNull();
  });

  it("outside production it answers for localhost only", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("KINDRED_AUTH_BYPASS", "a@example.test");
    expect(await getViewer()).toEqual(STAND_IN);
    head.host = "snap.kindred-ai.dev";
    expect(await getViewer()).toBeNull();
  });

  it("without the variable nobody is signed in", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("KINDRED_AUTH_BYPASS", "");
    expect(await getViewer()).toBeNull();
  });
});

describe("where the variable is set", () => {
  const servers = [config.webServer].flat().filter((s) => s != null);

  it("only for the Playwright `next dev` servers on 127.0.0.1: 3102, 3104 with Fast Scan on, and 3106 with its pay step on", () => {
    const withIt = servers.filter((s) => s.env && "KINDRED_AUTH_BYPASS" in s.env);
    expect(withIt.map((s) => s.command)).toEqual(["npx next dev -p 3102 -H 127.0.0.1", "npx next dev -p 3104 -H 127.0.0.1", "npx next dev -p 3106 -H 127.0.0.1"]);
    expect(withIt.map((s) => s.url)).toEqual(["http://127.0.0.1:3102", "http://127.0.0.1:3104", "http://127.0.0.1:3106"]);
  });

  it("the production-build server does not get it", () => {
    const start = servers.filter((s) => /npm run start/.test(s.command));
    expect(start.length).toBeGreaterThan(0);
    for (const s of start) expect(s.env ?? {}).not.toHaveProperty("KINDRED_AUTH_BYPASS");
  });

  it("no tracked file sets it outside the Playwright config: no env file, no Vercel or CI config", () => {
    const files = execFileSync("git", ["grep", "-l", "KINDRED_AUTH_BYPASS"], { encoding: "utf8" }).trim().split("\n");
    // the config sets it; the auth code reads it; CLAUDE.md documents it; unit tests stub or clear it per test
    const allowed = (f: string) =>
      ["playwright.config.ts", "src/lib/server/kindred-auth.ts", "src/lib/server/session.ts", "src/lib/server/supabaseAuth.ts", "CLAUDE.md"].includes(f) || /^tests\/[\w.-]+\.test\.ts$/.test(f);
    expect(files.filter((f) => !allowed(f))).toEqual([]);
    // and none of the places a deployment reads it from
    expect(files.filter((f) => /^\.env|vercel\.(json|ts)$|^\.github\/|next\.config|package\.json/.test(f))).toEqual([]);
  });
});
