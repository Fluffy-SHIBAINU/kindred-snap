import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/cases/[id]/[name]/route";
import { POST as checkoutPost } from "@/app/api/v1/checkout/route";
import { POST as webhookPost } from "@/app/api/v1/stripe/webhook/route";
import { FakePayments } from "@/lib/adapters/payments";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { FakeWaive, syntheticSheet, type FakeAnswer } from "@/lib/adapters/waive";
import { loadCaseFixture } from "@/lib/fixtures";
import { GET as appReturnGet } from "@/app/(caregiver)/pay/return/app/route";
import { APP_RETURN, payReturnScreen } from "@/lib/server/payReturn";
import { beforeRun, fastScanPagesOn, runScan, startScan, type ScanAnswers } from "@/lib/server/scan";
import { payScreen, questionsScreen, readyScreen, scanScreen } from "@/lib/server/screens";
import { proxy } from "@/proxy";
import type { Case, Purchase } from "@/lib/types";

/**
 * Fast Scan PR 6a: the $0.99 charge for a later scan, on the server. The page gate, the "before running" form key, the
 * Fast Scan checkout's refusals (A6) and the app's marker, the pay screen (5a, 5b, 5c) that runs the paid scan, the app
 * return (A12), the API's new screen name (A11), one scan from many deliveries (A4), and the ledger follow-ups from PR 5.
 * Stripe is FakePayments and Waive is FakeWaive with synthetic sheets for a fictional hospital: no key, no network.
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
const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null }));
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => session.viewer }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), refresh: () => {} }));
// The cleared list ships empty; the code here reads this test's list. sheetGate itself is not changed.
const cleared = vi.hoisted(() => ({ list: [] as Array<{ ccn: string; version: number }> }));
vi.mock("@/lib/cleared", async (original) => {
  const real = await original<typeof import("@/lib/cleared")>();
  return { ...real, get CLEARED() { return cleared.list; } };
});
// A fictional hospital for the synthetic sheet, so no invented policy sits beside a real hospital's name or number.
vi.mock("@/lib/hospitals", async (original) => {
  const real = await original<typeof import("@/lib/hospitals")>();
  const fictional = { ccn: "990001", name: "Synthetic Test Hospital", city: "Testville", state: "WA" };
  return { ...real, hospitalByCcn: (ccn: string) => (ccn === "990001" ? fictional : real.hospitalByCcn(ccn)) };
});

const OWNER = "kindred:payer-a";
const OTHER = "kindred:payer-b";
const WA = "990001";
const BASE = "http://localhost:3000";
const T0 = "2026-12-12T00:00:00.000Z";
/** PAYMENTS_SCAN=test with fake values: FakePayments stands in for Stripe, so nothing leaves the process. */
const PAY_TEST = { PAYMENTS_SCAN: "test", STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: "whsec_fake_for_tests", STRIPE_PRICE_FAST_SCAN: "price_fake_scan" };
const KEYS = ["FAST_SCAN", "STAFF_BYPASS", "DEMO_CONTROLS", "KINDRED_AUTH_BYPASS", "VERCEL_ENV", "PAYMENTS_CASE", "STRIPE_PRICE_CASE_REVIEW", ...Object.keys(PAY_TEST)];

let store: Store;
let waive: FakeWaive;
let fake: FakePayments;
const as = (id: string | null) => {
  jar.clear();
  session.viewer = id ? { id, role: "helper" } : null;
};

function sheet(): FakeAnswer {
  const body = syntheticSheet(WA, 3, "WA") as Record<string, unknown> & { eligibility: Record<string, unknown> };
  body.eligibility = {
    free_care_max_fpl: { value: "200", quote: "Free care up to 200%." },
    discount_tiers: { value: [{ min_fpl_exclusive: "200", max_fpl_inclusive: "400", discount_percent: 50 }], quote: "50% from 201% to 400%." },
  };
  return { body };
}
function serveWaive(answers: Record<string, FakeAnswer>) {
  waive = new FakeWaive(answers);
  (globalThis as { __snapWaive?: unknown }).__snapWaive = waive;
}

