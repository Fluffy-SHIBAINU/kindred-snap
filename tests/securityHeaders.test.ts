import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

// the values at 424921a; vitest runs with NODE_ENV=test, so the development policy (with 'unsafe-eval') applies
const CSP_AT_424921A =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
const PRIVATE_AT_424921A = {
  source: "/private",
  headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }],
};

async function entries() {
  const list = await nextConfig.headers!();
  const all = list.find((e) => e.source === "/(.*)");
  const priv = list.find((e) => e.source === "/private");
  if (!all || !priv) throw new Error("missing header entry");
  return { all, priv };
}

const values = (headers: { key: string; value: string }[], key: string) => headers.filter((h) => h.key === key).map((h) => h.value);

describe("security headers", () => {
  it("every route sends nosniff, once", async () => {
    const { all } = await entries();
    expect(values(all.headers, "X-Content-Type-Options")).toEqual(["nosniff"]);
  });

  it("every route sends the Permissions-Policy, once", async () => {
    const { all } = await entries();
    expect(values(all.headers, "Permissions-Policy")).toEqual(["camera=(self), microphone=(), geolocation=()"]);
  });

  it("the policy keeps the camera, clipboard and share sheet the app uses", async () => {
    const { all } = await entries();
    const [policy] = values(all.headers, "Permissions-Policy");
    expect(policy).toBeDefined();
    expect(policy).not.toContain("clipboard-write");
    expect(policy).not.toContain("web-share");
    expect(policy).not.toContain("camera=()");
  });

  it("the CSP and the /private entry are unchanged", async () => {
    const { all, priv } = await entries();
    expect(values(all.headers, "Content-Security-Policy")).toEqual([CSP_AT_424921A]);
    expect(priv).toEqual(PRIVATE_AT_424921A);
  });
});
