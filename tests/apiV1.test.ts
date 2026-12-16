import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as accountGet } from "@/app/api/v1/account/route";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/cases/[id]/[name]/route";
import { POST as createPost } from "@/app/api/v1/cases/route";
import { GET as homeGet } from "@/app/api/v1/home/route";
import { HOME } from "@/lib/home";
import { GET as resumeGet, POST as resumePost } from "@/app/api/v1/resume/route";
import { POST as samplePost } from "@/app/api/v1/sample/route";
import { SyntheticBlueButton } from "@/lib/adapters/claims/synthetic";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { loadCaseFixture } from "@/lib/fixtures";
import { riverbendPolicy, runInvestigation } from "@/lib/pipeline";
import { foreignOrigin, MAX_BODY_BYTES } from "@/lib/server/api";
import { resultScreen } from "@/lib/server/screens";
import type { Case } from "@/lib/types";

/**
 * The iPhone app's JSON (/api/v1). Each route is the web's own action or screen loader. Without a session every case
 * route is 401; another account's case is 404, as the page refuses it; bad input answers what the page would show, and
 * the owner reads what the page shows.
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
// the Kindred session stood in for: null is signed out
const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null }));
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => session.viewer }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

/** Account A owns the cases; account B is another Google account. */
const OWNER = "kindred:user-a";
const OTHER = "kindred:user-b";
const T0 = "2026-11-09T05:00:00.000Z";
const BASE = "http://localhost:3000";

let store: Store;
const as = (id: string | null) => {
  jar.clear();
  session.viewer = id ? { id, role: "helper" } : null;
};
const UNAUTHENTICATED = { status: 401, body: { error: "unauthenticated" } };

async function putCase(id: string, code: string, ownerId: string, patch: Partial<Case> = {}) {
  const fx = loadCaseFixture("main");
  await store.cases.put({ ...fx.case, id, code, ownerId, consent: null, income: null, steps: [], ...patch });
  for (const d of fx.documents) await store.documents.put({ ...d, id: `${id}-${d.kind}`, caseId: id });
}

async function investigate(id: string) {
  const c = (await store.cases.get(id))!;
  await store.cases.put({ ...c, consent: { caseId: id, grantedAt: T0, grantedBy: c.ownerId, role: "helper", scope: "investigate_and_prepare" }, income: { annualCents: 3756000, householdSize: 1, source: "typed" } });
  await runInvestigation(store, id, { claims: new SyntheticBlueButton(), policyFor: async () => riverbendPolicy(), now: () => T0 });
}

const form = (fields: Record<string, string | Blob>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const post = (path: string, body?: FormData, headers: Record<string, string> = {}) => new NextRequest(BASE + path, { method: "POST", body, headers });
const get = (path: string) => new NextRequest(BASE + path);
const ctx = (id: string, name: string) => ({ params: Promise.resolve({ id, name }) });
const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });

beforeEach(async () => {
  process.env.STAFF_BYPASS = "0";
  process.env.DEMO_CONTROLS = "0";
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "KINDRED_AUTH_BYPASS"]) delete process.env[k];
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  await putCase("case-ready", "SNAP-AAAAAA", OWNER);
  await investigate("case-ready");
  await putCase("case-new", "SNAP-BBBBBB", OWNER);
  await putCase("case-parked", "SNAP-CCCCCC", OWNER, { state: "needs_notice" });
});
afterEach(() => jar.clear());