const answers = (over: Partial<ScanAnswers> = {}): ScanAnswers => ({ householdSize: 1, annualCents: 4_800_000, homeState: "WA", insurance: "yes", programs: [], balanceCents: null, ...over });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const checkout = (fields: Record<string, string>) => checkoutPost(new NextRequest(BASE + "/api/v1/checkout", { method: "POST", body: form(fields) }));
const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });
const get = (path: string) => new NextRequest(BASE + path);
const ctx = (id: string, name: string) => ({ params: Promise.resolve({ id, name }) });
/** What a thrown redirect or notFound() carries. */
const thrown = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return String((e as { digest?: string }).digest ?? e);
  }
  return "no throw";
};
const scans = async (who = OWNER) => (await store.purchases.forAccount(who)).filter((p) => p.kind === "fast_scan");
const bought = async (caseId: string) => (await scans()).filter((p) => p.source === "stripe" && p.intendedCaseId === caseId);

async function newScanCase(): Promise<Case> {
  const r = await startScan(store, OWNER, WA, { waive, cleared: cleared.list, now: () => T0 });
  if (!r.ok) throw new Error(r.reason);
  return (await store.cases.get(r.caseId))!;
}

/** The account's free scan used on a first case; a second case asks for payment and keeps its answers. */
async function secondCase(): Promise<{ first: Case; c: Case }> {
  const one = await newScanCase();
  const r = await runScan(store, one, answers());
  if (!r.ok) throw new Error(r.error);
  const two = await newScanCase();
  expect(await runScan(store, two, answers())).toEqual({ ok: false, error: "payment_needed" });
  return { first: r.c, c: (await store.cases.get(two.id))! };
}

/** A Fast Scan checkout for the case, as the 4b button starts it: the pending row and its fake session. */
async function startPaying(c: Case, extra: Record<string, string> = {}): Promise<Purchase> {
  const before = new Set((await bought(c.id)).map((p) => p.id));
  expect((await checkout({ kind: "fast_scan", caseId: c.id, ...extra })).status).toBe(200);
  return (await bought(c.id)).find((p) => !before.has(p.id))!;
}

beforeEach(async () => {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { FAST_SCAN: "on", STAFF_BYPASS: "0", DEMO_CONTROLS: "0" }, PAY_TEST);
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  fake = new FakePayments();
  globalThis.__snapPayments = fake;
  cleared.list = [{ ccn: WA, version: 3 }];
  serveWaive({ [WA]: sheet() });
  as(OWNER);
});
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  globalThis.__snapPayments = undefined;
  delete (globalThis as { __snapWaive?: unknown }).__snapWaive;
  vi.restoreAllMocks();
});

describe("the page gate (fastScanPagesOn)", () => {
  const list = [{ ccn: WA, version: 3 }];
  it("switch off: the pages show, free (no pay step)", () => {
    expect(fastScanPagesOn({ FAST_SCAN: "on" }, list)).toBe(true);
    expect(fastScanPagesOn({ FAST_SCAN: "on", PAYMENTS_SCAN: "off" }, list)).toBe(true);
  });
  it("switch on and the mode can take a payment: the pages show, with the pay step", () => {
    expect(fastScanPagesOn({ FAST_SCAN: "on", ...PAY_TEST }, list)).toBe(true);
  });
  it("switch on but the mode cannot take a payment (no price, no key, test on production): hidden, as if FAST_SCAN were off", () => {
    expect(fastScanPagesOn({ FAST_SCAN: "on", ...PAY_TEST, STRIPE_PRICE_FAST_SCAN: undefined }, list)).toBe(false);
    expect(fastScanPagesOn({ FAST_SCAN: "on", ...PAY_TEST, STRIPE_SECRET_KEY: undefined }, list)).toBe(false);
    expect(fastScanPagesOn({ FAST_SCAN: "on", ...PAY_TEST, VERCEL_ENV: "production" }, list)).toBe(false);
  });
  it("FAST_SCAN off hides everything, whatever the payment switch says", () => {
    for (const env of [{}, { PAYMENTS_SCAN: "off" }, PAY_TEST]) expect(fastScanPagesOn(env, list)).toBe(false);
  });
});

