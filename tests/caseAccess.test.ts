import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CasePage from "@/app/(caregiver)/case/[id]/page";
import DonePage from "@/app/(caregiver)/case/[id]/done/page";
import { addIncomeDocument, setIncomeAndStart } from "@/app/(caregiver)/case/[id]/income/actions";
import IncomePage from "@/app/(caregiver)/case/[id]/income/page";
import { deleteCaseAction } from "@/app/(caregiver)/case/[id]/resolved/actions";
import ResolvedPage from "@/app/(caregiver)/case/[id]/resolved/page";
import { approveAndSendAction, closeCaseAction } from "@/app/(caregiver)/case/[id]/result/actions";
import ResultPage from "@/app/(caregiver)/case/[id]/result/page";
import { addNoticeAndResume, retryMedicare } from "@/app/(caregiver)/case/[id]/working/actions";
import WorkingPage from "@/app/(caregiver)/case/[id]/working/page";
import { resumeByCode } from "@/app/(caregiver)/resume/actions";
import { createCaseFromUpload } from "@/app/(caregiver)/snap/actions";
import AccountPage from "@/app/(caregiver)/account/page";
import ResumePage from "@/app/(caregiver)/resume/page";
import { GET as SampleGET } from "@/app/sample/route";
import StaffCasePage from "@/app/staff/cases/[id]/page";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { SyntheticBlueButton } from "@/lib/adapters/claims/synthetic";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { DELETE_TEXT, DELETED_TEXT, deliverResponse, recordBasisLetter } from "@/lib/caseFlow";
import { loadCaseFixture } from "@/lib/fixtures";
import { riverbendPolicy, runInvestigation } from "@/lib/pipeline";
import type { Case } from "@/lib/types";

/**
 * Who may open a case on the caregiver screens: the signed-in account that started it, nobody signed out. Every page and
 * server action is called as Next calls it, with the session stood in for; the store is the in-memory one, seeded from
 * the synthetic fixtures.
 */

const jar = vi.hoisted(() => new Map<string, string>());
// refresh() (next/cache) runs only inside a Server Action request; here it is a no-op, and tests/backFresh.test.ts holds the calls
vi.mock("next/cache", async (orig) => ({ ...(await orig<object>()), refresh: () => {} }));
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
// a Kindred session stood in for; undefined runs the real getViewer (no cookie: signed out)
const session = vi.hoisted(() => ({ viewer: undefined as { id: string; role: "helper" | "staff" } | null | undefined }));
vi.mock("@/lib/server/supabaseAuth", async (original) => {
  const real = await original<typeof import("@/lib/server/supabaseAuth")>();
  return { ...real, getViewer: async () => (session.viewer === undefined ? real.getViewer() : session.viewer) };
});

/** User A owns the cases below; user B is another Google account. */
const OWNER = "kindred:user-a";
const OTHER = "kindred:user-b";
/** The cookie and owner id a guest case had before guest access was removed. */
const OLD_COOKIE = "snap_visitor";
const OLD_VISITOR = "33333333-3333-4333-8333-333333333333";
const OLD_OWNER = "visitor:" + createHash("sha256").update(OLD_VISITOR).digest("hex");
const T0 = "2026-11-09T05:00:00.000Z";
const SIGNED_OUT = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];

/** Signed in as `id`, or signed out with null. */
const as = (id: string | null) => {
  jar.clear();
  session.viewer = id ? { id, role: "helper" } : null;
};
const signInTo = (path: string) => "redirect:/sign-in?next=" + encodeURIComponent(path);

/** What a page or action did: rendered, the not-available page, or a redirect to a path. */
async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return "rendered";
  } catch (e) {
    const digest = String((e as { digest?: unknown }).digest ?? "");
    if (digest.endsWith(";404")) return "not-found";
    if (digest.startsWith("NEXT_REDIRECT;")) return "redirect:" + digest.split(";")[2];
    throw e;
  }
}

/** The strings a rendered server component tree carries (its props, not its client components' output). */
const textOf = (tree: unknown) => JSON.stringify(tree);
/** A page rendered to HTML, its components included. */
const htmlOf = async (page: Promise<ReactElement>) => renderToStaticMarkup(await page);
const resumeHtml = () => htmlOf(ResumePage({ searchParams: Promise.resolve({}) }));