describe("signed out: 401 from every case route", () => {
  beforeEach(() => as(null));

  it("reads no case screen", async () => {
    for (const [id, name] of [["case-ready", "case"], ["case-new", "income"], ["case-parked", "working"], ["case-ready", "result"], ["case-ready", "done"], ["case-ready", "resolved"], ["case-ready", "nonsense"]]) {
      expect(await bodyOf(await caseGet(get(`/api/v1/cases/${id}/${name}`), ctx(id, name)))).toEqual(UNAUTHENTICATED);
    }
  });

  it("changes no case, and starts none", async () => {
    for (const name of ["send", "close", "delete", "retry", "notice", "income-document"]) expect(await bodyOf(await casePost(post(`/api/v1/cases/case-ready/${name}`), ctx("case-ready", name)))).toEqual(UNAUTHENTICATED);
    expect(await bodyOf(await casePost(post("/api/v1/cases/case-new/income", form({ income: "37,560", household: "1" })), ctx("case-new", "income")))).toEqual(UNAUTHENTICATED);
    expect(await bodyOf(await createPost(post("/api/v1/cases", form({ demo: "main" }))))).toEqual(UNAUTHENTICATED);
    expect(await bodyOf(await samplePost(post("/api/v1/sample")))).toEqual(UNAUTHENTICATED);
    expect((await store.cases.get("case-ready"))!.state).toBe("ready_to_send");
    expect((await store.cases.get("case-new"))!.income).toBeNull();
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeUndefined();
  });

  it("Account and Find Your Case answer 401", async () => {
    expect(await bodyOf(await accountGet())).toEqual(UNAUTHENTICATED);
    expect(await bodyOf(await resumeGet(get("/api/v1/resume")))).toEqual(UNAUTHENTICATED);
    expect(await bodyOf(await resumePost(post("/api/v1/resume", form({ code: "SNAP-AAAAAA" }))))).toEqual(UNAUTHENTICATED);
  });

  it("an old snap_visitor cookie is no session", async () => {
    jar.set("snap_visitor", "11111111-1111-4111-8111-111111111111");
    expect(await bodyOf(await caseGet(get("/api/v1/cases/case-ready/result"), ctx("case-ready", "result")))).toEqual(UNAUTHENTICATED);
    expect(await bodyOf(await accountGet())).toEqual(UNAUTHENTICATED);
  });
});

describe("account B and account A's case: 404, as the web refuses it", () => {
  beforeEach(() => as(OTHER));

  it("cannot read, send, close, delete or resume it by id", async () => {
    for (const name of ["case", "result", "done", "resolved"]) expect(await bodyOf(await caseGet(get(`/api/v1/cases/case-ready/${name}`), ctx("case-ready", name)))).toEqual({ status: 404, body: { error: "not_found" } });
    for (const name of ["send", "close", "delete"]) expect((await casePost(post(`/api/v1/cases/case-ready/${name}`), ctx("case-ready", name))).status).toBe(404);
    expect((await casePost(post("/api/v1/cases/case-new/income", form({ income: "37,560", household: "1" })), ctx("case-new", "income"))).status).toBe(404);
    expect((await store.cases.get("case-ready"))!.state).toBe("ready_to_send");
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeUndefined();
    expect((await store.cases.get("case-new"))!.income).toBeNull();
  });

  it("A's code answers as an unknown code does", async () => {
    const known = await bodyOf(await resumePost(post("/api/v1/resume", form({ code: "SNAP-AAAAAA" }))));
    const unknown = await bodyOf(await resumePost(post("/api/v1/resume", form({ code: "SNAP-ZZZZZZ" }))));
    expect(known).toEqual({ status: 200, body: { next: "/resume?notfound=1" } });
    expect(unknown).toEqual(known);
  });

  it("Find Your Case and Account list only B's own cases", async () => {
    await putCase("case-b", "SNAP-DDDDDD", OTHER, { updatedAt: "2026-12-01T00:00:00.000Z" });
    const resume = await bodyOf(await resumeGet(get("/api/v1/resume")));
    expect(resume.body.cases.map((c: { code: string }) => c.code)).toEqual(["SNAP-DDDDDD"]);
    expect((await bodyOf(await accountGet())).body.latest.code).toBe("SNAP-DDDDDD");
  });
});