describe("the before-running form key (beforeRun)", () => {
  it("switch off: free (4a without the first-scan line)", async () => {
    const c = await newScanCase();
    expect(await beforeRun(store, c, { env: {} })).toBe("free");
    expect(await beforeRun(store, c, { env: { PAYMENTS_SCAN: "off" } })).toBe("free");
  });

  it("a switch that cannot take a payment: pay (the scan answers payment_needed, checkout payments_off)", async () => {
    const c = await newScanCase();
    expect(await beforeRun(store, c, { env: { ...PAY_TEST, STRIPE_PRICE_FAST_SCAN: undefined } })).toBe("pay");
  });

  it("payments on: free_first, then rerun on the case that used it and pay on the next; paid_unused once a paid scan is held", async () => {
    expect(await beforeRun(store, await newScanCase())).toBe("free_first");
    const { first, c } = await secondCase();
    expect(await beforeRun(store, first)).toBe("rerun");
    expect(await beforeRun(store, c)).toBe("pay");
    // a paid scan the account holds and has not used (one that went back after a non-answer): no second payment
    await store.purchases.insertOnce({ id: "p-held", accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "paid", amountCents: 99, intendedCaseId: "elsewhere", createdAt: T0 });
    expect(await beforeRun(store, c)).toBe("paid_unused");
  });

  it("the loaders carry the key: questions and ready read it; a refunded scan's case (no_rerun) goes to its answer", async () => {
    const { first, c } = await secondCase();
    expect((await questionsScreen(c.id, {})).before).toBe("pay");
    expect((await readyScreen(c.id)).before).toBe("pay");
    expect((await readyScreen(first.id)).before).toBe("rerun");
    const used = (await scans()).find((p) => p.caseId === first.id)!;
    await store.purchases.move(used.id, "refunded", { at: T0 });
    expect(await thrown(readyScreen(first.id))).toContain(`/case/${first.id}/scan`);
  });
});

describe("POST /api/v1/checkout for a Fast Scan", () => {
  it("a case that owes a scan gets its session; the app's marker goes on both return addresses", async () => {
    const { c } = await secondCase();
    const web = await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }));
    expect(web.status).toBe(200);
    expect(fake.requests[0].success_url).toBe("http://localhost:3000/pay/return?session_id={CHECKOUT_SESSION_ID}");
    expect(fake.requests[0].cancel_url).not.toContain("client=app");
    const app = await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id, client: "app" }));
    expect(app.status).toBe(200);
    // the web's open session is not handed to the app: it would send the person back to the wrong place
    expect(app.body.url).not.toBe(web.body.url);
    expect(fake.requests[1].success_url).toBe("http://localhost:3000/pay/return?session_id={CHECKOUT_SESSION_ID}&client=app");
    expect(fake.requests[1].cancel_url).toMatch(/^http:\/\/localhost:3000\/pay\/return\?purchase=[^&]+&client=app$/);
    // each client's open session is reused for that client
    expect((await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id, client: "app" }))).body.url).toBe(app.body.url);
    expect((await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }))).body.url).toBe(web.body.url);
    expect(fake.requests).toHaveLength(2);
  });

  it("A6: the cleared list or the sheet failing refuses before Stripe is called; nothing is written", async () => {
    const { c } = await secondCase();
    cleared.list = [];
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }))).toEqual({ status: 409, body: { error: "cant_check" } });
    cleared.list = [{ ccn: WA, version: 3 }];
    const wrongVersion = { body: { ...(sheet() as { body: object }).body, version: 4 } };
    for (const broken of ["unreachable", wrongVersion] as FakeAnswer[]) {
      serveWaive({ [WA]: broken });
      expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }))).toEqual({ status: 409, body: { error: "cant_check" } });
    }
    expect(fake.requests).toEqual([]);
    expect(await bought(c.id)).toEqual([]);
  });

  it("refuses a case with an answer, a Medicaid or QMB case, one with no answers, a bill case, and an account that owes nothing", async () => {
    const { first, c } = await secondCase();
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: first.id }))).toEqual({ status: 409, body: { error: "already_answered" } });
    await store.cases.put({ ...c, id: "case-qmb", code: "SNAP-QMBQMB", income: { ...c.income!, programs: ["qmb"] } });
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-qmb" }))).toEqual({ status: 409, body: { error: "not_charged" } });
    await store.cases.put({ ...c, id: "case-none", code: "SNAP-NONENO", income: null });
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-none" }))).toEqual({ status: 409, body: { error: "no_answers" } });
    await store.cases.put({ ...loadCaseFixture("main").case, id: "case-bill", code: "SNAP-BILLBI", ownerId: OWNER, consent: null });
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-bill" }))).toEqual({ status: 409, body: { error: "not_a_scan_case" } });
    await store.purchases.insertOnce({ id: "p-held", accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "paid", amountCents: 99, intendedCaseId: "elsewhere", createdAt: T0 });
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }))).toEqual({ status: 409, body: { error: "not_needed" } });
    expect(fake.requests).toEqual([]);
  });
});

