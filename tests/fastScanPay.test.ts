import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/cases/[id]/[name]/route";
import { POST as checkoutPost } from "@/app/api/v1/checkout/route";
import { POST as webhookPost } from "@/app/api/v1/stripe/webhook/route";
import { FakePayments } from "@/lib/adapters/payments";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { FakeWaive, syntheticSheet, type FakeAnswer } from "@/lib/adapters/waive";
import { loadCaseFixture } from "@/lib/fixtures";
import { POST as applePurchasePost } from "@/app/api/v1/apple/purchase/route";
import { POST as appleTransactionPost } from "@/app/api/v1/apple/transaction/route";
import { POST as appleNoticePost } from "@/app/api/v1/apple/notifications/route";
import { APPLE_BUNDLE_ID, APPLE_FAST_SCAN_PRODUCT, APPLE_ROOT_CA_G3, AppStoreVerifier, BadAppleSignature, FakeApple, type AppleTransaction } from "@/lib/adapters/apple";
import { recordAppleTransaction } from "@/lib/server/applePay";
import { deleteAccount } from "@/lib/server/deleteAccount";
import { VerificationException, VerificationStatus } from "@apple/app-store-server-library";
import { appleMode } from "@/lib/server/paymentSwitch";
import { markPaid } from "@/lib/server/payments";
import { payReturnScreen } from "@/lib/server/payReturn";
import { claimScanFor, peekScan } from "@/lib/server/scanEntitlement";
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
// The real cleared list is not used; the code here reads this test's list. sheetGate itself is not changed.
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
const KEYS = ["FAST_SCAN", "STAFF_BYPASS", "DEMO_CONTROLS", "KINDRED_AUTH_BYPASS", "VERCEL_ENV", "PAYMENTS_CASE", "STRIPE_PRICE_CASE_REVIEW", "PAYMENTS_CHECKOUTS_PER_HOUR", "APPLE_APP_APPLE_ID", "APPLE_SANDBOX_ON_LIVE", ...Object.keys(PAY_TEST)];

let store: Store;
let waive: FakeWaive;
let fake: FakePayments;
let apple: FakeApple;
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
/** The iPhone app's three Apple calls, as it makes them. */
const appleStartRaw = (caseId: string, kind = "fast_scan") => applePurchasePost(new NextRequest(BASE + "/api/v1/apple/purchase", { method: "POST", body: form({ kind, caseId }) }));
async function appleStart(c: Case): Promise<{ purchaseId: string; productId: string }> {
  const r = await bodyOf(await appleStartRaw(c.id));
  expect(r.status).toBe(200);
  return r.body;
}
const appleRecord = async (jws: string) => bodyOf(await appleTransactionPost(new NextRequest(BASE + "/api/v1/apple/transaction", { method: "POST", body: form({ signedTransaction: jws }) })));
const appleNotice = async (signedPayload: string) => bodyOf(await appleNoticePost(new NextRequest(BASE + "/api/v1/apple/notifications", { method: "POST", body: JSON.stringify({ signedPayload }) })));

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
  apple = new FakeApple();
  globalThis.__snapApple = apple;
  cleared.list = [{ ccn: WA, version: 3 }];
  serveWaive({ [WA]: sheet() });
  as(OWNER);
});
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  globalThis.__snapPayments = undefined;
  globalThis.__snapApple = undefined;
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
  it("a case that owes a scan gets its session, with the web's return addresses; its open session is reused", async () => {
    const { c } = await secondCase();
    const web = await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }));
    expect(web.status).toBe(200);
    expect(fake.requests[0].success_url).toBe("http://localhost:3000/pay/return?session_id={CHECKOUT_SESSION_ID}");
    expect(fake.requests[0].cancel_url).toMatch(/^http:\/\/localhost:3000\/pay\/return\?purchase=[^&]+$/);
    // the old app marker changes nothing now: the app buys through Apple
    expect((await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id, client: "app" }))).body.url).toBe(web.body.url);
    expect(fake.requests).toHaveLength(1);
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