const props = (id: string, sp: Record<string, string> = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

let store: Store;

async function useStore(s: Store) {
  const g = globalThis as typeof globalThis & { __snapSeeded?: Promise<void> };
  g.__snapStore = s;
  g.__snapSeeded = Promise.resolve();
  store = s;
}

async function seeded(): Promise<Store> {
  const s = new MemoryStore();
  await seedDemo(s);
  return s;
}

/** A copy of the main fixture under a new id and owner, in `created`. */
async function putCase(id: string, code: string, ownerId: string, patch: Partial<Case> = {}): Promise<Case> {
  const fx = loadCaseFixture("main");
  const c: Case = { ...fx.case, id, code, ownerId, consent: null, income: null, steps: [], ...patch };
  await store.cases.put(c);
  for (const d of fx.documents) await store.documents.put({ ...d, id: `${id}-${d.kind}`, caseId: id });
  return c;
}

/** Runs a `created` case to `ready_to_send`. */
async function investigate(id: string) {
  const c = (await store.cases.get(id))!;
  await store.cases.put({
    ...c,
    consent: { caseId: id, grantedAt: T0, grantedBy: c.ownerId, role: "helper", scope: "investigate_and_prepare" },
    income: { annualCents: 3756000, householdSize: 1, source: "typed" },
  });
  await runInvestigation(store, id, { claims: new SyntheticBlueButton(), policyFor: async () => riverbendPolicy(), now: () => T0 });
  expect((await store.cases.get(id))!.state).toBe("ready_to_send");
}

const stateOf = async (id: string) => (await store.cases.get(id))?.state;

beforeEach(async () => {
  session.viewer = undefined;
  process.env.STAFF_BYPASS = "0";
  process.env.DEMO_CONTROLS = "0";
  for (const k of SIGNED_OUT) delete process.env[k];
  await useStore(await seeded());
  await putCase("case-ready", "SNAP-AAAAAA", OWNER);
  await investigate("case-ready");
  await putCase("case-new", "SNAP-BBBBBB", OWNER);
  await putCase("case-parked", "SNAP-CCCCCC", OWNER, { state: "needs_notice" });
});

afterEach(() => jar.clear());

describe("signed out", () => {
  beforeEach(() => as(null));

  it("every case page sends to sign-in, back to the case, before anything of it is read", async () => {
    const get = vi.spyOn(store.cases, "get");
    for (const page of [CasePage, IncomePage, WorkingPage, ResultPage, DonePage, ResolvedPage]) {
      expect(await outcome(() => page(props("case-ready")))).toBe(signInTo("/case/case-ready"));
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("every entry point sends to sign-in: upload, See a case, Account, Find Your Case", async () => {
    expect(await outcome(() => createCaseFromUpload(form({ demo: "main" })))).toBe(signInTo("/snap"));
    expect(await outcome(() => SampleGET())).toBe(signInTo("/sample"));
    expect(await outcome(() => AccountPage())).toBe(signInTo("/account"));
    expect(await outcome(() => ResumePage({ searchParams: Promise.resolve({}) }))).toBe(signInTo("/resume"));
    expect(await outcome(() => resumeByCode(form({ code: "SNAP-AAAAAA" })))).toBe(signInTo("/resume"));
  });

  it("cannot send, close, delete, give income or add a notice", async () => {
    expect(await outcome(() => approveAndSendAction("case-ready"))).toBe(signInTo("/case/case-ready"));
    expect(await outcome(() => approveAndSendAction("demo"))).toBe(signInTo("/case/demo/result"));
    expect(await outcome(() => closeCaseAction("case-ready"))).toBe(signInTo("/case/case-ready"));
    expect(await outcome(() => deleteCaseAction("case-ready"))).toBe(signInTo("/case/case-ready"));
    expect(await outcome(() => setIncomeAndStart(form({ caseId: "case-new", income: "37,560", household: "1" })))).toBe(signInTo("/case/case-new"));
    expect(await outcome(() => addIncomeDocument(form({ caseId: "case-new", demo: "main" })))).toBe(signInTo("/case/case-new"));
    expect(await outcome(() => retryMedicare(form({ caseId: "case-parked" })))).toBe(signInTo("/case/case-parked"));
    expect(await outcome(() => addNoticeAndResume(form({ caseId: "case-parked", demo: "main" })))).toBe(signInTo("/case/case-parked"));
    expect(await stateOf("case-ready")).toBe("ready_to_send");
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeUndefined();
    expect((await store.cases.get("case-new"))!.income).toBeNull();
    expect(await stateOf("case-parked")).toBe("needs_notice");
  });

  it("a walk link builds nothing", async () => {
    expect(await outcome(() => ResultPage(props("walk-ABC234", { income: "3756000", hh: "1" })))).toBe(signInTo("/case/walk-ABC234"));
    expect(await store.cases.get("walk-ABC234")).toBeNull();
  });

  it("with Supabase configured, needs no network to answer", async () => {
    // unreachable on purpose and no real key: a signed-out request must not need the network
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
    session.viewer = undefined; // the real getViewer, with no session cookie
    expect(await outcome(() => ResultPage(props("case-ready")))).toBe(signInTo("/case/case-ready"));
  });
});

describe("an old snap_visitor cookie opens nothing", () => {
  beforeEach(async () => {
    await putCase("case-guest", "SNAP-GGGGGG", OLD_OWNER, { updatedAt: "2026-12-01T00:00:00.000Z" });
  });
  const withOldCookie = (id: string | null) => {
    as(id);
    jar.set(OLD_COOKIE, OLD_VISITOR);
  };

  it("signed out with the cookie: sign-in, as with no cookie", async () => {
    session.viewer = undefined;
    jar.set(OLD_COOKIE, OLD_VISITOR);
    expect(await outcome(() => ResultPage(props("case-guest")))).toBe(signInTo("/case/case-guest"));
    expect(await outcome(() => createCaseFromUpload(form({ demo: "main" })))).toBe(signInTo("/snap"));
  });

  it("signed in with the cookie: the guest case is not found, by id or by code, and is not listed", async () => {
    withOldCookie(OTHER);
    for (const page of [IncomePage, WorkingPage, ResultPage, DonePage, ResolvedPage]) {
      expect(await outcome(() => page(props("case-guest")))).toBe("not-found");
    }
    expect(await outcome(() => deleteCaseAction("case-guest"))).toBe("not-found");
    expect(await outcome(() => resumeByCode(form({ code: "SNAP-GGGGGG" })))).toBe("redirect:/resume?notfound=1");
    expect(await resumeHtml()).not.toContain("SNAP-GGGGGG");
    expect(await htmlOf(AccountPage())).not.toContain("SNAP-GGGGGG");
    // nothing new is written under the old owner id, and the cookie is neither read into nor reset
    const r = await outcome(() => createCaseFromUpload(form({ demo: "main" })));
    const walk = /walk-[A-Za-z0-9]{6}/.exec(r)![0];
    await IncomePage(props(walk));
    expect((await store.cases.get(walk))!.ownerId).toBe(OTHER);
    expect(jar.get(OLD_COOKIE)).toBe(OLD_VISITOR);
    expect((await store.cases.get("case-guest"))!.ownerId).toBe(OLD_OWNER); // left as it was: nothing is migrated or deleted
  });
});

describe("user B and user A's case", () => {
  beforeEach(() => as(OTHER));

  it("every case page is the not-available page", async () => {
    expect(await outcome(() => CasePage(props("case-ready")))).toBe("not-found");
    expect(await outcome(() => IncomePage(props("case-new")))).toBe("not-found");
    expect(await outcome(() => WorkingPage(props("case-parked")))).toBe("not-found");
    expect(await outcome(() => ResultPage(props("case-ready")))).toBe("not-found");
    expect(await outcome(() => DonePage(props("case-ready")))).toBe("not-found");
    expect(await outcome(() => ResolvedPage(props("case-ready")))).toBe("not-found");
  });

  it("cannot open a seeded fixture case by forging the old shared owner", async () => {
    // an account id is always "kindred:" + the Issuer's subject, so no Google account can name the fixtures' owner
    as("kindred:demo-helper");
    expect(await outcome(() => WorkingPage(props("edge-needs-review")))).toBe("not-found");
  });

  it("cannot delete the case", async () => {
    expect(await outcome(() => deleteCaseAction("case-ready"))).toBe("not-found");
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeUndefined();
    expect(await store.documentsFor("case-ready")).toHaveLength(2);
  });

  it("cannot send, close, resume (give income), add a notice or retry", async () => {
    expect(await outcome(() => approveAndSendAction("case-ready"))).toBe("not-found");
    expect(await outcome(() => closeCaseAction("case-ready"))).toBe("not-found");
    expect(await stateOf("case-ready")).toBe("ready_to_send");
    expect(await outcome(() => setIncomeAndStart(form({ caseId: "case-new", income: "37,560", household: "1" })))).toBe("not-found");
    expect(await outcome(() => addIncomeDocument(form({ caseId: "case-new", demo: "main" })))).toBe("not-found");
    expect((await store.cases.get("case-new"))!.income).toBeNull();
    expect(await outcome(() => retryMedicare(form({ caseId: "case-parked" })))).toBe("not-found");
    expect(await outcome(() => addNoticeAndResume(form({ caseId: "case-parked", demo: "main" })))).toBe("not-found");
    expect(await stateOf("case-parked")).toBe("needs_notice");
  });

  it("A's code answers exactly as an unknown code: the same one query and the same redirect", async () => {
    const list = vi.spyOn(store.cases, "list");
    const get = vi.spyOn(store.cases, "get");
    const known = await outcome(() => resumeByCode(form({ code: "SNAP-AAAAAA" })));
    const knownCalls = list.mock.calls.map(([f]) => ({ ...f, code: "*" }));
    list.mockClear();
    const unknown = await outcome(() => resumeByCode(form({ code: "SNAP-ZZZZZZ" })));
    expect(known).toBe("redirect:/resume?notfound=1");
    expect(unknown).toBe(known);
    expect(knownCalls).toEqual([{ code: "*", ownerId: OTHER }]);
    expect(list.mock.calls.map(([f]) => ({ ...f, code: "*" }))).toEqual(knownCalls);
    expect(get).not.toHaveBeenCalled();
  });

  it("Find Your Case and Account list only B's own cases", async () => {
    await putCase("case-b", "SNAP-DDDDDD", OTHER, { updatedAt: "2026-12-01T00:00:00.000Z" });
    const resume = await resumeHtml();
    expect(resume).toContain("SNAP-DDDDDD");
    expect(resume).not.toMatch(/SNAP-AAAAAA|SNAP-BBBBBB|SNAP-CCCCCC/);
    const account = await htmlOf(AccountPage());
    expect(account).toContain("SNAP-DDDDDD");
    expect(account).not.toMatch(/SNAP-AAAAAA|SNAP-BBBBBB|SNAP-CCCCCC/);
  });
});

describe("user A, the owner", () => {
  beforeEach(() => as(OWNER));

  it("reads every screen of their case", async () => {
    expect(await outcome(() => CasePage(props("case-ready")))).toBe("redirect:/case/case-ready/result");
    expect(textOf(await ResultPage(props("case-ready")))).toContain("Draft the letters and send");
    expect(await outcome(() => IncomePage(props("case-new")))).toBe("rendered");
    expect(await outcome(() => WorkingPage(props("case-parked")))).toBe("rendered");
  });

  it("resumes by code", async () => {
    expect(await outcome(() => resumeByCode(form({ code: "snap aaaaaa" })))).toBe("redirect:/case/case-ready/result");
  });

  it("resumes by code without loading every case", async () => {
    // The Supabase list has a row cap: a full scan can miss a code that exists.
    const listCases = vi.spyOn(store, "listCases").mockResolvedValue([]);
    expect(await outcome(() => resumeByCode(form({ code: "SNAP-AAAAAA" })))).toBe("redirect:/case/case-ready/result");
    expect(store.listCases).not.toHaveBeenCalled();
    listCases.mockRestore();
  });

  it("a deleted case is not found by its code and is not listed", async () => {
    await store.cases.put({ ...(await store.cases.get("case-new"))!, deletedAt: "2026-12-02T00:00:00.000Z" });
    expect(await outcome(() => resumeByCode(form({ code: "SNAP-BBBBBB" })))).toBe("redirect:/resume?notfound=1");
    expect(await resumeHtml()).not.toContain("SNAP-BBBBBB");
  });

  it("Find Your Case lists A's cases newest first, each opening at its current screen", async () => {
    await store.cases.put({ ...(await store.cases.get("case-new"))!, updatedAt: "2026-12-03T00:00:00.000Z" });
    await store.cases.put({ ...(await store.cases.get("case-ready"))!, updatedAt: "2026-12-02T00:00:00.000Z" });
    await store.cases.put({ ...(await store.cases.get("case-parked"))!, updatedAt: "2026-12-01T00:00:00.000Z" });
    const page = await resumeHtml();
    const order = ["SNAP-BBBBBB", "SNAP-AAAAAA", "SNAP-CCCCCC"].map((code) => page.indexOf(code));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(page).toContain('href="/case/case-new/income"');
    expect(page).toContain('href="/case/case-ready/result"');
    expect(page).toContain('href="/case/case-parked/working"');
  });

  it("sends, then deletes, as themselves", async () => {
    expect(await outcome(() => approveAndSendAction("case-ready"))).toBe("redirect:/case/case-ready/done");
    expect(await stateOf("case-ready")).toBe("sent");
    expect((await store.actionsFor("case-ready")).every((a) => a.approvedBy === OWNER)).toBe(true);
    expect(await outcome(() => deleteCaseAction("case-ready"))).toBe("redirect:/snap");
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeTruthy();
    expect((await store.audit("case-ready")).find((e) => e.action === "case.deleted")).toMatchObject({ actor: OWNER });
  });

  it("a second Send, from a result screen the case has left, moves on to where the case is and sends nothing", async () => {
    expect(await outcome(() => approveAndSendAction("case-ready"))).toBe("redirect:/case/case-ready/done");
    const audit = (await store.audit("case-ready")).length;
    expect(await outcome(() => approveAndSendAction("case-ready"))).toBe("redirect:/case/case-ready/done");
    expect((await store.audit("case-ready")).length).toBe(audit);
    // not yet investigated: Send sends nothing and goes to the screen the case is at
    expect(await outcome(() => approveAndSendAction("case-new"))).toBe("redirect:/case/case-new/income");
    expect(await stateOf("case-new")).toBe("created");
  });

  it("owns the case they start, and B cannot reach it", async () => {
    const id = /walk-[A-Za-z0-9]{6}/.exec(await outcome(() => createCaseFromUpload(form({ demo: "main" }))))![0];
    expect(jar.size).toBe(0); // no cookie is written
    expect(await outcome(() => IncomePage(props(id)))).toBe("rendered");
    expect((await store.cases.get(id))!.ownerId).toBe(OWNER);
    as(OTHER);
    expect(await outcome(() => IncomePage(props(id)))).toBe("not-found");
    expect(await outcome(() => deleteCaseAction(id))).toBe("not-found");
  });
});

describe("staff (STAFF_BYPASS, the existing rule)", () => {
  beforeEach(() => {
    process.env.STAFF_BYPASS = "1";
    as(OTHER);
  });

  it("reads any case by its link (canReadCase), but Find Your Case matches only their own", async () => {
    expect(await outcome(() => ResultPage(props("case-ready")))).toBe("rendered");
    expect(await outcome(() => WorkingPage(props("edge-needs-review")))).toBe("rendered");
    expect(await outcome(() => resumeByCode(form({ code: "SNAP-AAAAAA" })))).toBe("redirect:/resume?notfound=1");
  });

  it("still needs a session on the caregiver screens", async () => {
    as(null);
    expect(await outcome(() => ResultPage(props("case-ready")))).toBe(signInTo("/case/case-ready"));
  });

  it("does not change a family's case from the caregiver screens (approve() refuses staff; the staff workspace has its own actions)", async () => {
    expect(await outcome(() => approveAndSendAction("case-ready"))).toBe("not-found");
    expect(await outcome(() => deleteCaseAction("case-ready"))).toBe("not-found");
    expect(await stateOf("case-ready")).toBe("ready_to_send");
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeUndefined();
  });

  it("is refused in production without ALLOW_DEMO", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(await outcome(() => ResultPage(props("case-ready")))).toBe("not-found");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("with the staff profile role reads any case and changes none", async () => {
    process.env.STAFF_BYPASS = "0";
    session.viewer = { id: "u-staff", role: "staff" };
    expect(await outcome(() => ResultPage(props("case-ready")))).toBe("rendered");
    expect(await outcome(() => deleteCaseAction("case-ready"))).toBe("not-found");
    expect((await store.cases.get("case-ready"))!.deletedAt).toBeUndefined();
  });
});

describe("the demo bill (a walk case)", () => {
  /** "Use the practice bill" as the signed-in account; returns the walk id. */
  async function startWalk(): Promise<string> {
    const r = await outcome(() => createCaseFromUpload(form({ demo: "main" })));
    const m = /^redirect:\/case\/(walk-[A-Za-z0-9]{6})\/income$/.exec(r);
    expect(m, r).not.toBeNull();
    return m![1];
  }

  it("belongs to the account that started it, and to no one else", async () => {
    as(OWNER);
    const id = await startWalk();
    expect(await outcome(() => IncomePage(props(id)))).toBe("rendered");
    expect((await store.cases.get(id))!.ownerId).toBe(OWNER);

    as(OTHER);
    expect(await outcome(() => IncomePage(props(id)))).toBe("not-found");
    // a non-owner's hints must not advance someone else's walk
    expect(await outcome(() => DonePage(props(id, { income: "3756000", hh: "1", sent: "1" })))).toBe("not-found");
    expect(await outcome(() => approveAndSendAction(id, { incomeCents: 3756000, sent: true }))).toBe("not-found");
    expect(await stateOf(id)).toBe("created");
  });

  it("is rebuilt for its owner on a fresh instance", async () => {
    const id = "walk-ABC234";
    as(OWNER);
    await useStore(await seeded());
    expect(await outcome(() => ResultPage(props(id, { income: "3756000", hh: "1" })))).toBe("rendered");
    expect((await store.cases.get(id))!.ownerId).toBe(OWNER);
  });
});

describe("the seeded showcase (/case/demo: old links)", () => {
  beforeEach(async () => {
    await investigate("demo");
    as(OTHER);
  });

  it("any signed-in account may read it by link; its code is not theirs, so Find Your Case does not open it", async () => {
    expect(await outcome(() => ResultPage(props("demo")))).toBe("rendered");
    expect(await outcome(() => resumeByCode(form({ code: "SNAP-7K4M2D" })))).toBe("redirect:/resume?notfound=1");
  });

  it("no account may send, close or delete it: a send lands on the account's own copy", async () => {
    const sent = await outcome(() => approveAndSendAction("demo"));
    const id = /^redirect:\/case\/(walk-[A-Za-z0-9]{6})\/done\?/.exec(sent)?.[1];
    expect(id, sent).toBeTruthy();
    expect(await outcome(() => DonePage(props(id!, { income: "3756000", hh: "1", sent: "1" })))).toBe("rendered");
    expect((await store.cases.get(id!))!.ownerId).toBe(OTHER);
    as(OWNER);
    expect(await outcome(() => DonePage(props(id!, { income: "3756000", hh: "1", sent: "1" })))).toBe("not-found");
    expect(await outcome(() => closeCaseAction("demo"))).toBe("not-found");
    expect(await outcome(() => deleteCaseAction("demo"))).toBe("not-found");
    expect(await stateOf("demo")).toBe("ready_to_send");
  });

  it("DEMO_CONTROLS drives it for the demo video, as the shared demo helper", async () => {
    process.env.DEMO_CONTROLS = "1";
    expect(await outcome(() => approveAndSendAction("demo"))).toBe("redirect:/case/demo/done");
    expect((await store.actionsFor("demo")).every((a) => a.approvedBy === "demo-helper")).toBe(true);
  });
});

describe("no guest line", () => {
  it("no case screen or Talk to a person says a case can be kept without signing in", async () => {
    as(OWNER);
    for (const tree of [TalkToPerson({ code: "SNAP-AAAAAA" }), await ResultPage(props("case-ready")), await WorkingPage(props("case-parked")), await IncomePage(props("case-new"))]) {
      expect(textOf(tree)).not.toMatch(/Without signing in|"guest"/);
    }
  });
});

describe("delete: the words on the screen match what goes and what stays", () => {
  it("an uploaded bill, sent, answered and recorded, then deleted", async () => {
    as(OWNER);
    const bill = new File([new Uint8Array(readFileSync("fixtures/documents/bill-main.png"))], "bill-main.png", { type: "image/png" });
    const upload = new FormData();
    upload.set("document", bill);
    const created = await outcome(() => createCaseFromUpload(upload));
    const id = /^redirect:\/case\/([0-9a-f-]{36})\/income$/.exec(created)?.[1];
    expect(id, created).toBeTruthy();
    expect((await store.cases.get(id!))!.ownerId).toBe(OWNER);
    as(OTHER);
    expect(await outcome(() => IncomePage(props(id!)))).toBe("not-found");
    as(OWNER);

    await investigate(id!);
    expect(await outcome(() => approveAndSendAction(id!))).toBe(`redirect:/case/${id}/done`);
    const later = new Date(Date.now() + 40 * 86_400_000).toISOString();
    expect(await deliverResponse(store, id!, later)).not.toBeNull();
    const res = await recordBasisLetter(store, id!, { id: "demo-staff", role: "staff" }, later);

    const page = textOf(await ResolvedPage(props(id!)));
    expect(page).toContain(DELETE_TEXT);
    expect(page).not.toMatch(/Delete everything|Only the case code|keeps only/);

    expect(await outcome(() => deleteCaseAction(id!))).toBe("redirect:/snap");
    // what the words say goes
    expect(await store.documentsFor(id!)).toHaveLength(0);
    expect(await store.findingsFor(id!)).toHaveLength(0);
    expect(await store.responses.list({ caseId: id! })).toHaveLength(0);
    // what the words say stays: the case existed, the savings amounts, the log of actions
    const tomb = (await store.cases.get(id!))!;
    expect(tomb).toMatchObject({ id, deletedAt: expect.any(String) });
    expect(tomb.patientName).not.toMatch(/Dorothy/);
    expect(await store.resolutions.get(id!)).toMatchObject({ estimatedOpportunityCents: res.estimatedOpportunityCents, confirmedAdjustmentCents: res.confirmedAdjustmentCents });
    const log = await store.audit(id!);
    expect(log.find((e) => e.action === "document.uploaded")?.details).toEqual({ documentId: expect.any(String), kind: "bill" });
    expect(log.some((e) => e.action === "case.deleted")).toBe(true);
    expect(JSON.stringify(await store.audit(id!))).not.toContain("bill-main.png");
    expect(DELETE_TEXT).not.toContain("file name");
    expect(DELETED_TEXT).not.toContain("file name");

    const after = textOf(await ResolvedPage(props(id!)));
    expect(after).toContain(DELETED_TEXT);
    expect(after).not.toMatch(/Everything on this case|Only the case code/);
  });
});

describe("staff views are logged", () => {
  const views = async (id: string) => (await store.audit(id)).filter((e) => e.action === "case.viewed");

  it("a staff view of someone else's case on the caregiver screens: who, which case, when, and nothing of the case", async () => {
    process.env.STAFF_BYPASS = "1";
    as(OTHER);
    await ResultPage(props("case-ready"));
    const [v, ...more] = await views("case-ready");
    expect(more).toHaveLength(0);
    expect(v).toMatchObject({ caseId: "case-ready", actor: OTHER, role: "staff", at: expect.any(String) });
    expect(v.details).toBeUndefined();
    expect(JSON.stringify(v)).not.toMatch(/Dorothy|SNAP-AAAAAA|Riverbend|466/);
  });

  it("names the signed-in staff member, and logs nothing for the owner or a refused viewer", async () => {
    session.viewer = { id: "u-staff", role: "staff" };
    await ResultPage(props("case-ready"));
    expect((await views("case-ready")).map((v) => v.actor)).toEqual(["u-staff"]);
    as(OWNER);
    await ResultPage(props("case-ready"));
    as(OTHER);
    await outcome(() => ResultPage(props("case-ready")));
    expect(await views("case-ready")).toHaveLength(1);
  });

  it("a view in the staff workspace", async () => {
    process.env.STAFF_BYPASS = "1";
    await StaffCasePage({ params: Promise.resolve({ id: "case-ready" }), searchParams: Promise.resolve({}) });
    const [v] = await views("case-ready");
    expect(v).toMatchObject({ caseId: "case-ready", actor: "demo-staff", role: "staff" });
    expect(v.details).toBeUndefined();
  });
});