describe("cant_check between the ready screen and the checkout (PR 6d, checked and reported, not changed)", () => {
  it("the checkout answers 409 cant_check, and /ready draws 4b again (before: pay), not 6f: the button reads it again with no line", async () => {
    const { c } = await secondCase();
    expect((await readyScreen(c.id)).before).toBe("pay");
    // the hospital stops being checkable (no longer on the cleared list, or Waive unreachable) after 4b was drawn
    for (const stop of [() => (cleared.list = []), () => serveWaive({ [WA]: "unreachable" })]) {
      cleared.list = [{ ccn: WA, version: 3 }];
      serveWaive({ [WA]: sheet() });
      stop();
      expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }))).toEqual({ status: 409, body: { error: "cant_check" } });
      // today: the reread lands on 4b again; nothing on /ready asks whether the hospital can be checked
      expect(await readyScreen(c.id)).toMatchObject({ screen: "ready", before: "pay" });
    }
    expect(fake.requests).toEqual([]);
  });
});

describe("the pay screen (5a, 5b, 5c)", () => {
  it("5a: paid, the scan runs once from the kept answers and uses the paid scan; its answer is next", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c);
    fake.pay(p.stripeCheckoutSessionId!, 99);
    const asked = waive.asked.length;
    expect(await payScreen(c.id)).toEqual({ screen: "pay", id: c.id, code: c.code, hospitalName: "Synthetic Test Hospital", kind: "fast_scan", amountCents: 99, step: "5a", next: `/case/${c.id}/scan` });
    expect((await store.cases.get(c.id))?.state).toBe("scanned");
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", amountCents: 99, caseId: c.id, usedAt: expect.any(String) });
    expect(waive.asked.length).toBe(asked + 1);
    // a second visit shows 5a again and runs nothing
    expect((await payScreen(c.id)).step).toBe("5a");
    expect(waive.asked.length).toBe(asked + 1);
  });

  it("5b: Stripe's page left without paying (the session still open), or the session expired; nothing is charged or run", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c);
    expect(await payScreen(c.id)).toMatchObject({ step: "5b", next: null, amountCents: null });
    fake.sessions.set(p.stripeCheckoutSessionId!, { ...fake.sessions.get(p.stripeCheckoutSessionId!)!, status: "expired", url: null });
    expect((await payScreen(c.id)).step).toBe("5b");
    await store.purchases.move(p.id, "expired", { at: T0 });
    expect((await payScreen(c.id)).step).toBe("5b");
    expect((await store.cases.get(c.id))?.state).toBe("created");
  });

  it("5c: Stripe done but the payment not confirmed yet, or Stripe unreadable; the row stays pending", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c);
    fake.sessions.set(p.stripeCheckoutSessionId!, { ...fake.sessions.get(p.stripeCheckoutSessionId!)!, status: "complete", paymentStatus: "unpaid" });
    expect((await payScreen(c.id)).step).toBe("5c");
    vi.spyOn(fake, "getSession").mockRejectedValueOnce(new Error("fake Stripe unreachable"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await payScreen(c.id)).step).toBe("5c");
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
  });

  it("two checkouts on one case (the web's and the app's): paying the older one still shows 5a and runs the scan", async () => {
    const { c } = await secondCase();
    const web = await startPaying(c);
    await startPaying(c, { client: "app" });
    const rows = await bought(c.id);
    expect(rows).toHaveLength(2);
    const app = rows.find((r) => r.id !== web.id)!;
    fake.pay(web.stripeCheckoutSessionId!, 99);
    expect((await payScreen(c.id)).step).toBe("5a");
    expect(await store.purchases.get(web.id)).toMatchObject({ status: "paid", caseId: c.id, usedAt: expect.any(String) });
    expect((await store.purchases.get(app.id))?.status).toBe("pending");
    expect((await store.cases.get(c.id))?.state).toBe("scanned");
  });

  it("owner only; nothing bought goes to the case's own screen", async () => {
    const { first, c } = await secondCase();
    expect(await thrown(payScreen(c.id))).toContain(`/case/${c.id}/questions`);
    expect(await thrown(payScreen(first.id))).toContain(`/case/${first.id}/scan`);
    await startPaying(c);
    as(OTHER);
    expect(await thrown(payScreen(c.id))).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("paying and never coming back: the next visit to the questions or Ready goes to the pay screen, which runs the scan", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c);
    fake.pay(p.stripeCheckoutSessionId!, 99);
    await store.purchases.move(p.id, "paid", { at: T0, amountCents: 99 });
    expect(await thrown(questionsScreen(c.id, {}))).toContain(`/case/${c.id}/pay`);
    expect(await thrown(readyScreen(c.id))).toContain(`/case/${c.id}/pay`);
    expect((await payScreen(c.id)).step).toBe("5a");
    expect((await store.cases.get(c.id))?.state).toBe("scanned");
  });

  it("A4: three webhook deliveries, the return page and the pay screen at the same moment give one paid row and one scan", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c);
    fake.pay(p.stripeCheckoutSessionId!, 99, "pi_test_a4");
    const event = {
      id: "evt_test_a4", object: "event", type: "checkout.session.completed", livemode: false, created: 1765414800,
      data: { object: { object: "checkout.session", id: p.stripeCheckoutSessionId, client_reference_id: p.id, payment_status: "paid", status: "complete", amount_total: 99, currency: "usd", payment_intent: "pi_test_a4", expires_at: 1765416660, livemode: false, url: null } },
    };
    const deliver = () => {
      const { body, signature } = fake.sign(event);
      return webhookPost(new NextRequest(BASE + "/api/v1/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": signature } }));
    };
    const asked = waive.asked.length;
    const [a, b, d, back, page] = await Promise.all([deliver(), deliver(), deliver(), thrown(payReturnScreen({ session_id: p.stripeCheckoutSessionId! })), payScreen(c.id)]);
    expect([a.status, b.status, d.status]).toEqual([200, 200, 200]);
    expect(back).toContain(`/case/${c.id}/pay`);
    expect(page.step).toBe("5a");
    expect(await bought(c.id)).toEqual([expect.objectContaining({ id: p.id, status: "paid", caseId: c.id, usedAt: expect.any(String) })]);
    expect(waive.asked.length).toBe(asked + 1);
    expect((await store.audit(c.id)).filter((e) => e.action === "scan.answered")).toHaveLength(1);
  });
});

