import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminPaymentsPage from "@/app/admin/payments/page";
import AdminUsersPage from "@/app/admin/users/page";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { loadCaseFixture } from "@/lib/fixtures";
import { adminEmails, adminFor } from "@/lib/server/admin";
import type { Purchase } from "@/lib/types";
import { proxy } from "@/proxy";

/**
 * /admin/users: an admin is a verified session whose email is on SNAP_ADMIN_EMAILS. Everyone else, signed in or out,
 * gets what a missing path gets: the proxy rewrites to an unmatched path (tests/e2e compares the two answers byte for
 * byte), and the page refuses again with notFound(). Tokens here are unsigned stand-ins: only the verifier is replaced.
 */

const jar = vi.hoisted(() => new Map<string, string>());
const host = vi.hoisted(() => ({ value: "snap.kindred-ai.dev" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined), getAll: () => [], set: () => {} }),
  headers: async () => new Headers({ host: host.value }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
/** A JWT-shaped stand-in: the mocked verifier reads its payload, as the real one would after checking the signature. */
const token = (claims: Record<string, unknown>) => ["e30", Buffer.from(JSON.stringify({ exp: 4102444800, ...claims })).toString("base64url"), "sig"].join(".");
vi.mock("@/lib/server/kindred-auth", async (original) => ({
  ...(await original<object>()),
  verifySession: async (t: string | undefined) => {
    if (!t || t.split(".").length !== 3) return null;
    const p = JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
    return typeof p.sub === "string" && typeof p.email === "string" && p.email ? { sub: p.sub, email: p.email, exp: p.exp } : null;
  },
}));

const ADMIN = token({ sub: "admin-1", email: "Admin@Example.test" });
const OTHER = token({ sub: "user-2", email: "user@example.test" });
const UNVERIFIED = token({ sub: "admin-1", email: "admin@example.test", email_verified: false });
const VERIFIED = token({ sub: "admin-1", email: "admin@example.test", email_verified: true });
const LIST = " other@example.test , ADMIN@example.test ,, ";

let store: Store;
const as = (t: string | null) => {
  jar.clear();
  if (t) jar.set("kindred_session", t);
};
const call = (path: string, t: string | null, method = "GET") =>
  proxy(new NextRequest(`https://snap.kindred-ai.dev${path}`, { method, headers: { host: "snap.kindred-ai.dev", ...(t ? { cookie: `kindred_session=${t}` } : {}) } }));
const missing = (res: Response) => res.headers.get("x-middleware-rewrite") === "https://snap.kindred-ai.dev/_admin-not-found" && res.status === 200 && !res.headers.get("location");
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";
const notFoundOf = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    return String((e as { digest?: string }).digest ?? "").startsWith("NEXT_HTTP_ERROR_FALLBACK;404");
  }
  return false;
};

beforeEach(async () => {
  vi.stubEnv("SNAP_ADMIN_EMAILS", LIST);
  vi.stubEnv("KINDRED_AUTH_BYPASS", "");
  host.value = "snap.kindred-ai.dev";
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  as(null);
});
afterEach(() => vi.unstubAllEnvs());

