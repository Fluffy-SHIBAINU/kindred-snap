import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { isHTTPAccessFallbackError } from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resumeByCode } from "@/app/(caregiver)/resume/actions";
import { createCaseFromUpload } from "@/app/(caregiver)/snap/actions";
import SnapPage from "@/app/(caregiver)/snap/page";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/cases/[id]/[name]/route";
import { POST as createPost } from "@/app/api/v1/cases/route";
import { GET as homeGet } from "@/app/api/v1/home/route";
import { GET as resumeGet } from "@/app/api/v1/resume/route";
import { POST as samplePost } from "@/app/api/v1/sample/route";
import DemoPage from "@/app/demo/page";
import Landing from "@/app/page";
import { GET as practiceBillGet } from "@/app/practice-bill/route";
import { GET as sampleGet } from "@/app/sample/route";
import { GET as staffDocumentGet } from "@/app/staff/documents/[id]/route";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { loadCaseFixture } from "@/lib/fixtures";
import { HOME } from "@/lib/home";
import { caseAccess, ownCases } from "@/lib/server/access";
import { startEntry } from "@/lib/server/screens";
import { requireStaff } from "@/lib/server/auth";
import { practiceCasesOn } from "@/lib/server/flags";
import type { Case } from "@/lib/types";

/**
 * PRACTICE_CASES off, the product: every entry to the practice flow (bill to letters, all of it simulated) refuses.
 * A page visit or a form goes Home; the API answers 404 { error: "not_found" }. Fast Scan keeps working, and Home holds
 * none of the practice words. The rest of the suite runs with the setting on (vitest.config.ts).
 */

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ host: "snap.kindred-ai.dev" }),
}));
const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null }));
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => session.viewer }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const OWNER = "kindred:user-a";
const BASE = "http://localhost:3000";
const WALK = "walk-ABCDEF";
let store: Store;

/** The words no visitor may read while the setting is off. */
const WORDS = /demo|practice|preview|sample|synthetic|simulat/i;

/** Where a call went: "home" for the closed flow's redirect, "not_found", "sign-in", or the value it returned. */
async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return "returned";
  } catch (e) {
    if (isRedirectError(e)) {
      const to = getURLFromRedirectError(e);
      return to === "/" ? "home" : to.startsWith("/sign-in") ? "sign-in" : `redirect ${to}`;
    }
    if (isHTTPAccessFallbackError(e)) return "not_found";
    throw e;
  }
}

const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });
const NOT_FOUND = { status: 404, body: { error: "not_found" } };
const post = (path: string, body?: FormData) => new NextRequest(BASE + path, { method: "POST", body });
const ctx = (id: string, name: string) => ({ params: Promise.resolve({ id, name }) });

async function putCase(id: string, code: string, patch: Partial<Case> = {}) {
  const fx = loadCaseFixture("main");
  await store.cases.put({ ...fx.case, id, code, ownerId: OWNER, consent: null, income: null, steps: [], ...patch });
}

/** A Fast Scan case: started from the picker, with the Waive basis. */
const SCAN_ELIGIBILITY: Case["eligibility"] = { fplPercent: null, status: "unknown", discountPercent: null, quote: null, sourceUrl: null, hospitalCcn: "220001", basis: "waive" };

beforeEach(async () => {
  vi.stubEnv("PRACTICE_CASES", "");
  vi.stubEnv("FAST_SCAN", "on");
  vi.stubEnv("PAYMENTS_SCAN", "off");
  vi.stubEnv("STAFF_BYPASS", "0");
  vi.stubEnv("DEMO_CONTROLS", "0");
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  await putCase("case-bill", "SNAP-AAAAAA");
  await putCase("case-scan", "SNAP-BBBBBB", { eligibility: SCAN_ELIGIBILITY, hospitalName: "Example Hospital", patientName: "" });
  session.viewer = { id: OWNER, role: "helper" };
});
afterEach(() => vi.unstubAllEnvs());

describe("the switch", () => {
  it("is on only for exactly \"on\"", () => {
    for (const v of [undefined, "", "off", "On", "ON", "1", "true", " on"]) expect(practiceCasesOn({ PRACTICE_CASES: v }), String(v)).toBe(false);
    expect(practiceCasesOn({ PRACTICE_CASES: "on" })).toBe(true);
  });
});

describe("PRACTICE_CASES off: page visits and forms go Home", () => {
  it("See a case, the practice bill, /snap and its upload (Snap a bill, Use the practice bill)", async () => {
    const sample = await sampleGet();
    expect(sample.status).toBe(307);
    expect(sample.headers.get("Location")).toBe("/");
    const bill = await practiceBillGet();
    expect(bill.status).toBe(307);
    expect(bill.headers.get("Location")).toBe("/");
    expect(await outcome(() => SnapPage({ searchParams: Promise.resolve({}) }))).toBe("home");
    expect(await outcome(() => SnapPage({ searchParams: Promise.resolve({ unreadable: "x" }) }))).toBe("home");
    const demo = new FormData();
    demo.set("demo", "main");
    expect(await outcome(() => createCaseFromUpload(demo))).toBe("home");
    expect(await outcome(() => createCaseFromUpload(new FormData()))).toBe("home");
  });

  it("a direct link to an old case, the shared showcase or a walk copy, and writes no walk case", async () => {
    expect(await outcome(() => caseAccess("case-bill"))).toBe("home");
    expect(await outcome(() => caseAccess("demo"))).toBe("home");
    expect(await outcome(() => caseAccess(WALK, { incomeCents: 3756000 }))).toBe("home");
    expect(await store.cases.get(WALK)).toBeNull();
  });

  it("another account's old case still reads as missing, never as Home", async () => {
    session.viewer = { id: "kindred:user-b", role: "helper" };
    expect(await outcome(() => caseAccess("case-bill"))).toBe("not_found");
  });

  it("signed out still goes to sign-in first", async () => {
    session.viewer = null;
    expect(await outcome(() => caseAccess("case-bill"))).toBe("sign-in");
  });

  it("Find Your Case by code treats an old case as an unknown code", async () => {
    const f = new FormData();
    f.set("code", "SNAP-AAAAAA");
    expect(await outcome(() => resumeByCode(f))).toBe("redirect /resume?notfound=1");
  });

  it("staff pages, the staff document route and demo controls are not there, even with their switches on", async () => {
    vi.stubEnv("STAFF_BYPASS", "1");
    vi.stubEnv("DEMO_CONTROLS", "1");
    expect(await outcome(() => requireStaff())).toBe("not_found");
    expect((await staffDocumentGet(new Request(BASE + "/staff/documents/x"), { params: Promise.resolve({ id: "x" }) })).status).toBe(404);
    expect(await outcome(() => DemoPage())).toBe("not_found");
  });
});