describe("a case whose answer is a non-answer can pay for a new scan (PR 6c)", () => {
  /** Case A's scan meets an unreachable Waive (a non-answer, its claimed free scan given back); case B then uses the free scan. */
  async function deadEnd(): Promise<{ a: Case; b: Case }> {
    const one = await newScanCase();
    serveWaive({ [WA]: "unreachable" });
    // stored at T0, before any payment below (the pay screen runs a paid scan only on a non-answer older than the payment)
    const r = await runScan(store, one, answers(), { now: () => T0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.stored.answer.usesScan).toBe(false);
    serveWaive({ [WA]: sheet() });
    const two = await newScanCase();
    const rb = await runScan(store, two, answers());
    if (!rb.ok) throw new Error(rb.error);
    expect(rb.stored.answer.usesScan).toBe(true);
    return { a: (await store.cases.get(one.id))!, b: rb.c };
  }
  const NEW = { household: "3", income: "30,000", state: "WA", insurance: "yes", program: "none" };
  const appScan = (id: string) => casePost(new NextRequest(BASE + `/api/v1/cases/${id}/scan`, { method: "POST", body: form(NEW) }), ctx(id, "scan"));

  it("the app's new answers are kept (409 payment_needed), checkout opens, and the paid scan runs on those answers", async () => {
    const { a } = await deadEnd();
    expect(await beforeRun(store, a)).toBe("pay");
    // the app sends its answers with the scan call first; nothing runs, the answers stay on the case
    expect(await bodyOf(await appScan(a.id))).toEqual({ status: 409, body: { error: "payment_needed" } });
    const kept = (await store.cases.get(a.id))!;
    expect(kept.state).toBe("scanned");
    expect(kept.income).toMatchObject({ householdSize: 3, annualCents: 3_000_000 });
    const p = await startPaying(kept, { client: "app" });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    expect(await payScreen(a.id)).toMatchObject({ step: "5a", next: `/case/${a.id}/scan` });
    const now = (await store.cases.get(a.id))!;
    expect(now.eligibility?.scan?.answer.usesScan).toBe(true);
    // household of 3 at $30,000 is free care on this sheet; the old answers (1 at $48,000) would be the 50% discount
    expect(now.eligibility?.status).toBe("free");
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", caseId: a.id, usedAt: expect.any(String) });
    // a second visit runs nothing more
    const asked = waive.asked.length;
    expect((await payScreen(a.id)).step).toBe("5a");
    expect(waive.asked.length).toBe(asked);
  });

  it("the web's saved answers (saveAnswers) are the ones the paid scan runs on", async () => {
    const { a } = await deadEnd();
    await store.cases.put({ ...a, income: { ...a.income!, householdSize: 3, annualCents: 3_000_000 } });
    const p = await startPaying(a);
    fake.pay(p.stripeCheckoutSessionId!, 99);
    expect((await payScreen(a.id)).step).toBe("5a");
    expect((await store.cases.get(a.id))?.eligibility?.status).toBe("free");
  });

  it("a second non-answer gives the paid scan back to the account (paid_unused), and later visits run nothing", async () => {
    const { a } = await deadEnd();
    const p = await startPaying(a);
    fake.pay(p.stripeCheckoutSessionId!, 99);
    serveWaive({ [WA]: "unreachable" });
    expect((await payScreen(a.id)).step).toBe("5a");
    const now = (await store.cases.get(a.id))!;
    expect(now.eligibility?.scan?.answer.usesScan).toBe(false);
    const back = (await store.purchases.get(p.id))!;
    expect([back.status, back.caseId, back.usedAt]).toEqual(["paid", undefined, undefined]);
    expect(await beforeRun(store, now)).toBe("paid_unused");
    const asked = waive.asked.length;
    expect((await payScreen(a.id)).step).toBe("5a");
    expect(await thrown(readyScreen(a.id))).toBe("no throw");
    expect(waive.asked.length).toBe(asked);
  });

  it("paying and never coming back: the questions, Ready and the API go to the pay screen, which runs the scan", async () => {
    const { a } = await deadEnd();
    const p = await startPaying(a);
    await store.purchases.move(p.id, "paid", { at: "2026-12-13T00:00:00+00:00", amountCents: 99 });
    expect(await thrown(questionsScreen(a.id, {}))).toContain(`/case/${a.id}/pay`);
    expect(await thrown(readyScreen(a.id))).toContain(`/case/${a.id}/pay`);
    expect(await bodyOf(await caseGet(get(`/api/v1/cases/${a.id}/questions`), ctx(a.id, "questions")))).toEqual({ status: 200, body: { next: `/case/${a.id}/pay` } });
    expect((await payScreen(a.id)).step).toBe("5a");
    expect((await store.cases.get(a.id))?.eligibility?.scan?.answer.usesScan).toBe(true);
  });

  it("a case with a real answer is still refused (already_answered); one whose re-run gave a non-answer holds its used scan (not_needed)", async () => {
    const { a, b } = await deadEnd();
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: b.id }))).toEqual({ status: 409, body: { error: "already_answered" } });
    serveWaive({ [WA]: "unreachable" });
    const again = await runScan(store, b, answers());
    expect(again.ok && again.stored.answer.usesScan).toBe(false);
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: b.id }))).toEqual({ status: 409, body: { error: "not_needed" } });
    expect(fake.requests).toEqual([]);
    expect(a.state).toBe("scanned");
  });
});