describe("the owner", () => {
  beforeEach(() => as(OWNER));

  it("reads the result the page shows", async () => {
    const { status, body } = await bodyOf(await caseGet(get("/api/v1/cases/case-ready/result"), ctx("case-ready", "result")));
    expect(status).toBe(200);
    expect(body).toEqual(JSON.parse(JSON.stringify(await resultScreen("case-ready", {}))));
    expect(body.screen).toBe("result");
    expect(body.discrepancy.bill.line).toMatch(/^Bill line \d+, /);
    expect(body.letters.length).toBeGreaterThan(0);
    expect(body.estimate.note).toMatch(/^Estimated\. .+ decides\. /);
  });

  it("lists their cases newest first, each with the screen it opens at", async () => {
    await store.cases.put({ ...(await store.cases.get("case-new"))!, updatedAt: "2026-12-03T00:00:00.000Z" });
    await store.cases.put({ ...(await store.cases.get("case-ready"))!, updatedAt: "2026-12-02T00:00:00.000Z" });
    await store.cases.put({ ...(await store.cases.get("case-parked"))!, updatedAt: "2026-12-01T00:00:00.000Z" });
    const { body } = await bodyOf(await resumeGet(get("/api/v1/resume")));
    expect(body.cases.map((c: { code: string; href: string }) => [c.code, c.href])).toEqual([
      ["SNAP-BBBBBB", "/case/case-new/income"],
      ["SNAP-AAAAAA", "/case/case-ready/result"],
      ["SNAP-CCCCCC", "/case/case-parked/working"],
    ]);
    expect((await bodyOf(await resumePost(post("/api/v1/resume", form({ code: "snap aaaaaa" }))))).body).toEqual({ next: "/case/case-ready/result" });
  });

  it("is sent on to the right screen, as the page redirects", async () => {
    expect(await bodyOf(await caseGet(get("/api/v1/cases/case-ready/case"), ctx("case-ready", "case")))).toEqual({ status: 200, body: { next: "/case/case-ready/result" } });
    expect(await bodyOf(await caseGet(get("/api/v1/cases/case-ready/income"), ctx("case-ready", "income")))).toEqual({ status: 200, body: { next: "/case/case-ready/result" } });
  });

  it("gets the page's own error text for bad income", async () => {
    expect((await bodyOf(await casePost(post("/api/v1/cases/case-new/income", form({ income: "lots", household: "1" })), ctx("case-new", "income")))).body).toEqual({ next: "/case/case-new/income?error=income" });
    expect((await bodyOf(await casePost(post("/api/v1/cases/case-new/income", form({ income: "37,560", household: "99" })), ctx("case-new", "income")))).body).toEqual({ next: "/case/case-new/income?error=household" });
    const { body } = await bodyOf(await caseGet(get("/api/v1/cases/case-new/income?error=income"), ctx("case-new", "income")));
    expect(body.error).toBe("Enter the yearly income as a number, like 37,560.");
  });

  it("uses the case in the path, not a caseId in the form", async () => {
    as(OTHER);
    await putCase("case-other", "SNAP-DDDDDD", OTHER);
    const r = await casePost(post("/api/v1/cases/case-other/income", form({ caseId: "case-new", income: "37,560", household: "1" })), ctx("case-other", "income"));
    expect(r.status).toBe(200);
    expect((await store.cases.get("case-new"))!.income).toBeNull();
  });

  it("sends, then reads the done screen", async () => {
    expect((await bodyOf(await casePost(post("/api/v1/cases/case-ready/send"), ctx("case-ready", "send")))).body).toEqual({ next: "/case/case-ready/done" });
    const { body } = await bodyOf(await caseGet(get("/api/v1/cases/case-ready/done"), ctx("case-ready", "done")));
    expect(body).toMatchObject({ screen: "done", code: "SNAP-AAAAAA", answered: false });
    expect(body.sent.length).toBeGreaterThan(0);
  });

  it("an unknown screen or action is 404", async () => {
    expect((await caseGet(get("/api/v1/cases/case-ready/toString"), ctx("case-ready", "toString"))).status).toBe(404);
    expect((await casePost(post("/api/v1/cases/case-ready/constructor"), ctx("case-ready", "constructor"))).status).toBe(404);
  });
});

describe("starting a case", () => {
  it("the practice bill opens its income screen for this viewer", async () => {
    as(OWNER);
    const { status, body } = await bodyOf(await createPost(post("/api/v1/cases", form({ demo: "main" }))));
    expect(status).toBe(200);
    expect(body.next).toMatch(/^\/case\/walk-[A-Za-z0-9]{6}\/income$/);
  });

  it("an uploaded practice bill reads as the web reads it", async () => {
    as(OWNER);
    const bytes = readFileSync(join(process.cwd(), "fixtures", "documents", "bill-main.png"));
    const { body } = await bodyOf(await createPost(post("/api/v1/cases", form({ document: new File([bytes], "bill.png", { type: "image/png" }) }))));
    expect(body.next).toMatch(/^\/case\/[0-9a-f-]{36}\/income$/);
  });

  it("no file answers the web's unreadable screen", async () => {
    as(OWNER);
    expect((await bodyOf(await createPost(post("/api/v1/cases", form({}))))).body).toEqual({ next: "/snap?unreadable=" + encodeURIComponent("No photo or file was chosen.") });
  });

  it("a body over the upload cap is 413, before anything is read", async () => {
    as(OWNER);
    const big = new File([new Uint8Array(MAX_BODY_BYTES + 1)], "big.pdf", { type: "application/pdf" });
    expect((await createPost(post("/api/v1/cases", form({ document: big })))).status).toBe(413);
    expect((await createPost(post("/api/v1/cases", undefined, { "content-length": String(MAX_BODY_BYTES + 1) }))).status).toBe(413);
  });

  it("See a case gives a private sample copy", async () => {
    as(OWNER);
    expect((await bodyOf(await samplePost(post("/api/v1/sample")))).body.next).toMatch(/^\/case\/walk-[A-Za-z0-9]{6}\/result\?/);
  });
});