describe("a hospital that can no longer be checked, between the ready screen and the checkout (PR 6e)", () => {
  /** The picker's reason and answer for the hospital now (startScan), to hold /ready to the same. */
  async function refusalAt(ccn: string) {
    const r = await startScan(store, OWNER, ccn, { waive, cleared: cleared.list, now: () => T0 });
    return r.ok ? null : { answer: r.answer, reason: r.reason };
  }

  /** What /ready draws when the hospital stops being checkable after 4b: the answer the picker gives, and nothing changes. */
  async function readyAfter(stop: () => void) {
    const { c } = await secondCase();
    expect((await readyScreen(c.id)).cant).toBeNull();
    const before = { c: await store.cases.get(c.id), rows: await scans() };
    stop();
    const r = await readyScreen(c.id);
    // the checkout still refuses before Stripe; the case, its answers and the ledger are as they were
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: c.id }))).toEqual({ status: 409, body: { error: "cant_check" } });
    expect(await store.cases.get(c.id)).toEqual(before.c);
    expect(await scans()).toEqual(before.rows);
    expect(fake.requests).toEqual([]);
    return { c, r };
  }

  it("off the cleared list: 6f, the reason and answer startScan gives", async () => {
    const { r } = await readyAfter(() => (cleared.list = []));
    expect(r).toMatchObject({ screen: "ready", before: "pay", cant: { reason: "not_cleared", answer: { key: "cant", titleKey: "cant.title" } } });
    expect(r.cant).toEqual(await refusalAt(WA));
  });

  it("Waive unreachable: W19, and Try again (the same /ready) shows 4b once it answers again", async () => {
    const { c, r } = await readyAfter(() => serveWaive({ [WA]: "unreachable" }));
    expect(r.cant).toMatchObject({ reason: "waive_unreachable", answer: { key: "unreachable", titleKey: "unreachable.title" } });
    expect(r.cant).toEqual(await refusalAt(WA));
    serveWaive({ [WA]: sheet() });
    expect(await readyScreen(c.id)).toMatchObject({ screen: "ready", before: "pay", cant: null });
  });

  it("a sheet with no income levels and no programs: W18's answer", async () => {
    const { r } = await readyAfter(() => {
      const none = sheet() as { body: { eligibility: unknown; programs?: unknown } };
      none.body.eligibility = {};
      delete none.body.programs;
      serveWaive({ [WA]: none });
    });
    expect(r.cant).toMatchObject({ reason: "no_income_rules", answer: { key: "cant", bodyKey: "cant.body.noIncomeRules" } });
    expect(r.cant).toEqual(await refusalAt(WA));
  });

  it("a case with nothing to pay (a re-run) does not read the hospital, as today", async () => {
    const { first } = await secondCase();
    cleared.list = [];
    const asked = waive.asked.length;
    expect(await readyScreen(first.id)).toMatchObject({ before: "rerun", cant: null });
    expect(waive.asked.length).toBe(asked);
  });
});