describe("the API (A11)", () => {
  it("names the pay screen and its step; questions on a paid case that never ran answers { next } to it", async () => {
    const { c } = await secondCase();
    expect((await bodyOf(await caseGet(get(`/api/v1/cases/${c.id}/questions`), ctx(c.id, "questions")))).body.before).toBe("pay");
    const p = await startPaying(c);
    expect(await bodyOf(await caseGet(get(`/api/v1/cases/${c.id}/pay`), ctx(c.id, "pay")))).toMatchObject({ status: 200, body: { screen: "pay", step: "5b" } });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    await store.purchases.move(p.id, "paid", { at: T0, amountCents: 99 });
    expect(await bodyOf(await caseGet(get(`/api/v1/cases/${c.id}/questions`), ctx(c.id, "questions")))).toEqual({ status: 200, body: { next: `/case/${c.id}/pay` } });
    expect(await bodyOf(await caseGet(get(`/api/v1/cases/${c.id}/pay`), ctx(c.id, "pay")))).toMatchObject({ status: 200, body: { screen: "pay", step: "5a", next: `/case/${c.id}/scan` } });
  });

  it("with FAST_SCAN off the pay screen is an unknown name (404), as for an older app build", async () => {
    const { c } = await secondCase();
    delete process.env.FAST_SCAN;
    expect(await bodyOf(await caseGet(get(`/api/v1/cases/${c.id}/pay`), ctx(c.id, "pay")))).toEqual({ status: 404, body: { error: "not_found" } });
  });
});