describe("origin", () => {
  it("a request with another site's Origin changes nothing", async () => {
    as(OWNER);
    for (const origin of ["https://evil.example", "https://other.kindred-ai.dev"]) {
      expect((await casePost(post("/api/v1/cases/case-ready/send", undefined, { origin }), ctx("case-ready", "send"))).status).toBe(403);
      expect((await createPost(post("/api/v1/cases", form({ demo: "main" }), { origin }))).status).toBe(403);
    }
    expect((await store.cases.get("case-ready"))!.state).toBe("ready_to_send");
  });

  it("Snap's own origin and no Origin (the app's URLSession) are allowed", async () => {
    as(OWNER);
    expect((await casePost(post("/api/v1/cases/case-ready/close", undefined, { origin: "https://snap.kindred-ai.dev" }), ctx("case-ready", "close"))).status).toBe(200);
  });

  it("the Host the browser sent counts as this server (next dev names a 127.0.0.1 request localhost); another site's does not", () => {
    const at = (origin: string, host: string) => new Request("http://localhost:3106/api/v1/checkout", { method: "POST", headers: { origin, host } });
    expect(foreignOrigin(at("http://127.0.0.1:3106", "127.0.0.1:3106"))).toBe(false);
    expect(foreignOrigin(at("https://evil.example", "127.0.0.1:3106"))).toBe(true);
    expect(foreignOrigin(at("http://127.0.0.1:3107", "127.0.0.1:3106"))).toBe(true);
    expect(foreignOrigin(at("https://127.0.0.1:3106", "127.0.0.1:3106"))).toBe(true);
  });
});

describe("home", () => {
  it("is public, says whether a session is present, and carries Home's words and nothing from a case", async () => {
    as(OWNER);
    expect((await bodyOf(await homeGet())).body.signedIn).toBe(true);
    as(null);
    const { body } = await bodyOf(await homeGet());
    // the contract the app decodes (HomeData in ios/KindredSnap): exactly these four keys
    expect(Object.keys(body).sort()).toEqual(["billPhoto", "fastScan", "home", "signedIn"]);
    expect(body.signedIn).toBe(false);
    expect(body.home).toEqual(HOME);
    expect(body.home.steps).toHaveLength(3);
  });

  it("is exactly the reply the app's tests decode (ios/KindredSnap/KindredSnapTests/HomeReply.json), signed out with Fast Scan on", async () => {
    vi.stubEnv("FAST_SCAN", "on");
    vi.stubEnv("PAYMENTS_SCAN", "off");
    as(null);
    const fixture = JSON.parse(readFileSync(join(process.cwd(), "ios/KindredSnap/KindredSnapTests/HomeReply.json"), "utf8"));
    expect((await bodyOf(await homeGet())).body).toEqual(fixture);
    vi.unstubAllEnvs();
  });

  it("says whether Home offers Fast Scan: the web's rule (fastScanPagesOn), and with PAYMENTS_SCAN unset or off exactly main's", async () => {
    const cases: Array<[string | undefined, string | undefined, boolean]> = [
      [undefined, undefined, false],
      ["", undefined, false],
      ["off", undefined, false],
      ["On", undefined, false],
      ["true", undefined, false],
      ["on", undefined, true],
      ["on", "off", true],
      ["on", "on", false],
      ["on", "test", true],
    ];
    // the web's own rule (fastScanPagesOn, Fast Scan PR 6b): a pay step that can take a payment shows Fast Scan in the app too
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_not_a_real_key");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fake_for_tests");
    vi.stubEnv("STRIPE_PRICE_FAST_SCAN", "price_fake_scan");
    for (const [fast, pay, want] of cases) {
      vi.stubEnv("FAST_SCAN", fast as string);
      vi.stubEnv("PAYMENTS_SCAN", pay as string);
      as(null);
      expect((await bodyOf(await homeGet())).body.fastScan, `FAST_SCAN=${fast} PAYMENTS_SCAN=${pay}`).toBe(want);
    }
    vi.unstubAllEnvs();
  });
});

describe("the app's sign-out return", () => {
  it("sends the sheet to the app's fixed callback, and nothing else", async () => {
    const { GET } = await import("@/app/app/signed-out/route");
    const res = GET();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("kindredsnap://signed-out");
  });
});
