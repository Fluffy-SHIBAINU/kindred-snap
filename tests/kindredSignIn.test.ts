import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createVerifier, type Verifier } from "@/lib/server/kindred-auth";
import { viewerFrom } from "@/lib/server/supabaseAuth";
import { providerOf } from "@/lib/server/session";
import { appleRevokeUrl, returnPath, shownEmail, SIGN_OUT_URL, signInUrl } from "@/lib/signIn";

/** Kindred ID sign-in: the session check against a key made here (no network), and the return address kept on Snap. */

const ISSUER = "https://id.kindred-ai.dev";
const AUDIENCE = "kindred-ai.dev";
let verify: Verifier;
let sign: (claims: Record<string, unknown>, o?: { iss?: string; aud?: string; exp?: number; typ?: string; kid?: string }) => Promise<string>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" };
  verify = createVerifier(createLocalJWKSet({ keys: [jwk] }));
  sign = (claims, o = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid: o.kid ?? "k1", typ: o.typ ?? "JWT" })
      .setIssuer(o.iss ?? ISSUER)
      .setAudience(o.aud ?? AUDIENCE)
      .setSubject("google-sub-1")
      .setIssuedAt()
      .setExpirationTime(o.exp ?? Math.floor(Date.now() / 1000) + 3600)
      .sign(privateKey);
});

describe("session check", () => {
  it("a valid Kindred session is a helper whose owner id is the account subject", async () => {
    expect(await viewerFrom(await sign({ email: "helper@example.com" }), verify)).toEqual({ id: "kindred:google-sub-1", role: "helper", email: "helper@example.com" });
  });

  it("no cookie, garbage, or a session from elsewhere is signed out", async () => {
    expect(await viewerFrom(undefined, verify)).toBeNull();
    expect(await viewerFrom("not-a-jwt", verify)).toBeNull();
    expect(await viewerFrom(await sign({ email: "a@example.com" }, { iss: "https://evil.example" }), verify)).toBeNull();
    expect(await viewerFrom(await sign({ email: "a@example.com" }, { aud: "evil.example" }), verify)).toBeNull();
    expect(await viewerFrom(await sign({ email: "a@example.com" }, { exp: Math.floor(Date.now() / 1000) - 3600 }), verify)).toBeNull();
    expect(await viewerFrom(await sign({ email: "a@example.com" }, { kid: "unknown" }), verify)).toBeNull();
  });

  it("the Issuer's OAuth state cookie never passes as a session", async () => {
    expect(await viewerFrom(await sign({ email: "a@example.com" }, { typ: "kindred-oauth" }), verify)).toBeNull();
  });

  it("a token without an email is refused", async () => {
    expect(await viewerFrom(await sign({}), verify)).toBeNull();
  });

  it("an unsigned token is refused", async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const none = `${b64({ alg: "none" })}.${b64({ iss: ISSUER, aud: AUDIENCE, sub: "x", email: "a@example.com", exp: 4102444800 })}.`;
    expect(await viewerFrom(none, verify)).toBeNull();
  });
});

describe("return address", () => {
  it("keeps a path on Snap", () => {
    expect(returnPath("/snap")).toBe("/snap");
    expect(returnPath("/case/abc/result?x=1")).toBe("/case/abc/result?x=1");
  });

  it("anything that could leave Snap goes to the start page", () => {
    for (const raw of ["//evil.example/x", "/.//evil.example", "/..//evil.example", "/%2e//evil.example", "/./%2e//evil.example", "/\\evil.example", "https://evil.example/", "javascript:alert(1)", "evil.example", "/a b", "/a\nb", "", undefined, ["/snap"], "/" + "a".repeat(2000)]) {
      expect(returnPath(raw)).toBe("/");
    }
  });

  it("never comes back to sign-in (a loop) or to the removed /private path", () => {
    expect(returnPath("/sign-in")).toBe("/");
    expect(returnPath("/sign-in?next=/snap")).toBe("/");
    expect(returnPath("/private")).toBe("/");
  });

  it("the login address names only Snap's own origin", () => {
    expect(signInUrl("/snap")).toBe("https://id.kindred-ai.dev/login?provider=google&return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2Fsnap");
    expect(signInUrl("//evil.example")).toBe("https://id.kindred-ai.dev/login?provider=google&return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2F");
  });

  it("the web's link names Google (a browser holding an Apple session would otherwise go to Apple); the app may name Apple", () => {
    expect(new URL(signInUrl("/account")).searchParams.get("provider")).toBe("google");
    expect(signInUrl("/account", "apple")).toBe("https://id.kindred-ai.dev/login?provider=apple&return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2Faccount");
    expect(appleRevokeUrl("/account")).toBe("https://id.kindred-ai.dev/login?provider=apple&return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2Faccount&revoke=1");
    expect(new URL(appleRevokeUrl("https://evil.example/")).searchParams.get("return_to")).toBe("https://snap.kindred-ai.dev/");
  });

  it("Apple's stand-in address is never shown; every other address is", () => {
    expect(shownEmail("000111.synthetic@apple.invalid")).toBe("");
    expect(shownEmail("x1y2@privaterelay.appleid.com")).toBe("x1y2@privaterelay.appleid.com");
    expect(shownEmail("helper@example.com")).toBe("helper@example.com");
    expect(shownEmail(undefined)).toBe("");
  });

  it("an Apple subject is its own account: never the Google account with the same email", async () => {
    const apple = { sub: "apple:000111.synthetic", email: "helper@example.com", exp: 4102444800 };
    const google = { sub: "google-sub-1", email: "helper@example.com", exp: 4102444800 };
    const a = await viewerFrom("t", async () => apple);
    const g = await viewerFrom("t", async () => google);
    expect(a?.id).toBe("kindred:apple:000111.synthetic");
    expect(a?.id).not.toBe(g?.id);
    expect(providerOf(a!.id)).toBe("apple");
    expect(providerOf(g!.id)).toBe("google");
  });

  it("sign out goes to the Issuer's confirm page and back to Snap", () => {
    expect(SIGN_OUT_URL).toBe("https://id.kindred-ai.dev/logout?return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2F");
  });
});