describe("the app return (/pay/return?…&client=app, A12)", () => {
  it("needs no sign-in: the proxy hands it to the route handler, keeping the query, and only that variant", async () => {
    const app = await proxy(new NextRequest("https://snap.kindred-ai.dev/pay/return?session_id=cs_test_fake_1&client=app"));
    expect(app.headers.get("location")).toBeNull();
    expect(app.headers.get("x-middleware-rewrite")).toBe("https://snap.kindred-ai.dev/pay/return/app?session_id=cs_test_fake_1&client=app");
    const web = await proxy(new NextRequest("https://snap.kindred-ai.dev/pay/return?session_id=cs_test_fake_1"));
    expect(web.headers.get("location")).toContain("/sign-in");
  });

  it("marks a paid session paid from Stripe's own record and hands back to the app; nothing of the case is read out", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c, { client: "app" });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    as(null);
    const r = await thrown(payReturnScreen({ session_id: p.stripeCheckoutSessionId!, client: "app" }));
    expect(r).toContain(APP_RETURN);
    expect(r).not.toContain(c.id);
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
    // the scan runs when the app reloads the case (the pay screen), signed in
    expect((await store.cases.get(c.id))?.state).toBe("created");
  });

  it("the route handler answers a real 303 to the app (no streamed page), and marks a paid session paid", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c, { client: "app" });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    as(null);
    for (const q of [`session_id=${p.stripeCheckoutSessionId}&client=app`, "session_id=cs_test_unknown&client=app", "purchase=nope&client=app", "client=app"]) {
      const r = await appReturnGet(new NextRequest(`${BASE}/pay/return/app?${q}`));
      expect(r.status).toBe(303);
      expect(r.headers.get("location")).toBe(APP_RETURN);
      expect(await r.text()).toBe("");
    }
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
  });

  it("the address grants nothing: unpaid, unknown, garbage or cancelled addresses all end the same way and write nothing", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c, { client: "app" });
    as(null);
    for (const q of [{ session_id: p.stripeCheckoutSessionId! }, { session_id: "cs_test_unknown" }, { session_id: "../../x" }, { purchase: p.id }, {}]) {
      const r = await thrown(payReturnScreen({ ...q, client: "app" }));
      expect(r).toContain(APP_RETURN);
      expect(r).not.toContain(c.id);
    }
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
  });

  it("with payments on, the app return asks Stripe and the store (the switch-on path is unchanged)", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c, { client: "app" });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    const asked = vi.spyOn(fake, "getSession");
    as(null);
    const r = await appReturnGet(new NextRequest(`${BASE}/pay/return/app?session_id=${p.stripeCheckoutSessionId}&client=app`));
    expect([r.status, r.headers.get("location")]).toEqual([303, APP_RETURN]);
    expect(asked).toHaveBeenCalledWith(p.stripeCheckoutSessionId);
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
  });

  it("with only Case review's payments on, the app return still asks Stripe and the store: the gate is no payment kind on", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c, { client: "app" });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    Object.assign(process.env, { PAYMENTS_SCAN: "off", PAYMENTS_CASE: "test", STRIPE_PRICE_CASE_REVIEW: "price_fake_case" });
    const asked = vi.spyOn(fake, "getSession");
    as(null);
    const r = await appReturnGet(new NextRequest(`${BASE}/pay/return/app?session_id=${p.stripeCheckoutSessionId}&client=app`));
    expect([r.status, r.headers.get("location")]).toEqual([303, APP_RETURN]);
    expect(asked).toHaveBeenCalledWith(p.stripeCheckoutSessionId);
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
  });

  it("with payments off, the same 303 to the app, and neither the payments adapter nor the store is called", async () => {
    const { c } = await secondCase();
    const p = await startPaying(c, { client: "app" });
    fake.pay(p.stripeCheckoutSessionId!, 99);
    const asked = vi.spyOn(fake, "getSession");
    const g = globalThis as typeof globalThis & { __snapStore?: Store };
    let storeReads = 0;
    const kept = g.__snapStore;
    Object.defineProperty(g, "__snapStore", { configurable: true, get: () => (storeReads++, kept), set: () => {} });
    try {
      for (const off of [undefined, "off"]) {
        if (off) process.env.PAYMENTS_SCAN = off;
        else delete process.env.PAYMENTS_SCAN;
        as(null);
        for (const q of [`session_id=${p.stripeCheckoutSessionId}&client=app`, "session_id=cs_test_unknown&client=app", "client=app"]) {
          const r = await appReturnGet(new NextRequest(`${BASE}/pay/return/app?${q}`));
          expect([r.status, r.headers.get("location"), await r.text()]).toEqual([303, APP_RETURN, ""]);
        }
      }
      expect(asked).not.toHaveBeenCalled();
      expect(storeReads).toBe(0);
    } finally {
      Object.defineProperty(g, "__snapStore", { configurable: true, writable: true, value: kept });
    }
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
  });
});