describe("who is an admin", () => {
  it("reads SNAP_ADMIN_EMAILS comma separated, trimmed, without case, with empty entries dropped", () => {
    expect([...adminEmails({ SNAP_ADMIN_EMAILS: LIST })]).toEqual(["other@example.test", "admin@example.test"]);
    expect(adminEmails({}).size).toBe(0);
    expect(adminEmails({ SNAP_ADMIN_EMAILS: " , " }).size).toBe(0);
  });

  it("a verified session on the list, whatever its case; nobody else", async () => {
    expect((await adminFor(ADMIN, "snap.kindred-ai.dev"))?.id).toBe("kindred:admin-1");
    expect(await adminFor(OTHER, "snap.kindred-ai.dev")).toBeNull();
    expect(await adminFor(undefined, "snap.kindred-ai.dev")).toBeNull();
    expect(await adminFor("not-a-token", "snap.kindred-ai.dev")).toBeNull();
  });

  it("a token that carries email_verified must carry true", async () => {
    expect(await adminFor(UNVERIFIED, "snap.kindred-ai.dev")).toBeNull();
    expect((await adminFor(VERIFIED, "snap.kindred-ai.dev"))?.id).toBe("kindred:admin-1");
    expect(await adminFor(token({ sub: "admin-1", email: "admin@example.test", email_verified: "true" }), "snap.kindred-ai.dev")).toBeNull();
  });

  it("empty or missing SNAP_ADMIN_EMAILS: nobody, including a session with an empty email", async () => {
    for (const value of [undefined, "", " ", ","]) {
      const env = { SNAP_ADMIN_EMAILS: value, NODE_ENV: "development", KINDRED_AUTH_BYPASS: "" };
      expect(await adminFor(ADMIN, "snap.kindred-ai.dev", env)).toBeNull();
      expect(await adminFor(token({ sub: "x", email: "" }), "snap.kindred-ai.dev", env)).toBeNull();
      // the local stand-in session with an empty email
      expect(await adminFor(undefined, "localhost:3102", { ...env, KINDRED_AUTH_BYPASS: " " })).toBeNull();
    }
    // a list that holds only separators never matches an empty or blank email
    expect(await adminFor(undefined, "localhost:3102", { SNAP_ADMIN_EMAILS: " ,", NODE_ENV: "development", KINDRED_AUTH_BYPASS: " " })).toBeNull();
  });

  it("the email comes from the session only: a stored row or a request field names nobody", async () => {
    await store.accounts.saveName("kindred:user-2", "admin@example.test", null, "2026-12-01T00:00:00.000Z");
    expect(await adminFor(OTHER, "snap.kindred-ai.dev")).toBeNull();
    expect(missing(await call("/admin/users?email=admin@example.test", OTHER))).toBe(true);
  });
});

describe("the proxy: every non-admin gets a missing path", () => {
  for (const path of ["/admin/users", "/admin", "/admin/users?x=1", "/admin/anything"]) {
    it(`${path}: signed out, signed in not on the list, or unverified, any method; never sign-in`, async () => {
      for (const t of [null, OTHER, UNVERIFIED, "not-a-token"]) for (const method of ["GET", "HEAD", "POST"]) expect(missing(await call(path, t, method)), `${t} ${method}`).toBe(true);
    });
  }

  it("an admin passes", async () => {
    expect(passes(await call("/admin/users", ADMIN))).toBe(true);
  });

  it("nobody passes when the list is empty or missing", async () => {
    for (const value of ["", undefined]) {
      vi.stubEnv("SNAP_ADMIN_EMAILS", value as string);
      expect(missing(await call("/admin/users", ADMIN))).toBe(true);
    }
  });
});

