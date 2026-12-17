import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccountAction, saveProfile } from "@/app/(caregiver)/account/actions";
import AccountPage from "@/app/(caregiver)/account/page";
import { POST as deletePost } from "@/app/api/v1/account/delete/route";
import { GET as accountGet } from "@/app/api/v1/account/route";
import { POST as createPost } from "@/app/api/v1/cases/route";
import { GET as homeGet } from "@/app/api/v1/home/route";
import { GET as profileGet, POST as profilePost } from "@/app/api/v1/profile/route";
import { GET as signInGet } from "@/app/sign-in/route";
import { MemoryStore, seedDemo, SupabaseStore, type Store } from "@/lib/adapters/store";
import type { SupabaseLike } from "@/lib/adapters/store/supabase";
import { cleanName, NAME_MAX, noteAccount, resetAccountTouches, TOUCH_INTERVAL_MS } from "@/lib/server/accounts";
import { DELETE_ACCOUNT_TEXT } from "@/lib/server/deleteAccount";
import { SIGN_OUT_URL } from "@/lib/signIn";

/**
 * The accounts row and the Profile section of Account (web page, server action, /api/v1/profile). The session runs
 * through the real getViewer: only the Kindred ID verifier is stood in for, so a cookie value names the account.
 */

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ host: "snap.kindred-ai.dev" }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// two synthetic Google accounts: the cookie value is the token, the verifier answers its claims
const SESSIONS = vi.hoisted(() => ({
  "token-a": { sub: "user-a", email: "profile-a@example.test", exp: 4102444800 },
  "token-b": { sub: "user-b", email: "profile-b@example.test", exp: 4102444800 },
  // two synthetic Apple accounts: one with Apple's stand-in address, one sharing Google account A's address
  "token-apple": { sub: "apple:000111.synthetic", email: "000111.synthetic@apple.invalid", exp: 4102444800 },
  "token-apple-a": { sub: "apple:000222.synthetic", email: "profile-a@example.test", exp: 4102444800 },
}) as Record<string, { sub: string; email: string; exp: number }>);
vi.mock("@/lib/server/kindred-auth", async (original) => ({
  ...(await original<object>()),
  verifySession: async (token: string | undefined) => (token ? (SESSIONS[token] ?? null) : null),
}));

const A = "kindred:user-a";
const B = "kindred:user-b";
const BASE = "http://localhost:3000";
let store: Store;

const as = (token: "token-a" | "token-b" | "token-apple" | "token-apple-a" | null) => {
  jar.clear();
  if (token) jar.set("kindred_session", token);
};
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const post = (path: string, body?: FormData) => new NextRequest(BASE + path, { method: "POST", body });
const get = (path: string) => new NextRequest(BASE + path);
const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });
/** Runs a server action and returns the path it redirected to. */
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
  throw new Error("no redirect");
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const page = async (profile?: string, more: { apple_revoked?: string } = {}) =>
  renderToStaticMarkup(await AccountPage({ searchParams: Promise.resolve({ ...(profile ? { profile } : {}), ...more }) }));

beforeEach(async () => {
  process.env.STAFF_BYPASS = "0";
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "KINDRED_AUTH_BYPASS"]) delete process.env[k];
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  resetAccountTouches();
  as(null);
});
afterEach(() => vi.restoreAllMocks());

describe("cleanName", () => {
  it("trims, removes control characters and line breaks, and stores empty as null", () => {
    expect(cleanName("  Ann Lee  ")).toEqual({ ok: true, name: "Ann Lee" });
    expect(cleanName("Ann\nLee\r\t\u0000 ")).toEqual({ ok: true, name: "AnnLee" });
    expect(cleanName("   ")).toEqual({ ok: true, name: null });
    expect(cleanName(null)).toEqual({ ok: true, name: null });
    expect(cleanName("<b>x</b>")).toEqual({ ok: true, name: "<b>x</b>" });
  });

  it(`allows ${NAME_MAX} characters, counted as a person sees them, and refuses more without cutting`, () => {
    expect(cleanName("a".repeat(NAME_MAX))).toEqual({ ok: true, name: "a".repeat(NAME_MAX) });
    expect(cleanName("🙂".repeat(NAME_MAX))).toEqual({ ok: true, name: "🙂".repeat(NAME_MAX) });
    expect(cleanName("a".repeat(NAME_MAX + 1))).toEqual({ ok: false, error: "too_long" });
    // the length is counted after trimming
    expect(cleanName(` ${"a".repeat(NAME_MAX)} `)).toEqual({ ok: true, name: "a".repeat(NAME_MAX) });
  });
});