describe("the iPhone app's 4b asks the questions screen why the hospital cannot be checked (cant=1, PR 6f)", () => {
  const ask = (id: string) => questionsScreen(id, { cant: "1" });
  async function refusalAt(ccn: string) {
    const r = await startScan(store, OWNER, ccn, { waive, cleared: cleared.list, now: () => T0 });
    return r.ok ? null : { answer: r.answer, reason: r.reason };
  }

  it("each reason: the picker's answer (6f, W19, W18), and nothing stored, no row, no Stripe", async () => {
    const stops: Array<[() => void, string]> = [
      [() => (cleared.list = []), "not_cleared"],
      [() => serveWaive({ [WA]: "unreachable" }), "waive_unreachable"],
      [() => {
        const none = sheet() as { body: { eligibility: unknown } };
        none.body.eligibility = {};
        serveWaive({ [WA]: none });
      }, "no_income_rules"],
    ];
    await secondCase();
    for (const [stop, reason] of stops) {
      cleared.list = [{ ccn: WA, version: 3 }];
      serveWaive({ [WA]: sheet() });
      // a later case: the free scan is used, so it keeps its answers and asks for payment
      const c = await newScanCase();
      expect(await runScan(store, c, answers())).toEqual({ ok: false, error: "payment_needed" });
      const before = { c: await store.cases.get(c.id), rows: await scans() };
      stop();
      const q = await ask(c.id);
      expect(q.before).toBe("pay");
      expect(q.cant).toMatchObject({ reason });
      expect(q.cant).toEqual(await refusalAt(WA));
      expect(await store.cases.get(c.id)).toEqual(before.c);
      expect(await scans()).toEqual(before.rows);
    }
    expect(fake.requests).toEqual([]);
  });

  it("a hospital that can be checked: null; not asked for: no field and no Waive read", async () => {
    const { c } = await secondCase();
    expect((await ask(c.id)).cant).toBeNull();
    const asked = waive.asked.length;
    expect(await questionsScreen(c.id, {})).not.toHaveProperty("cant");
    expect(waive.asked.length).toBe(asked);
  });

  it("free, paid-unused and re-run cases: null, and Waive is not read", async () => {
    const free = await newScanCase();
    cleared.list = [];
    let asked = waive.asked.length;
    expect(await ask(free.id)).toMatchObject({ before: "free_first", cant: null });
    expect(waive.asked.length).toBe(asked);
    cleared.list = [{ ccn: WA, version: 3 }];
    const { first, c } = await secondCase();
    await store.purchases.insertOnce({ id: "p-held", accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "paid", amountCents: 99, intendedCaseId: "elsewhere", createdAt: T0 });
    cleared.list = [];
    asked = waive.asked.length;
    for (const [id, key] of [[first.id, "rerun"], [c.id, "paid_unused"]]) expect(await ask(id)).toMatchObject({ before: key, cant: null });
    expect(waive.asked.length).toBe(asked);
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

  it("a Stripe checkout and an Apple purchase started on one case: paying on the web shows 5a; the Apple start stays pending and unlisted", async () => {
    const { c } = await secondCase();
    const web = await startPaying(c);
    const apple = await appleStart(c);
    fake.pay(web.stripeCheckoutSessionId!, 99);
    expect((await payScreen(c.id)).step).toBe("5a");
    expect(await store.purchases.get(web.id)).toMatchObject({ status: "paid", caseId: c.id, usedAt: expect.any(String) });
    expect((await store.purchases.get(apple.purchaseId))?.status).toBe("pending");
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

  it("the app's new answers are kept (409 payment_needed), a payment is made, and the paid scan runs on those answers", async () => {
    const { a } = await deadEnd();
    expect(await beforeRun(store, a)).toBe("pay");
    // the app sends its answers with the scan call first; nothing runs, the answers stay on the case
    expect(await bodyOf(await appScan(a.id))).toEqual({ status: 409, body: { error: "payment_needed" } });
    const kept = (await store.cases.get(a.id))!;
    expect(kept.state).toBe("scanned");
    expect(kept.income).toMatchObject({ householdSize: 3, annualCents: 3_000_000 });
    const { purchaseId } = await appleStart(kept);
    expect((await appleRecord(apple.sign({ appAccountToken: purchaseId }))).body).toEqual({ state: "recorded", caseId: a.id });
    const p = (await store.purchases.get(purchaseId))!;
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

describe("the Safari return to the app is gone", () => {
  it("/pay/return with the old app marker is the web's own return: sign-in is asked, nothing is rewritten", async () => {
    const r = await proxy(new NextRequest("https://snap.kindred-ai.dev/pay/return?session_id=cs_test_fake_1&client=app"));
    expect(r.headers.get("x-middleware-rewrite")).toBeNull();
    expect(r.headers.get("location")).toContain("/sign-in");
  });
});

describe("the iPhone app's Apple purchase: starting it (POST /api/v1/apple/purchase)", () => {
  it("a case that owes a scan gets a pending Apple row; its id is the appAccountToken; a second start answers the same row", async () => {
    const { c } = await secondCase();
    const first = await appleStart(c);
    expect(first.productId).toBe(APPLE_FAST_SCAN_PRODUCT);
    expect(first.purchaseId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await store.purchases.get(first.purchaseId)).toMatchObject({ accountId: OWNER, kind: "fast_scan", source: "apple", livemode: false, status: "pending", intendedCaseId: c.id });
    expect((await appleStart(c)).purchaseId).toBe(first.purchaseId);
    expect((await scans()).filter((p) => p.source === "apple")).toHaveLength(1);
  });

  it("the web checkout's refusals: switch off, a case that owes nothing, another account's case, Case review, signed out", async () => {
    const { first, c } = await secondCase();
    expect(await bodyOf(await appleStartRaw(first.id))).toEqual({ status: 409, body: { error: "already_answered" } });
    expect((await appleStartRaw(c.id, "case_review")).status).toBe(400);
    as(OTHER);
    expect((await appleStartRaw(c.id)).status).toBe(404);
    as(null);
    expect((await appleStartRaw(c.id)).status).toBe(401);
    as(OWNER);
    process.env.PAYMENTS_SCAN = "off";
    expect(await bodyOf(await appleStartRaw(c.id))).toEqual({ status: 403, body: { error: "payments_off" } });
    expect((await scans()).filter((p) => p.source === "apple")).toHaveLength(0);
  });

  it("Stripe sessions and Apple starts share the hourly limit", async () => {
    process.env.PAYMENTS_CHECKOUTS_PER_HOUR = "1";
    const { c } = await secondCase();
    await startPaying(c);
    expect(await bodyOf(await appleStartRaw(c.id))).toEqual({ status: 429, body: { error: "too_many_checkouts" } });
  });
});

describe("the iPhone app's Apple purchase: recording the transaction (POST /api/v1/apple/transaction)", () => {
  it("a verified Sandbox transaction marks its row paid once, with Apple's price; the pay screen runs the scan on it", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    const jws = apple.sign({ appAccountToken: purchaseId, transactionId: "2000000777" });
    expect(await appleRecord(jws)).toEqual({ status: 200, body: { state: "recorded", caseId: c.id } });
    expect(await store.purchases.get(purchaseId)).toMatchObject({ status: "paid", amountCents: 99, currency: "usd", appleTransactionId: "2000000777", livemode: false, caseId: c.id });
    expect(await payScreen(c.id)).toMatchObject({ step: "5a", amountCents: 99, next: `/case/${c.id}/scan` });
    expect(await store.purchases.get(purchaseId)).toMatchObject({ caseId: c.id, usedAt: expect.any(String) });
    // the same transaction sent again (a resend after a lost answer) pays once and is answered the same
    expect(await appleRecord(jws)).toEqual({ status: 200, body: { state: "recorded", caseId: c.id } });
    expect((await scans()).filter((p) => p.source === "apple")).toHaveLength(1);
  });

  it("a transaction already recorded for another account is refused, and so is a token that is another account's row", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    const jws = apple.sign({ appAccountToken: purchaseId });
    as(OTHER);
    expect(await appleRecord(jws)).toEqual({ status: 409, body: { error: "other_account" } });
    expect((await store.purchases.get(purchaseId))?.status).toBe("pending");
    as(OWNER);
    expect((await appleRecord(jws)).status).toBe(200);
    as(OTHER);
    expect(await appleRecord(jws)).toEqual({ status: 409, body: { error: "other_account" } });
    expect(await store.purchases.get(purchaseId)).toMatchObject({ accountId: OWNER, status: "paid" });
  });

  it("only what Apple signed counts: unsigned, another product or app, an environment the switch does not take, Xcode's", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    const bad: Array<Partial<AppleTransaction>> = [
      { productId: "dev.kindred.snap.other" },
      { bundleId: "dev.example.other" },
      // PAYMENTS_SCAN=test takes Sandbox only
      { environment: "Production" },
      { environment: "Xcode" },
      { transactionId: "" },
    ];
    expect(await appleRecord("eyJhbGciOiJub25lIn0.e30.")).toEqual({ status: 400, body: { error: "bad_transaction" } });
    for (const t of bad) expect(await appleRecord(apple.sign({ appAccountToken: purchaseId, ...t })), JSON.stringify(t)).toEqual({ status: 400, body: { error: "bad_transaction" } });
    expect((await store.purchases.get(purchaseId))?.status).toBe("pending");
  });

  it("the token must be a pending Apple row of this account: none, unknown or a Stripe row is refused", async () => {
    const { c } = await secondCase();
    const stripeRow = await startPaying(c);
    for (const token of [null, "00000000-0000-4000-8000-000000000000", stripeRow.id]) {
      expect(await appleRecord(apple.sign({ appAccountToken: token })), String(token)).toEqual({ status: 409, body: { error: "unknown_purchase" } });
    }
  });

  it("a transaction Apple already revoked gives nothing; one revoked after it was recorded is refunded", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    expect(await appleRecord(apple.sign({ appAccountToken: purchaseId, revoked: true, transactionId: "2000000801" }))).toEqual({ status: 200, body: { state: "revoked", caseId: c.id } });
    expect((await store.purchases.get(purchaseId))?.status).toBe("pending");
    expect((await appleRecord(apple.sign({ appAccountToken: purchaseId, transactionId: "2000000802" }))).body.state).toBe("recorded");
    expect((await appleRecord(apple.sign({ appAccountToken: purchaseId, transactionId: "2000000802", revoked: true }))).body.state).toBe("revoked");
    expect((await store.purchases.get(purchaseId))?.status).toBe("refunded");
  });

  it("two transactions from one start (two purchases) are both kept: the second gets its own paid row", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    expect((await appleRecord(apple.sign({ appAccountToken: purchaseId }))).status).toBe(200);
    expect((await appleRecord(apple.sign({ appAccountToken: purchaseId }))).status).toBe(200);
    const rows = (await scans()).filter((p) => p.source === "apple");
    expect(rows.map((r) => r.status)).toEqual(["paid", "paid"]);
    expect(new Set(rows.map((r) => r.appleTransactionId)).size).toBe(2);
  });

  it("switch off: 403 and the transaction stays unrecorded (the app keeps it); signed out: 401", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    const jws = apple.sign({ appAccountToken: purchaseId });
    process.env.PAYMENTS_SCAN = "off";
    expect(await appleRecord(jws)).toEqual({ status: 403, body: { error: "payments_off" } });
    process.env.PAYMENTS_SCAN = "test";
    as(null);
    expect((await appleRecord(jws)).status).toBe(401);
    expect((await store.purchases.get(purchaseId))?.status).toBe("pending");
  });

  it("a record cut short after the transaction was attached: sent again, the row is paid and the case runs its scan", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    const jws = apple.sign({ appAccountToken: purchaseId, transactionId: "2000000851" });
    const move = store.purchases.move.bind(store.purchases);
    vi.spyOn(store.purchases, "move").mockImplementationOnce(async () => { throw new Error("server stopped"); });
    await expect(recordAppleTransaction(form({ signedTransaction: jws }), { env: process.env, now: () => Date.parse(T0), store })).rejects.toThrow("server stopped");
    expect(await store.purchases.get(purchaseId)).toMatchObject({ status: "pending", appleTransactionId: "2000000851" });
    vi.mocked(store.purchases.move).mockImplementation(move);
    expect(await appleRecord(jws)).toEqual({ status: 200, body: { state: "recorded", caseId: c.id } });
    expect(await store.purchases.get(purchaseId)).toMatchObject({ status: "paid", amountCents: 99, caseId: c.id });
    expect(await payScreen(c.id)).toMatchObject({ step: "5a", next: `/case/${c.id}/scan` });
  });

  it("a refunded row sent again stays refunded", async () => {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    const jws = apple.sign({ appAccountToken: purchaseId, transactionId: "2000000852" });
    expect((await appleRecord(jws)).status).toBe(200);
    await store.purchases.move(purchaseId, "refunded", { at: T0 });
    expect((await appleRecord(jws)).status).toBe(200);
    expect((await store.purchases.get(purchaseId))?.status).toBe("refunded");
  });
});

describe("Apple purchases and account deletion (deleteAccount, PR 68)", () => {
  it("keeps the account's apple rows without its link, and a transaction sent after the deletion fails nothing and attaches to no account", async () => {
    const { c } = await secondCase();
    const paid = await appleStart(c);
    const paidJws = apple.sign({ appAccountToken: paid.purchaseId, transactionId: "2000000861" });
    expect((await appleRecord(paidJws)).status).toBe(200);
    // started, bought at Apple, not yet sent when the account is deleted
    const other = await newScanCase();
    expect(await runScan(store, other, answers())).toEqual({ ok: false, error: "payment_needed" });
    const open = await appleStart(other);
    const lateJws = apple.sign({ appAccountToken: open.purchaseId, transactionId: "2000000862" });

    await deleteAccount(store, OWNER, { ACCOUNT_FORGET_SECRET: "a-test-secret-not-a-real-one" });
    const kept = [await store.purchases.get(paid.purchaseId), await store.purchases.get(open.purchaseId)];
    expect(kept.map((p) => p?.source)).toEqual(["apple", "apple"]);
    for (const p of kept) {
      expect(p!.accountId).not.toBe(OWNER);
      expect(JSON.stringify(p)).not.toContain(OWNER);
      expect(JSON.stringify(p)).not.toMatch(/@/);
    }
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);

    // the same person signs in again (a new account), and so does someone else: neither gets the deleted account's rows
    for (const who of [OWNER, "kindred:payer-new"]) {
      as(who);
      expect(await appleRecord(lateJws), who).toEqual({ status: 409, body: { error: "other_account" } });
      expect(await appleRecord(paidJws), who).toEqual({ status: 409, body: { error: "other_account" } });
      expect(await store.purchases.forAccount(who)).toEqual([]);
    }
    expect(await store.purchases.get(open.purchaseId)).toMatchObject({ status: "pending" });
    expect((await store.purchases.get(open.purchaseId))?.appleTransactionId).toBeUndefined();
    expect(await store.purchases.get(paid.purchaseId)).toMatchObject({ status: "paid", appleTransactionId: "2000000861" });
  });
});

