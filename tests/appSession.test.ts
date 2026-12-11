import { createHash, randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as signedIn } from "@/app/app/signed-in/route";
import { POST as sessionPost } from "@/app/api/v1/session/route";
import { GET as signIn } from "@/app/sign-in/route";
import { MemoryStore, type Store } from "@/lib/adapters/store";
import { APP_CALLBACK, CODE_PREFIX, CODE_TTL_MS, challengeOf, issueCode, redeemCode } from "@/lib/server/appSession";

/**
 * The iPhone app's sign-in handoff: /app/signed-in turns the request's Kindred session into a one-time code for the app's
 * fixed callback; /api/v1/session redeems it once, with the PKCE verifier, within 60 s. Nothing about it is logged.
 */

const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null, user: null as { sub: string; email: string; exp: number } | null }));
vi.mock("@/lib/server/supabaseAuth", () => ({ getViewer: async () => session.viewer }));
vi.mock("@/lib/server/kindred-auth", async (original) => ({ ...(await original<typeof import("@/lib/server/kindred-auth")>()), verifySession: async () => session.user }));

const TOKEN = "header.payload.signature";
const verifier = () => randomBytes(32).toString("base64url");
let store: Store;

beforeEach(() => {
  store = new MemoryStore();
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  session.viewer = null;
  session.user = null;
});

const rows = () => store.meta.list(CODE_PREFIX);

describe("one-time codes", () => {
  it("are random, at least 128 bits, and stored only as a hash with no readable token", async () => {
    const v = verifier();
    const a = await issueCode(store, TOKEN, challengeOf(v));
    const b = await issueCode(store, TOKEN, challengeOf(v));
    expect(a).not.toBe(b);
    expect(Buffer.from(a, "base64url").length).toBeGreaterThanOrEqual(16);
    const stored = await rows();
    expect(stored).toHaveLength(2);
    const keys = stored.map(([k]) => k);
    expect(keys).toContain(CODE_PREFIX + createHash("sha256").update(a).digest("hex"));
    for (const [k, value] of stored) {
      expect(k).not.toContain(a);
      expect(value).not.toContain(a);
      expect(value).not.toContain(TOKEN);
      expect(value).not.toContain(Buffer.from(TOKEN).toString("base64url"));
    }
  });

  it("redeem once with the right verifier; the row is gone after", async () => {
    const v = verifier();
    const code = await issueCode(store, TOKEN, challengeOf(v));
    expect(await redeemCode(store, code, v)).toBe(TOKEN);
    expect(await rows()).toHaveLength(0);
    expect(await redeemCode(store, code, v)).toBeNull();
  });

  it("a wrong verifier is refused and the code is spent", async () => {
    const v = verifier();
    const code = await issueCode(store, TOKEN, challengeOf(v));
    expect(await redeemCode(store, code, verifier())).toBeNull();
    expect(await rows()).toHaveLength(0);
    expect(await redeemCode(store, code, v)).toBeNull();
  });

  it("an expired code is refused and deleted", async () => {
    const v = verifier();
    const t = Date.now();
    const code = await issueCode(store, TOKEN, challengeOf(v), t);
    expect(await redeemCode(store, code, v, t + CODE_TTL_MS)).toBeNull();
    expect(await rows()).toHaveLength(0);
  });

  it("an expired, never-redeemed row is gone after the next code is created", async () => {
    const t = Date.now();
    await issueCode(store, TOKEN, challengeOf(verifier()), t);
    await issueCode(store, TOKEN, challengeOf(verifier()), t + CODE_TTL_MS + 1);
    expect(await rows()).toHaveLength(1);
  });

  it("an expired, never-redeemed row is gone after the next redeem of any code", async () => {
    const t = Date.now();
    await issueCode(store, TOKEN, challengeOf(verifier()), t);
    expect(await redeemCode(store, "x".repeat(43), verifier(), t + CODE_TTL_MS + 1)).toBeNull();
    expect(await rows()).toHaveLength(0);
  });

  it("malformed codes and verifiers are refused", async () => {
    for (const [c, v] of [[undefined, verifier()], ["short", verifier()], ["x".repeat(43), "short"], [42, verifier()]] as const) {
      expect(await redeemCode(store, c, v)).toBeNull();
    }
  });
});