describe("recording the account", () => {
  it("creates the row on first sight with the session's email, and refreshes it at most once an hour", async () => {
    as("token-a");
    await accountGet();
    await flush();
    expect(await store.accounts.get(A)).toMatchObject({ id: A, email: "profile-a@example.test", name: null });
    const touch = vi.spyOn(store.accounts, "touch");
    await accountGet();
    await homeGet();
    await flush();
    expect(touch).not.toHaveBeenCalled();
    noteAccount(A, "profile-a@example.test", performance.now() + TOUCH_INTERVAL_MS + 1);
    await flush();
    expect(touch).toHaveBeenCalledTimes(1);
  });

  it("a touch keeps a saved name and the first-seen time", async () => {
    await store.accounts.saveName(A, "old@example.test", "Ann", "2026-12-01T00:00:00.000Z");
    await store.accounts.touch(A, "new@example.test", "2026-12-02T00:00:00.000Z");
    expect(await store.accounts.get(A)).toEqual({ id: A, email: "new@example.test", name: "Ann", firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-02T00:00:00.000Z" });
  });

  it("on Supabase, a touch sends only id, email and last_seen_at, so the name and first_seen_at are left alone", async () => {
    const rows: object[] = [];
    const client = { from: () => ({ upsert: (row: object) => (rows.push(row), Promise.resolve({ data: null, error: null })) }) } as unknown as SupabaseLike;
    const supa = new SupabaseStore(client);
    await supa.accounts.touch(A, "a@example.test", "2026-12-02T00:00:00.000Z");
    await supa.accounts.saveName(A, "a@example.test", null, "2026-12-02T00:00:00.000Z");
    expect(rows.map((r) => Object.keys(r).sort())).toEqual([["email", "id", "last_seen_at"], ["email", "id", "last_seen_at", "name"]]);
  });
});

describe("the account write failing", () => {
  const failing = () => {
    const err = () => Promise.reject(new Error("relation accounts does not exist: profile-a@example.test"));
    store.accounts = { get: err, touch: err, saveName: err, newest: err, remove: err };
  };

  it("does not break sign-in, Home, Account or starting a case, and logs no email", async () => {
    failing();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    as("token-a");
    const signIn = await signInGet(get("/sign-in?next=/account"));
    expect(signIn.status).toBe(303);
    expect(signIn.headers.get("location")).toBe(`${BASE}/account`);
    expect((await bodyOf(await homeGet())).body.signedIn).toBe(true);
    expect((await accountGet()).status).toBe(200);
    expect((await bodyOf(await profileGet(get("/api/v1/profile")))).body).toEqual({ screen: "profile", email: "profile-a@example.test", provider: "google", name: null, message: null, deleteText: DELETE_ACCOUNT_TEXT });
    expect(await page()).toContain("profile-a@example.test");
    const started = await bodyOf(await createPost(post("/api/v1/cases", form({ demo: "main" }))));
    expect(started.body.next).toMatch(/^\/case\/walk-\w+\/income$/);
    // a save answers the failed message
    expect(await redirectOf(() => saveProfile(form({ name: "Ann" })))).toBe("/account?profile=failed");
    expect(await page("failed")).toContain("Your name could not be saved. Try again.");
    await flush();
    expect(log).toHaveBeenCalled();
    for (const call of log.mock.calls) expect(call.join(" ")).not.toMatch(/@example\.test/);
  });

  it("a write that never answers does not hold up the request", async () => {
    store.accounts.touch = () => new Promise(() => {});
    as("token-a");
    expect((await accountGet()).status).toBe(200);
  });
});

describe("profile: one's own row only", () => {
  it("saves a name, which reads back after signing out and in, the same on the web and in the app", async () => {
    as("token-a");
    expect(await redirectOf(() => saveProfile(form({ name: "  Ann Lee " })))).toBe("/account?profile=saved");
    as(null);
    as("token-a");
    expect((await bodyOf(await profileGet(get("/api/v1/profile?profile=saved")))).body).toEqual({ screen: "profile", email: "profile-a@example.test", provider: "google", name: "Ann Lee", message: "Saved.", deleteText: DELETE_ACCOUNT_TEXT });
    const html = await page("saved");
    expect(html).toContain('value="Ann Lee"');
    expect(html).toContain("Saved.");
  });

  it("the app's route saves the same way and answers the web's next screen", async () => {
    as("token-a");
    expect(await bodyOf(await profilePost(post("/api/v1/profile", form({ name: "Ann" }))))).toEqual({ status: 200, body: { next: "/account?profile=saved" } });
    expect((await store.accounts.get(A))!.name).toBe("Ann");
  });

  it("empty clears the name", async () => {
    as("token-a");
    await redirectOf(() => saveProfile(form({ name: "Ann" })));
    expect(await redirectOf(() => saveProfile(form({ name: "   " })))).toBe("/account?profile=saved");
    expect((await store.accounts.get(A))!.name).toBeNull();
  });

  it(`over ${NAME_MAX} characters is refused and the saved name is kept`, async () => {
    as("token-a");
    await redirectOf(() => saveProfile(form({ name: "Ann" })));
    expect(await redirectOf(() => saveProfile(form({ name: "a".repeat(NAME_MAX + 1) })))).toBe("/account?profile=too_long");
    expect(await bodyOf(await profilePost(post("/api/v1/profile", form({ name: "a".repeat(NAME_MAX + 1) }))))).toEqual({ status: 200, body: { next: "/account?profile=too_long" } });
    expect((await store.accounts.get(A))!.name).toBe("Ann");
    expect(await page("too_long")).toContain(`Your name is too long. Use ${NAME_MAX} characters or fewer.`);
  });

  it("markup in a name is stored as text and never interpreted", async () => {
    as("token-a");
    await redirectOf(() => saveProfile(form({ name: "<b>x</b>" })));
    expect((await store.accounts.get(A))!.name).toBe("<b>x</b>");
    const html = await page();
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain('value="&lt;b&gt;x&lt;/b&gt;"');
    expect((await bodyOf(await profileGet(get("/api/v1/profile")))).body.name).toBe("<b>x</b>");
  });

  it("account B cannot read or change account A's name by any input", async () => {
    as("token-a");
    await redirectOf(() => saveProfile(form({ name: "Ann" })));
    as("token-b");
    // B reads only B's own profile, whatever the query names
    for (const q of ["", `?id=${A}`, `?account=${A}`, "?email=profile-a@example.test"]) {
      expect((await bodyOf(await profileGet(get(`/api/v1/profile${q}`)))).body).toEqual({ screen: "profile", email: "profile-b@example.test", provider: "google", name: null, message: null, deleteText: DELETE_ACCOUNT_TEXT });
    }
    const html = await page();
    expect(html).not.toContain("Ann");
    expect(html).not.toContain("profile-a@example.test");
    // B's saves, naming A in every field and query it could, change only B's row
    const naming = { name: "Bee", id: A, account: A, email: "profile-a@example.test", accountId: A };
    await redirectOf(() => saveProfile(form(naming)));
    await profilePost(post(`/api/v1/profile?id=${encodeURIComponent(A)}`, form(naming)));
    expect(await store.accounts.get(A)).toMatchObject({ email: "profile-a@example.test", name: "Ann" });
    expect(await store.accounts.get(B)).toMatchObject({ email: "profile-b@example.test", name: "Bee" });
  });

  it("signed out: the route answers 401 and the action goes to sign-in, changing nothing", async () => {
    expect(await bodyOf(await profileGet(get("/api/v1/profile")))).toEqual({ status: 401, body: { error: "unauthenticated" } });
    expect(await bodyOf(await profilePost(post("/api/v1/profile", form({ name: "X" }))))).toEqual({ status: 401, body: { error: "unauthenticated" } });
    expect(await redirectOf(() => saveProfile(form({ name: "X" })))).toBe("/sign-in?next=%2Faccount");
    expect(await store.accounts.get(A)).toBeNull();
  });

  it("another site's Origin changes nothing", async () => {
    as("token-a");
    const r = await profilePost(new NextRequest(BASE + "/api/v1/profile", { method: "POST", body: form({ name: "X" }), headers: { origin: "https://evil.example" } }));
    expect(await bodyOf(r)).toEqual({ status: 403, body: { error: "origin" } });
    expect((await store.accounts.get(A))?.name ?? null).toBeNull();
  });
});

describe("deleting the account (web action and /api/v1/account/delete)", () => {
  /** A's account row, a name and one case of A's own, and B's row; A's row was recorded by a request, as in use. */
  async function twoAccounts() {
    as("token-b");
    await store.accounts.saveName(B, "profile-b@example.test", "Bee", "2026-12-01T00:00:00.000Z");
    as("token-a");
    await accountGet();
    await flush();
    await store.accounts.saveName(A, "profile-a@example.test", "Ann", "2026-12-01T00:00:00.000Z");
    const mine = (await store.cases.list())[0];
    await store.cases.put({ ...mine, id: "case-of-a", code: "SNAP-AAAAAA", ownerId: A });
    await store.cases.put({ ...mine, id: "case-of-b", code: "SNAP-BBBBBB", ownerId: B });
    // the hour is forgotten, so a session read that records the account would write the row again now
    resetAccountTouches();
  }

  it("the app's call deletes only the session's own account, and nothing writes the row back afterwards", async () => {
    await twoAccounts();
    // a body naming the other account is not read: the account is the session's
    const r = await deletePost(post(`/api/v1/account/delete?id=${encodeURIComponent(B)}`, form({ id: B })));
    expect(await bodyOf(r)).toEqual({ status: 200, body: { ok: true } });
    await flush();
    expect(await store.accounts.get(A)).toBeNull();
    expect(await store.cases.get("case-of-a")).toBeNull();
    expect(await store.accounts.get(B)).toMatchObject({ name: "Bee" });
    expect(await store.cases.get("case-of-b")).toMatchObject({ ownerId: B });
    // again: nothing left, still ok
    expect(await bodyOf(await deletePost(post("/api/v1/account/delete")))).toEqual({ status: 200, body: { ok: true } });
  });

  it("the web action deletes the account and goes to the Issuer's sign-out", async () => {
    await twoAccounts();
    expect(await redirectOf(() => deleteAccountAction())).toBe(SIGN_OUT_URL);
    // a Google account never goes through Apple
    expect(jar.has("snap_apple_revoke")).toBe(false);
    await flush();
    expect(await store.accounts.get(A)).toBeNull();
    expect(await store.cases.get("case-of-a")).toBeNull();
    expect(await store.accounts.get(B)).not.toBeNull();
  });

  it("a failed delete keeps the person signed in with a message (web) or a 500 (app), and logs no email", async () => {
    await twoAccounts();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    store.accounts.remove = () => Promise.reject(new Error("synthetic failure for profile-a@example.test"));
    expect(await redirectOf(() => deleteAccountAction())).toBe("/account?profile=delete_failed");
    expect(await bodyOf(await deletePost(post("/api/v1/account/delete")))).toEqual({ status: 500, body: { error: "failed" } });
    expect(JSON.stringify(log.mock.calls)).not.toContain("@");
    expect(await page("delete_failed")).toContain("Your account was not deleted. Try again.");
  });

  it("signed out: 401 and sign-in; another site's Origin: 403; nothing is deleted", async () => {
    await twoAccounts();
    const r = await deletePost(new NextRequest(BASE + "/api/v1/account/delete", { method: "POST", headers: { origin: "https://evil.example" } }));
    expect(await bodyOf(r)).toEqual({ status: 403, body: { error: "origin" } });
    as(null);
    expect(await bodyOf(await deletePost(post("/api/v1/account/delete")))).toEqual({ status: 401, body: { error: "unauthenticated" } });
    expect(await redirectOf(() => deleteAccountAction())).toBe("/sign-in?next=%2Faccount");
    expect(await store.accounts.get(A)).not.toBeNull();
  });

  it("Account shows the delete step with what goes and what stays", async () => {
    as("token-a");
    const html = await page();
    expect(html).toContain("Delete my account");
    expect(html).toContain(DELETE_ACCOUNT_TEXT.replace(/,/g, ","));
    expect(html).toContain("It cannot be undone.");
  });
});

describe("an Apple account (Kindred ID subject apple:…)", () => {
  const APPLE = "kindred:apple:000111.synthetic";
  const APPLE_A = "kindred:apple:000222.synthetic";
  const REVOKE = "https://id.kindred-ai.dev/login?provider=apple&return_to=" + encodeURIComponent("https://snap.kindred-ai.dev/account") + "&revoke=1";

  async function appleAccount() {
    as("token-apple");
    await store.accounts.saveName(APPLE, "000111.synthetic@apple.invalid", "Ann", "2026-12-01T00:00:00.000Z");
    const mine = (await store.cases.list())[0];
    await store.cases.put({ ...mine, id: "case-of-apple", code: "SNAP-APPLE1", ownerId: APPLE });
  }

  it("first tap: Apple's disconnect at the Issuer, nothing deleted; next tap deletes and signs out", async () => {
    await appleAccount();
    expect(await redirectOf(() => deleteAccountAction())).toBe(REVOKE);
    expect(await store.accounts.get(APPLE)).not.toBeNull();
    expect(await store.cases.get("case-of-apple")).not.toBeNull();
    // back from Apple (or not: cancelled, refused or failed at the Issuer), the next tap deletes without Apple
    expect(await redirectOf(() => deleteAccountAction())).toBe(SIGN_OUT_URL);
    expect(await store.accounts.get(APPLE)).toBeNull();
    expect(await store.cases.get("case-of-apple")).toBeNull();
    expect(jar.has("snap_apple_revoke")).toBe(false);
  });

  it("a failed delete after Apple keeps the person signed in, and the next tap deletes without Apple again", async () => {
    await appleAccount();
    expect(await redirectOf(() => deleteAccountAction())).toBe(REVOKE);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const remove = store.accounts.remove.bind(store.accounts);
    store.accounts.remove = () => Promise.reject(new Error("synthetic failure"));
    expect(await redirectOf(() => deleteAccountAction())).toBe("/account?profile=delete_failed");
    store.accounts.remove = remove;
    expect(await redirectOf(() => deleteAccountAction())).toBe(SIGN_OUT_URL);
    expect(await store.accounts.get(APPLE)).toBeNull();
  });

  it("apple_revoked=1 is not permission: Account only opens the confirm step and deletes nothing", async () => {
    await appleAccount();
    const html = await page(undefined, { apple_revoked: "1" });
    expect(html).toMatch(/<details[^>]*open=""/);
    expect(await page()).not.toMatch(/<details[^>]*open=""/);
    expect(await store.accounts.get(APPLE)).not.toBeNull();
    // and an Apple tap that skipped the first step (no mark of this account) still goes to Apple first
    expect(await redirectOf(() => deleteAccountAction())).toBe(REVOKE);
  });

  it("the mark of one account's Apple step does not skip another account's", async () => {
    await appleAccount();
    await redirectOf(() => deleteAccountAction());
    const mark = jar.get("snap_apple_revoke")!;
    as("token-apple-a");
    jar.set("snap_apple_revoke", mark);
    expect(await redirectOf(() => deleteAccountAction())).toBe(REVOKE);
    expect(await store.accounts.get(APPLE)).not.toBeNull();
  });

  it("the app's call deletes an Apple account directly: the app runs Apple's step itself, and it never blocks", async () => {
    await appleAccount();
    expect(await bodyOf(await deletePost(post("/api/v1/account/delete")))).toEqual({ status: 200, body: { ok: true } });
    expect(await store.accounts.get(APPLE)).toBeNull();
  });

  it("Apple's stand-in address is never shown; a relay or shared address is", async () => {
    as("token-apple");
    const html = await page();
    expect(html).not.toContain("apple.invalid");
    expect(html).not.toContain(">Email<");
    expect(await bodyOf(await profileGet(get("/api/v1/profile")))).toMatchObject({ status: 200, body: { email: "", provider: "apple" } });
    as("token-apple-a");
    expect(await page()).toContain("profile-a@example.test");
    as("token-a");
    expect(await bodyOf(await profileGet(get("/api/v1/profile")))).toMatchObject({ body: { email: "profile-a@example.test", provider: "google" } });
  });

  it("an Apple account and a Google account with the same email are separate accounts", async () => {
    as("token-a");
    const mine = (await store.cases.list())[0];
    await store.cases.put({ ...mine, id: "case-of-a", code: "SNAP-AAAAAA", ownerId: A });
    await store.accounts.saveName(A, "profile-a@example.test", "Ann", "2026-12-01T00:00:00.000Z");
    as("token-apple-a");
    expect(await bodyOf(await profileGet(get("/api/v1/profile")))).toMatchObject({ body: { name: null } });
    expect(JSON.stringify(await bodyOf(await accountGet()))).not.toContain("SNAP-AAAAAA");
    // deleting the Apple account leaves the Google account and its case
    await deletePost(post("/api/v1/account/delete"));
    expect(await store.accounts.get(A)).toMatchObject({ name: "Ann" });
    expect(await store.cases.get("case-of-a")).toMatchObject({ ownerId: A });
    expect(APPLE_A).not.toBe(A);
  });
});