describe("Apple's environments and the switch (appleMode)", () => {
  const LIVE = { PAYMENTS_SCAN: "live", STORE: "supabase", STRIPE_SECRET_KEY: "sk_live_not_a_real_key", STRIPE_WEBHOOK_SECRET: "whsec_fake", STRIPE_PRICE_FAST_SCAN: "price_fake", APPLE_APP_APPLE_ID: "1234567890" };
  const list = [{ ccn: WA, version: 3 }];
  it("off by default; test takes Sandbox only and never on production; live takes Production, and Sandbox only when asked", () => {
    expect(appleMode({}, list).on).toBe(false);
    expect(appleMode(PAY_TEST, list)).toEqual({ on: true, mode: "test", environments: ["Sandbox"] });
    expect(appleMode({ ...PAY_TEST, VERCEL_ENV: "production" }, list).on).toBe(false);
    expect(appleMode({ ...LIVE, APPLE_APP_APPLE_ID: "" }, list).on).toBe(false);
    expect(appleMode(LIVE, list)).toEqual({ on: true, mode: "live", environments: ["Production"] });
    expect(appleMode({ ...LIVE, APPLE_SANDBOX_ON_LIVE: "on" }, list)).toEqual({ on: true, mode: "live", environments: ["Production", "Sandbox"] });
    expect(appleMode({ ...LIVE, APPLE_SANDBOX_ON_LIVE: "on" }, []).on).toBe(false);
  });

  it("on a live server: Production is real money and claimable as any paid scan; Sandbox is test money, tied to its case, and runs only there", async () => {
    const env = { ...LIVE, APPLE_SANDBOX_ON_LIVE: "on" };
    const deps = { env, now: () => Date.parse(T0), store };
    const [one, two, three] = [await newScanCase(), await newScanCase(), await newScanCase()];
    const pending = async (c: Case) => {
      const row: Purchase = { id: crypto.randomUUID(), accountId: OWNER, kind: "fast_scan", source: "apple", livemode: true, status: "pending", intendedCaseId: c.id, createdAt: T0 };
      await store.purchases.insertOnce(row);
      return row.id;
    };
    const record = (token: string, environment: string) => recordAppleTransaction(form({ signedTransaction: apple.sign({ appAccountToken: token, environment }) }), deps);
    const sandbox = await pending(one);
    expect((await record(sandbox, "Sandbox")).status).toBe(200);
    expect(await store.purchases.get(sandbox)).toMatchObject({ status: "paid", livemode: false, caseId: one.id });
    // the reviewer's case runs on it in live mode; no other case can take it
    expect(await peekScan(store.purchases, OWNER, one.id, true)).toBe("paid_unused");
    expect(await peekScan(store.purchases, OWNER, two.id, true)).toBe("free_first");
    const got = await claimScanFor(store.purchases, OWNER, one.id, true, T0);
    expect(got).toMatchObject({ ok: true, scan: { id: sandbox } });
    const real = await pending(three);
    expect((await record(real, "Production")).status).toBe(200);
    expect(await store.purchases.get(real)).toMatchObject({ status: "paid", livemode: true });
    expect((await store.purchases.get(real))?.caseId).toBeUndefined();
    // a Sandbox record whose hold was cut short: sent again, it is held to its case and runs there on live
    const four = await newScanCase();
    const cut = await pending(four);
    const hold = store.purchases.holdScan.bind(store.purchases);
    vi.spyOn(store.purchases, "holdScan").mockImplementationOnce(async () => { throw new Error("server stopped"); });
    const cutJws = apple.sign({ appAccountToken: cut, environment: "Sandbox", transactionId: "2000000853" });
    await expect(recordAppleTransaction(form({ signedTransaction: cutJws }), deps)).rejects.toThrow("server stopped");
    expect((await store.purchases.get(cut))?.caseId).toBeUndefined();
    expect(await peekScan(store.purchases, OWNER, four.id, true)).not.toBe("paid_unused");
    vi.mocked(store.purchases.holdScan).mockImplementation(hold);
    expect((await recordAppleTransaction(form({ signedTransaction: cutJws }), deps)).status).toBe(200);
    expect(await store.purchases.get(cut)).toMatchObject({ status: "paid", livemode: false, caseId: four.id });
    expect(await peekScan(store.purchases, OWNER, four.id, true)).toBe("paid_unused");
    // without APPLE_SANDBOX_ON_LIVE a Sandbox transaction is refused on a live server
    const other = await pending(two);
    expect((await recordAppleTransaction(form({ signedTransaction: apple.sign({ appAccountToken: other }) }), { ...deps, env: LIVE })).status).toBe(400);
  });
});