describe("/app/signed-in", () => {
  const challenge = challengeOf(verifier());
  const open = (q: string, cookie?: string) =>
    signedIn(new NextRequest("https://snap.kindred-ai.dev/app/signed-in" + q, cookie ? { headers: { cookie: `kindred_session=${cookie}` } } : undefined));

  it("a bad or missing challenge is 400 and issues nothing", async () => {
    session.viewer = { id: "kindred:s", role: "helper" };
    for (const q of ["", "?challenge=abc", "?challenge=" + "%2F".repeat(43)]) expect((await open(q, TOKEN)).status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });

  it("signed out: through /sign-in, which comes back here with the challenge", async () => {
    const res = await open("?challenge=" + challenge);
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/sign-in");
    expect(loc.searchParams.get("next")).toBe("/app/signed-in?challenge=" + challenge);
    expect(await rows()).toHaveLength(0);
  });

  it("signed in: a code to the fixed app callback, never to anywhere a parameter names", async () => {
    session.viewer = { id: "kindred:s", role: "helper" };
    const res = await open(`?challenge=${challenge}&next=https%3A%2F%2Fevil.example&callback=evil%3A%2F%2Fx`, TOKEN);
    expect(res.status).toBe(303);
    const loc = res.headers.get("location")!;
    expect(loc.startsWith(APP_CALLBACK + "?code=")).toBe(true);
    expect(loc).not.toContain("evil");
    expect(loc).not.toContain(TOKEN);
    expect(await rows()).toHaveLength(1);
  });
});

describe("/sign-in's next carries the app's return", () => {
  const target = async (next: string) => (await signIn(new NextRequest("https://snap.kindred-ai.dev/sign-in?next=" + encodeURIComponent(next)))).headers.get("location")!;
  const challenge = challengeOf(verifier());

  it("the nested query survives to the Issuer's return address", async () => {
    const loc = new URL(await target("/app/signed-in?challenge=" + challenge));
    expect(loc.origin).toBe("https://id.kindred-ai.dev");
    expect(loc.searchParams.get("return_to")).toBe("https://snap.kindred-ai.dev/app/signed-in?challenge=" + challenge);
  });

  it("an absolute or scheme-relative next is refused", async () => {
    for (const next of ["kindredsnap://signed-in?code=x", "https://evil.example/app/signed-in", "//evil.example/app/signed-in"]) {
      expect(new URL(await target(next)).searchParams.get("return_to")).toBe("https://snap.kindred-ai.dev/");
    }
  });
});

describe("/api/v1/session", () => {
  const redeem = (body: unknown, headers: Record<string, string> = {}) =>
    sessionPost(new Request("https://snap.kindred-ai.dev/api/v1/session", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }));

  it("redeems a code for the session and its expiry, once", async () => {
    session.user = { sub: "s", email: "a@example.com", exp: 1_900_000_000 };
    const v = verifier();
    const code = await issueCode(store, TOKEN, challengeOf(v));
    const ok = await redeem({ code, verifier: v });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ token: TOKEN, expiresAt: new Date(1_900_000_000_000).toISOString() });
    expect((await redeem({ code, verifier: v })).status).toBe(400);
  });

  it("a session the Issuer no longer accepts is refused", async () => {
    const v = verifier();
    const code = await issueCode(store, TOKEN, challengeOf(v));
    expect((await redeem({ code, verifier: v })).status).toBe(400);
  });

  it("refuses bad bodies and other sites' pages", async () => {
    expect((await redeem({})).status).toBe(400);
    expect((await sessionPost(new Request("https://snap.kindred-ai.dev/api/v1/session", { method: "POST", body: "nope" }))).status).toBe(400);
    expect((await redeem({ code: "x", verifier: "y" }, { origin: "https://evil.example" })).status).toBe(403);
  });
});
