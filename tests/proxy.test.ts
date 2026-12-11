import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

/** The sign-in front door: a signed-out visit to a case entry point goes to sign-in and back to the same path and query. */

const ENTRY_POINTS = ["/snap", "/case/walk-ABC234/result?income=3756000&hh=1", "/case/abc", "/case/abc/done", "/account", "/resume", "/sample"];

const call = (path: string, method = "GET", host = "snap.kindred-ai.dev") =>
  proxy(new NextRequest(`https://${host}${path}`, { method, headers: { host } }));
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";

afterEach(() => vi.unstubAllEnvs());

describe("proxy", () => {
  it("covers every case entry point and leaves Home, the practice bill, sign-in, staff and /demo alone", () => {
    expect(config.matcher).toEqual(["/snap", "/case/:path*", "/account", "/resume", "/sample", "/pay/:path*", "/admin", "/admin/:path*"]);
  });

  for (const path of ENTRY_POINTS) {
    it(`signed out: ${path} goes to sign-in and back`, async () => {
      for (const method of ["GET", "HEAD"]) {
        const res = await call(path, method);
        expect(res.status).toBe(303);
        const to = new URL(res.headers.get("location")!);
        expect(to.origin + to.pathname).toBe("https://snap.kindred-ai.dev/sign-in");
        expect(to.searchParams.get("next")).toBe(path);
      }
    });
  }

  it("lets a POST through: server actions refuse in code (requireViewer, caseAccess)", async () => {
    expect(passes(await call("/snap", "POST"))).toBe(true);
  });

  it("an invalid session cookie is signed out", async () => {
    const res = await proxy(new NextRequest("https://snap.kindred-ai.dev/account", { headers: { host: "snap.kindred-ai.dev", cookie: "kindred_session=not-a-jwt" } }));
    expect(res.status).toBe(303);
  });

  it("an old snap_visitor cookie is signed out", async () => {
    const res = await proxy(new NextRequest("https://snap.kindred-ai.dev/resume", { headers: { host: "snap.kindred-ai.dev", cookie: "snap_visitor=11111111-1111-4111-8111-111111111111" } }));
    expect(res.status).toBe(303);
  });

  it("signed in (the stand-in session on localhost, outside production): passes", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("KINDRED_AUTH_BYPASS", "a@example.test");
    for (const path of ENTRY_POINTS) expect(passes(await call(path, "GET", "localhost:3102"))).toBe(true);
    // the same request in a production build is signed out
    vi.stubEnv("NODE_ENV", "production");
    expect((await call("/snap", "GET", "localhost:3102")).status).toBe(303);
  });
});