describe("PRACTICE_CASES off: the API refuses with 404 not_found", () => {
  it("See a case and starting a case from a bill", async () => {
    expect(await bodyOf(await samplePost(post("/api/v1/sample")))).toEqual(NOT_FOUND);
    const f = new FormData();
    f.set("demo", "main");
    expect(await bodyOf(await createPost(post("/api/v1/cases", f)))).toEqual(NOT_FOUND);
  });

  it("every screen and action of the old flow, by name", async () => {
    for (const name of ["income", "working", "result", "done", "resolved"]) {
      expect(await bodyOf(await caseGet(new NextRequest(`${BASE}/api/v1/cases/case-bill/${name}`), ctx("case-bill", name))), name).toEqual(NOT_FOUND);
    }
    for (const name of ["income", "income-document", "notice", "retry", "send", "close", "delete"]) {
      expect(await bodyOf(await casePost(post(`/api/v1/cases/case-bill/${name}`, new FormData()), ctx("case-bill", name))), name).toEqual(NOT_FOUND);
    }
  });

  it("the shared /case/<id> name for an old case, the showcase or a walk copy", async () => {
    for (const id of ["case-bill", "demo", WALK]) {
      expect(await bodyOf(await caseGet(new NextRequest(`${BASE}/api/v1/cases/${id}/case`), ctx(id, "case"))), id).toEqual(NOT_FOUND);
    }
    expect(await store.cases.get(WALK)).toBeNull();
  });

  it("Find Your Case and the account's lists leave old cases out, and nothing stored changes", async () => {
    const before = await store.cases.get("case-bill");
    const { body } = await bodyOf(await resumeGet(new NextRequest(BASE + "/api/v1/resume")));
    expect(body.cases.map((c: { code: string }) => c.code)).toEqual(["SNAP-BBBBBB"]);
    expect((await ownCases(store, session.viewer!)).map((c) => c.id)).toEqual(["case-scan"]);
    expect(await store.cases.get("case-bill")).toEqual(before);
  });
});

describe("where a new case starts (Account and Find Your Case)", () => {
  it("is Fast Scan's picker, never /snap, while the setting is off; nowhere with FAST_SCAN off too; /snap only with it on", () => {
    expect(startEntry()).toEqual({ href: "/scan", label: HOME.entry });
    vi.stubEnv("FAST_SCAN", "");
    expect(startEntry()).toBeNull();
    vi.stubEnv("PRACTICE_CASES", "on");
    expect(startEntry()).toEqual({ href: "/snap", label: "Snap a bill" });
  });
});

describe("PRACTICE_CASES off: Fast Scan keeps working", () => {
  it("its case opens through the shared /case/<id> and goes to its questions", async () => {
    expect(await bodyOf(await caseGet(new NextRequest(`${BASE}/api/v1/cases/case-scan/case`), ctx("case-scan", "case")))).toEqual({
      status: 200,
      body: { next: "/case/case-scan/questions" },
    });
    expect((await caseAccess("case-scan")).c.id).toBe("case-scan");
    const q = await bodyOf(await caseGet(new NextRequest(`${BASE}/api/v1/cases/case-scan/questions`), ctx("case-scan", "questions")));
    expect(q.status).toBe(200);
    expect(q.body.screen).toBe("questions");
  });
});

describe("Home", () => {
  const html = () => renderToStaticMarkup(createElement(Landing));

  it("with the setting off holds none of the practice words, the preview card or the old figures", async () => {
    const page = html();
    expect(page).not.toMatch(WORDS);
    expect(page).not.toContain("How a Case Moves");
    expect(page).not.toContain("$");
    expect(page).toContain('href="/scan"');
    expect(page).toContain(HOME.entry);
    for (const s of HOME.steps) expect(page).toContain(s.title);
    const { body } = await bodyOf(await homeGet());
    expect(JSON.stringify(body)).not.toMatch(WORDS);
  });

  it("with FAST_SCAN off as well, shows the closed line and no button", () => {
    vi.stubEnv("FAST_SCAN", "");
    const page = html();
    expect(page).not.toMatch(WORDS);
    expect(page).toContain(HOME.closed);
    expect(page).not.toContain('href="/scan"');
    expect(page).not.toContain('href="/snap"');
  });

  it("with the setting on, keeps the practice entries and the preview sentence, and no preview card", () => {
    vi.stubEnv("PRACTICE_CASES", "on");
    vi.stubEnv("FAST_SCAN", "");
    const page = html();
    expect(page).toContain('href="/snap"');
    expect(page).toContain('href="/sample"');
    expect(page).toContain('href="/practice-bill"');
    expect(page).toContain("This is a preview.");
    expect(page).not.toContain("How a Case Moves");
  });
});