describe("ledger follow-ups from PR 5", () => {
  it("useScan failing after the answer is stored: the answer stands, it is logged, and the next visit to the answer settles it", async () => {
    const c = await newScanCase();
    vi.spyOn(store.purchases, "useScan").mockRejectedValueOnce(new Error("database away"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await runScan(store, c, answers())).ok).toBe(true);
    expect(logged.mock.calls.flat().join(" ")).toContain("the next visit settles it");
    expect((await scans()).find((p) => p.caseId === c.id)?.usedAt).toBeUndefined();
    await scanScreen(c.id);
    expect((await scans()).find((p) => p.caseId === c.id)?.usedAt).toEqual(expect.any(String));
  });

  it("useScan ignored (false): logged the same way, and settled on the next visit", async () => {
    const c = await newScanCase();
    vi.spyOn(store.purchases, "useScan").mockResolvedValueOnce(false);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await runScan(store, c, answers())).ok).toBe(true);
    expect(logged.mock.calls.flat().join(" ")).toContain("left claimed and unused");
    await scanScreen(c.id);
    expect((await scans()).find((p) => p.caseId === c.id)?.usedAt).toEqual(expect.any(String));
  });

  it("a failure in the middle of the run gives the claimed scan back: Waive throwing, or the answer not stored", async () => {
    const c = await newScanCase();
    vi.spyOn(waive, "fetchSheet").mockRejectedValueOnce(new Error("waive threw"));
    await expect(runScan(store, c, answers())).rejects.toThrow("waive threw");
    expect((await scans()).filter((p) => p.caseId === c.id)).toEqual([]);
    const put = store.cases.put.bind(store.cases);
    vi.spyOn(store.cases, "put").mockImplementation(async (x) => (x.state === "scanned" ? Promise.reject(new Error("database away")) : put(x)));
    await expect(runScan(store, c, answers())).rejects.toThrow("database away");
    expect((await scans()).filter((p) => p.caseId === c.id)).toEqual([]);
    expect(await beforeRun(store, c)).toBe("free_first");
  });
});