describe("App Store Server Notifications (POST /api/v1/apple/notifications)", () => {
  async function paidRow(transactionId: string) {
    const { c } = await secondCase();
    const { purchaseId } = await appleStart(c);
    expect((await appleRecord(apple.sign({ appAccountToken: purchaseId, transactionId }))).status).toBe(200);
    return purchaseId;
  }

  it("a refund moves the row to refunded (Stripe's refund move); the same notice again is seen and changes nothing", async () => {
    const id = await paidRow("2000000901");
    const payload = apple.signNotice({ id: "n-1", type: "REFUND", signedTransaction: apple.sign({ transactionId: "2000000901", revoked: true }) });
    expect(await appleNotice(payload)).toEqual({ status: 200, body: { received: true, result: "moved" } });
    expect((await store.purchases.get(id))?.status).toBe("refunded");
    expect(await appleNotice(payload)).toEqual({ status: 200, body: { received: true, result: "seen" } });
  });

  it("a revocation makes the same move", async () => {
    const id = await paidRow("2000000902");
    expect((await appleNotice(apple.signNotice({ type: "REVOKE", signedTransaction: apple.sign({ transactionId: "2000000902" }) }))).status).toBe(200);
    expect((await store.purchases.get(id))?.status).toBe("refunded");
  });

  it("an unknown type answers 200 and changes nothing; no row yet answers 409 so Apple sends it again; a bad signature 400", async () => {
    const id = await paidRow("2000000903");
    for (const type of ["TEST", "CONSUMPTION_REQUEST", "REFUND_DECLINED", "SOMETHING_NEW"]) {
      expect(await appleNotice(apple.signNotice({ type, signedTransaction: apple.sign({ transactionId: "2000000903" }) })), type).toEqual({ status: 200, body: { received: true, result: "ignored" } });
    }
    expect((await store.purchases.get(id))?.status).toBe("paid");
    const early = apple.signNotice({ id: "n-early", type: "REFUND", signedTransaction: apple.sign({ transactionId: "2000000999" }) });
    expect(await appleNotice(early)).toEqual({ status: 409, body: { error: "no_purchase" } });
    expect(await store.purchases.noticeSeen("n-early")).toBe(false);
    expect(await appleNotice("not-signed")).toEqual({ status: 400, body: { error: "bad_signature" } });
    expect((await appleNoticePost(new NextRequest(BASE + "/api/v1/apple/notifications", { method: "POST", body: "{" }))).status).toBe(400);
  });

  it("Apple's library refuses forged data offline: an unsigned Xcode transaction, and a Sandbox one with no certificate chain", async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const forged = (environment: string) =>
      `${b64({ alg: "ES256" })}.${b64({ transactionId: "1", productId: APPLE_FAST_SCAN_PRODUCT, bundleId: APPLE_BUNDLE_ID, environment, signedDate: Date.parse(T0), type: "Consumable" })}.c2ln`;
    const real = new AppStoreVerifier(undefined);
    // Xcode data is never signed; Snap never builds an Xcode verifier, so it is tried as Sandbox and refused
    await expect(real.transaction(forged("Xcode"), ["Sandbox"])).rejects.toBeInstanceOf(BadAppleSignature);
    await expect(real.transaction(forged("Sandbox"), ["Sandbox"])).rejects.toBeInstanceOf(BadAppleSignature);
    // Production with no app id is not tried at all
    await expect(real.transaction(forged("Production"), ["Production"])).rejects.toBeInstanceOf(BadAppleSignature);
  });

  it("with Production and Sandbox both tried, a Sandbox notice (no appAppleId) is not stopped by the Production check; another app's is refused", async () => {
    const notice = { notificationUUID: "n-sb", notificationType: "REFUND", data: { signedTransactionInfo: "tx" } };
    const appId = () => { throw new VerificationException(VerificationStatus.INVALID_APP_IDENTIFIER); };
    // the library compares the app before the environment; a Production verifier also compares appAppleId
    const sandboxNotice = new AppStoreVerifier(1234567890, (env) => ({
      verifyAndDecodeNotification: async () => (env === "Production" ? appId() : notice),
      verifyAndDecodeTransaction: async () => appId(),
    }) as never);
    expect(await sandboxNotice.notification("signed", ["Production", "Sandbox"])).toMatchObject({ id: "n-sb", type: "REFUND", signedTransaction: "tx" });
    const otherApp = new AppStoreVerifier(1234567890, () => ({ verifyAndDecodeNotification: async () => appId(), verifyAndDecodeTransaction: async () => appId() }) as never);
    await expect(otherApp.notification("signed", ["Production", "Sandbox"])).rejects.toBeInstanceOf(BadAppleSignature);
    await expect(otherApp.transaction("signed", ["Production", "Sandbox"])).rejects.toBeInstanceOf(BadAppleSignature);
  });

  it("Apple Root CA - G3 is the certificate Apple publishes (SHA-256 fingerprint)", async () => {
    const { createHash } = await import("node:crypto");
    expect(createHash("sha256").update(Buffer.from(APPLE_ROOT_CA_G3, "base64")).digest("hex").toUpperCase()).toBe("63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179");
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

describe("after a payment, a scan that cannot answer says W21, not \u201cNothing was charged.\u201d (runScan)", () => {
  const W21 = "cant.afterPayment";
  const NOTHING = "cant.nothingCharged";
  /** A later case paid for (the webhook's move, or Apple's recorded transaction), its scan not run yet. */
  async function paid(source: "stripe" | "apple" = "stripe"): Promise<{ c: Case; p: Purchase }> {
    const { c } = await secondCase();
    let id: string;
    if (source === "stripe") {
      const p = await startPaying(c);
      await markPaid(store.purchases, fake.pay(p.stripeCheckoutSessionId!, 99), T0);
      id = p.id;
    } else {
      id = (await appleStart(c)).purchaseId;
      expect((await appleRecord(apple.sign({ appAccountToken: id }))).body).toEqual({ state: "recorded", caseId: c.id });
    }
    const p = (await store.purchases.get(id))!;
    expect([p.status, p.usedAt]).toEqual(["paid", undefined]);
    return { c: (await store.cases.get(c.id))!, p };
  }
  async function foot(c: Case) {
    const r = await runScan(store, c, answers());
    if (!r.ok) throw new Error(r.error);
    return r.stored.answer;
  }
  const noIncomeRules = () => {
    const none = sheet() as { body: { eligibility: unknown; programs?: unknown } };
    none.body.eligibility = {};
    delete none.body.programs;
    return none;
  };
  const unreadable = () => {
    const s = sheet() as { body: { eligibility: Record<string, unknown> } };
    s.body.eligibility.discount_tiers = { value: "not a list" };
    return s;
  };

  it("paid with Stripe, then Waive cannot be reached: W21, and the scan is back on the account, unused", async () => {
    const { c, p } = await paid();
    serveWaive({ [WA]: "unreachable" });
    expect(await foot(c)).toMatchObject({ key: "unreachable", footKey: W21, usesScan: false });
    const back = (await store.purchases.get(p.id))!;
    expect([back.status, back.caseId, back.usedAt]).toEqual(["paid", undefined, undefined]);
    expect(await beforeRun(store, (await store.cases.get(c.id))!)).toBe("paid_unused");
  });

  it("the same after a version change, a sheet the rules cannot read, and a policy with no income rules", async () => {
    for (const [answer, key, reason] of [[syntheticSheet(WA, 4, "WA"), "cant", "version_mismatch"], [unreadable(), "unreachable", "sheet_unreadable"], [noIncomeRules(), "cant", "no_income_rules"]] as const) {
      const { c, p } = await paid();
      serveWaive({ [WA]: "body" in answer ? answer : { body: answer } });
      const r = await runScan(store, c, answers());
      expect(r.ok && [r.stored.reason, r.stored.answer.key, r.stored.answer.footKey]).toEqual([reason, key, W21]);
      expect((await store.purchases.get(p.id))?.usedAt).toBeUndefined();
      serveWaive({ [WA]: sheet() });
    }
  });

  it("paid with Apple: W21 too", async () => {
    const { c, p } = await paid("apple");
    expect(p.source).toBe("apple");
    serveWaive({ [WA]: "unreachable" });
    expect((await foot(c)).footKey).toBe(W21);
  });

  it("the free scan, payments off, and a re-run of a used paid scan keep \u201cNothing was charged.\u201d", async () => {
    // the free scan (the case is made while Waive answers: the picker reads the hospital too)
    const first = await newScanCase();
    serveWaive({ [WA]: "unreachable" });
    expect((await foot(first)).footKey).toBe(NOTHING);
    // a re-run on a case whose paid scan is used
    serveWaive({ [WA]: sheet() });
    const { c, p } = await paid();
    expect((await foot(c)).usesScan).toBe(true);
    expect((await store.purchases.get(p.id))?.usedAt).toEqual(expect.any(String));
    serveWaive({ [WA]: "unreachable" });
    expect((await foot((await store.cases.get(c.id))!)).footKey).toBe(NOTHING);
    // payments off: nothing is claimed
    serveWaive({ [WA]: sheet() });
    const off = await newScanCase();
    process.env.PAYMENTS_SCAN = "off";
    serveWaive({ [WA]: "unreachable" });
    expect((await foot(off)).footKey).toBe(NOTHING);
  });

  it("Waive answers again: the same paid scan is used, nothing more is asked, and the answer has no W21", async () => {
    const { c, p } = await paid();
    serveWaive({ [WA]: "unreachable" });
    expect((await foot(c)).footKey).toBe(W21);
    serveWaive({ [WA]: sheet() });
    const rows = (await scans()).length;
    const again = await foot((await store.cases.get(c.id))!);
    expect(again).toMatchObject({ usesScan: true, footKey: null });
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", caseId: c.id, usedAt: expect.any(String) });
    expect((await scans()).length).toBe(rows);
    expect(fake.requests.length).toBe(1);
  });
});