describe("/admin/users", () => {
  const seedAccounts = async () => {
    const fx = loadCaseFixture("main");
    const own = async (id: string, owner: string) => store.cases.put({ ...fx.case, id, code: `SNAP-${id.toUpperCase().padEnd(6, "X").slice(0, 6)}`, ownerId: owner });
    await store.accounts.touch("kindred:zero", "zero@example.test", "2026-12-01T00:00:00.000Z");
    await store.accounts.saveName("kindred:one", "one@example.test", "<b>One</b>", "2026-12-03T00:00:00.000Z");
    await store.accounts.touch("kindred:many", "many@example.test", "2026-12-02T00:00:00.000Z");
    await own("one1", "kindred:one");
    for (const id of ["many1", "many2", "many3"]) await own(id, "kindred:many");
    // a tombstone is still a case row
    await own("many4", "kindred:many");
    await store.deleteCaseData("many4");
    return fx;
  };

  it("an admin sees every account, newest last seen first, with its case count, and nothing of a case", async () => {
    const fx = await seedAccounts();
    as(ADMIN);
    const html = renderToStaticMarkup(await AdminUsersPage());
    expect(html).toContain("<h1");
    expect(html).toContain("3 accounts");
    const rows = [...html.matchAll(/<tr><td[^>]*>([^<]*)<\/td><td>([^<]*)<\/td>.*?<td class="font-mono">(\d+)<\/td><\/tr>/g)].map((m) => [m[1], m[2], m[3]]);
    expect(rows).toEqual([
      ["one@example.test", "&lt;b&gt;One&lt;/b&gt;", "1"],
      ["many@example.test", "", "4"],
      ["zero@example.test", "", "0"],
    ]);
    expect(html).not.toContain("<b>One</b>");
    for (const col of ["Email", "Name", "First seen", "Last seen", "Cases"]) expect(html).toContain(`>${col}</th>`);
    // nothing of a case: no patient, hospital, amount, code, case id or link into a case
    expect(html).not.toContain(fx.case.patientName);
    expect(html).not.toContain(fx.case.hospitalName);
    expect(html).not.toMatch(/\$\d|466|SNAP-|\/case\/|one1|many1|href=/);
    expect(html).not.toContain("Showing the newest");
  });

  it("says so when capped at the newest 500", async () => {
    for (let i = 0; i < 501; i++) await store.accounts.touch(`kindred:u${i}`, `u${i}@example.test`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString());
    as(ADMIN);
    const html = renderToStaticMarkup(await AdminUsersPage());
    expect(html).toContain("501 accounts");
    expect(html).toContain("Showing the newest 500 by last seen.");
    expect(html.match(/<tr>/g)).toHaveLength(501);
    expect(html).not.toContain("u0@example.test");
  });

  it("the page itself refuses anyone else with notFound()", async () => {
    for (const t of [null, OTHER, UNVERIFIED]) {
      as(t);
      expect(await notFoundOf(() => AdminUsersPage())).toBe(true);
    }
    vi.stubEnv("SNAP_ADMIN_EMAILS", "");
    as(ADMIN);
    expect(await notFoundOf(() => AdminUsersPage())).toBe(true);
  });
});

describe("/admin/payments: refund notes", () => {
  const paid = (id: string, refundNote?: string): Purchase => ({
    id, accountId: "kindred:payer-a", kind: "fast_scan", source: "stripe", livemode: false, status: "paid", intendedCaseId: "case-a",
    createdAt: `2026-12-11T01:0${id.length}:00.000Z`, paidAt: "2026-12-11T01:10:00.000Z", amountCents: 99, currency: "usd",
    stripeCheckoutSessionId: `cs_test_${id}`, stripePaymentIntentId: `pi_test_${id}`, ...(refundNote ? { refundNote } : {}),
  });

  it("a row with a refund note is listed under Partial Refunds with its note; a row without one is not", async () => {
    await store.purchases.insertOnce(paid("p1", "50 of 99 usd refunded"));
    await store.purchases.insertOnce(paid("p22"));
    as(ADMIN);
    const html = renderToStaticMarkup(await AdminPaymentsPage());
    expect(html).toContain("<th scope=\"col\">Refund note</th>");
    const section = html.slice(html.indexOf("Partial Refunds"));
    expect(section).toContain("<td>50 of 99 usd refunded</td>");
    expect(section).toContain("pi_test_p1");
    expect(section).not.toContain("pi_test_p22");
  });

  it("with no refund note anywhere, Partial Refunds says None and no note shows", async () => {
    await store.purchases.insertOnce(paid("p1"));
    as(ADMIN);
    const html = renderToStaticMarkup(await AdminPaymentsPage());
    const section = html.slice(html.indexOf("Partial Refunds"));
    expect(section).toContain("None.");
    expect(html).not.toContain("refunded</td>");
  });
});
