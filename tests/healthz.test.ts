import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), connection: async () => {} }));

import { GET } from "@/app/healthz/route";

describe("/healthz", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("answers 200, ok, and is never cached", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("reports the deployed commit", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc");
    expect(await (await GET()).json()).toEqual({ ok: true, commit: "abc" });
  });

  it("reports null when the commit is not exposed", async () => {
    // stub first so unstubAllEnvs restores the original value after the delete
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "x");
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    expect(await (await GET()).json()).toEqual({ ok: true, commit: null });
  });
});
