import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as checkoutPost } from "@/app/api/v1/checkout/route";
import { POST as webhookPost } from "@/app/api/v1/stripe/webhook/route";
import { FakePayments, StripePayments } from "@/lib/adapters/payments";
import type { StripeLike } from "@/lib/adapters/payments/stripe";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { FakeWaive, syntheticSheet } from "@/lib/adapters/waive";
import { loadCaseFixture } from "@/lib/fixtures";
import { checkoutParams, markPaid, stripeWebhook } from "@/lib/server/payments";
import { paymentMode } from "@/lib/server/paymentSwitch";
import type { Purchase } from "@/lib/types";

/**
 * Snap payments, step 1: the switches, POST /api/v1/checkout and POST /api/v1/stripe/webhook, with FakePayments in place
 * of Stripe (no key, no network). Webhook bodies are signed with the fake's secret and checked by Stripe's own code.
 */

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ host: "snap.kindred-ai.dev" }),
}));
const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null }));
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => session.viewer }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// The cleared list ships empty; checkout here reads this test's list (a fictional hospital number). sheetGate is not changed.
const cleared = vi.hoisted(() => ({ list: [] as Array<{ ccn: string; version: number }> }));
vi.mock("@/lib/cleared", async (original) => {
  const real = await original<typeof import("@/lib/cleared")>();
  return { ...real, get CLEARED() { return cleared.list; } };
});
/** A fictional hospital number for the synthetic sheet; no real hospital or policy. */
const SCAN_CCN = "990001";

const OWNER = "kindred:payer-a";
const OTHER = "kindred:payer-b";
const BASE = "http://localhost:3000";
const T0 = "2026-12-11T01:00:00.000Z";
const SCAN_PRICE = "price_test_scan";
const CASE_PRICE = "price_test_case";
const ENV = {
  PAYMENTS_SCAN: "test", PAYMENTS_CASE: "test", STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: "whsec_fake_for_tests",
  STRIPE_PRICE_FAST_SCAN: SCAN_PRICE, STRIPE_PRICE_CASE_REVIEW: CASE_PRICE,
};
const SWITCH_KEYS = [...Object.keys(ENV), "VERCEL_ENV", "STORE", "PAYMENTS_CHECKOUTS_PER_HOUR", "FAST_SCAN"];

let store: Store;
let fake: FakePayments;
const as = (id: string | null) => void (session.viewer = id ? { id, role: "helper" } : null);
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const checkout = (fields: Record<string, string>) => checkoutPost(new NextRequest(BASE + "/api/v1/checkout", { method: "POST", body: form(fields) }));
const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });
const deliver = (event: object) => {
  const { body, signature } = fake.sign(event);
  return webhookPost(new NextRequest(BASE + "/api/v1/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": signature } }));
};
// the free rows seeded below are not part of what a test writes
const rows = async () => (await store.purchases.all()).filter((r) => r.source !== "free");

beforeEach(async () => {
  for (const k of SWITCH_KEYS) delete process.env[k];
  Object.assign(process.env, ENV, { STAFF_BYPASS: "0", DEMO_CONTROLS: "0", FAST_SCAN: "on" });
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  fake = new FakePayments();
  globalThis.__snapPayments = fake;
  const fx = loadCaseFixture("main");
  // case-a is a Fast Scan case with its answers kept, at a cleared hospital Waive serves, so a Fast Scan checkout may
  // start on it (and on its copies); each account's free scan is already used, so a scan is paid for
  await store.cases.put({
    ...fx.case, id: "case-a", code: "SNAP-PAYAAA", ownerId: OWNER, consent: null, steps: [], state: "created", hospitalCcn: SCAN_CCN,
    income: { annualCents: 3_756_000, householdSize: 1, source: "typed", homeState: "WA", insurance: "no", programs: [] },
    eligibility: { fplPercent: null, status: "unknown", discountPercent: null, quote: null, sourceUrl: null, hospitalCcn: SCAN_CCN, basis: "waive" },
  });
  for (const who of [OWNER, OTHER]) await store.purchases.insertOnce({ id: `free-${who}`, accountId: who, kind: "fast_scan", source: "free", livemode: false, status: "paid", amountCents: 0, caseId: `used-${who}`, usedAt: T0, createdAt: T0 });
  cleared.list = [{ ccn: SCAN_CCN, version: 3 }];
  const sheet = syntheticSheet(SCAN_CCN, 3, "WA") as Record<string, unknown>;
  sheet.eligibility = { free_care_max_fpl: { value: "200", quote: "Free care up to 200%." } };
  (globalThis as { __snapWaive?: unknown }).__snapWaive = new FakeWaive({ [SCAN_CCN]: { body: sheet } });
  as(OWNER);
});
afterEach(() => {
  for (const k of SWITCH_KEYS) delete process.env[k];
  globalThis.__snapPayments = undefined;
  delete (globalThis as { __snapWaive?: unknown }).__snapWaive;
});

describe("switches (criteria 11 and 13)", () => {
  it("criterion 13: test is refused on the production deployment and without a test key", () => {
    expect(paymentMode("fast_scan", ENV)).toEqual({ on: true, mode: "test", priceId: SCAN_PRICE });
    expect(paymentMode("fast_scan", { ...ENV, VERCEL_ENV: "production" })).toMatchObject({ on: false, reason: "test mode is refused on the production deployment" });
    expect(paymentMode("fast_scan", { ...ENV, VERCEL_ENV: "preview" }).on).toBe(true);
    expect(paymentMode("fast_scan", { ...ENV, STRIPE_SECRET_KEY: undefined })).toMatchObject({ on: false, reason: "test mode needs a Stripe test key" });
    expect(paymentMode("case_review", { ...ENV, STRIPE_SECRET_KEY: "sk_live_x" })).toMatchObject({ on: false, reason: "test mode needs a Stripe test key" });
    expect(paymentMode("fast_scan", { ...ENV, STRIPE_WEBHOOK_SECRET: undefined }).on).toBe(false);
    expect(paymentMode("fast_scan", { ...ENV, STRIPE_PRICE_FAST_SCAN: undefined }).on).toBe(false);
    expect(paymentMode("fast_scan", { ...ENV, PAYMENTS_SCAN: "on" })).toMatchObject({ on: false });
  });

  it("criterion 13: live is refused without Supabase, without live keys and while the cleared list is empty", () => {
    cleared.list = [];
    const live = { ...ENV, PAYMENTS_SCAN: "live", PAYMENTS_CASE: "live", STRIPE_SECRET_KEY: "sk_live_x", STORE: "supabase" };
    // the cleared list (src/lib/cleared.ts) ships empty: live is always refused until the owner clears a sheet
    expect(paymentMode("fast_scan", live)).toMatchObject({ on: false, reason: "live mode needs a cleared hospital" });
    expect(paymentMode("case_review", live)).toMatchObject({ on: false, reason: "live mode needs a cleared hospital" });
    expect(paymentMode("fast_scan", { ...live, STORE: "memory" }, [{ ccn: "000000", version: 1 }])).toMatchObject({ on: false, reason: "live mode needs STORE=supabase" });
    expect(paymentMode("fast_scan", { ...live, STRIPE_SECRET_KEY: "sk_test_x" }, [{ ccn: "000000", version: 1 }])).toMatchObject({ on: false, reason: "live mode needs a Stripe live key" });
    expect(paymentMode("fast_scan", live, [{ ccn: "000000", version: 1 }])).toMatchObject({ on: true, mode: "live" });
  });

  it("criterion 11: with both switches off (or unset), no checkout is created and nothing is charged", async () => {
    for (const off of [{ PAYMENTS_SCAN: "off", PAYMENTS_CASE: "off" }, { PAYMENTS_SCAN: undefined, PAYMENTS_CASE: undefined }]) {
      for (const [k, v] of Object.entries(off)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      for (const kind of ["fast_scan", "case_review"]) expect(await bodyOf(await checkout({ kind, caseId: "case-a" }))).toEqual({ status: 403, body: { error: "payments_off" } });
    }
    expect(fake.requests).toEqual([]);
    expect(await rows()).toEqual([]);
  });
});

describe("POST /api/v1/checkout", () => {
  it("signed out: 401; another account's case, a practice case or the showcase: 404; nothing is written", async () => {
    as(null);
    expect((await checkout({ kind: "fast_scan", caseId: "case-a" })).status).toBe(401);
    as(OTHER);
    expect((await checkout({ kind: "fast_scan", caseId: "case-a" })).status).toBe(404);
    as(OWNER);
    expect((await checkout({ kind: "fast_scan", caseId: "demo" })).status).toBe(404);
    expect((await checkout({ kind: "fast_scan", caseId: "nope" })).status).toBe(404);
    expect((await checkout({ kind: "gift", caseId: "case-a" })).status).toBe(400);
    expect(fake.requests).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("writes the pending row, creates the session and answers its address", async () => {
    const { status, body } = await bodyOf(await checkout({ kind: "case_review", caseId: "case-a" }));
    expect(status).toBe(200);
    expect(body.url).toBe("https://checkout.invalid/cs_test_fake_1");
    const [p] = await rows();
    expect(p).toMatchObject({ accountId: OWNER, kind: "case_review", source: "stripe", status: "pending", livemode: false, intendedCaseId: "case-a", stripeCheckoutSessionId: "cs_test_fake_1" });
    expect(p.caseId).toBeUndefined();
    expect(fake.requests[0].client_reference_id).toBe(p.id);
  });

  it("reuses an open session for the same case and kind", async () => {
    const first = await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-a" }));
    const again = await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-a" }));
    expect(again).toEqual(first);
    expect(fake.requests).toHaveLength(1);
    expect(await rows()).toHaveLength(1);
  });

  it("criterion 3: a case with a paid Case review cannot be paid for again; refused before Stripe is called", async () => {
    await checkout({ kind: "case_review", caseId: "case-a" });
    const [p] = await rows();
    await markPaid(store.purchases, fake.pay(p.stripeCheckoutSessionId!, 4999), T0);
    fake.requests.length = 0;
    expect(await bodyOf(await checkout({ kind: "case_review", caseId: "case-a" }))).toEqual({ status: 409, body: { error: "already_paid" } });
    expect(fake.requests).toEqual([]);
    expect(await rows()).toHaveLength(1);
  });

  it("criterion 18: more than the allowed open checkouts per account in an hour is refused (default 5, a setting)", async () => {
    for (let i = 0; i < 5; i++) {
      await store.cases.put({ ...(await store.cases.get("case-a"))!, id: `case-r${i}`, code: `SNAP-RATE0${i}` });
      expect((await checkout({ kind: "fast_scan", caseId: `case-r${i}` })).status).toBe(200);
    }
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-a" }))).toEqual({ status: 429, body: { error: "too_many_checkouts" } });
    expect(fake.requests).toHaveLength(5);
    // another account is not held back by this one
    await store.cases.put({ ...(await store.cases.get("case-a"))!, id: "case-b", code: "SNAP-PAYBBB", ownerId: OTHER });
    as(OTHER);
    expect((await checkout({ kind: "fast_scan", caseId: "case-b" })).status).toBe(200);
    // the limit is a setting
    as(OWNER);
    process.env.PAYMENTS_CHECKOUTS_PER_HOUR = "8";
    expect((await checkout({ kind: "fast_scan", caseId: "case-a" })).status).toBe(200);
  });

  it("A2: checkout reads only the current mode's rows: a live paid Case review or live sessions do not count in test mode", async () => {
    const live = (over: Partial<Purchase>): Purchase => ({ id: `p-live-${Math.random().toString(36).slice(2)}`, accountId: OWNER, kind: "case_review", source: "stripe", livemode: true, status: "paid", createdAt: new Date().toISOString(), ...over });
    await store.purchases.insertOnce(live({ caseId: "case-a", intendedCaseId: "case-a", amountCents: 4999 }));
    for (let i = 0; i < 5; i++) await store.purchases.insertOnce(live({ kind: "fast_scan", status: "pending", intendedCaseId: "case-a", stripeCheckoutSessionId: `cs_live_${i}`, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }));
    // not already_paid (the paid review is live), not too_many_checkouts (the five sessions are live), and no live session reused
    expect((await checkout({ kind: "case_review", caseId: "case-a" })).status).toBe(200);
    expect((await checkout({ kind: "fast_scan", caseId: "case-a" })).status).toBe(200);
    expect(fake.requests).toHaveLength(2);
    // the same rows in test mode do count: criterion 3 and criterion 18 above
  });

  it("known gap: a test Case review paid on a case that holds a live paid one becomes duplicate_paid (purchases_one_case_review is per case, not per mode)", async () => {
    await store.purchases.insertOnce({ id: "p-live-review", accountId: OWNER, kind: "case_review", source: "stripe", livemode: true, status: "paid", intendedCaseId: "case-a", caseId: "case-a", amountCents: 4999, createdAt: T0 });
    expect((await checkout({ kind: "case_review", caseId: "case-a" })).status).toBe(200);
    const [test] = (await rows()).filter((p) => !p.livemode);
    expect(await markPaid(store.purchases, fake.pay(test.stripeCheckoutSessionId!, 4999), T0)).toBe("duplicate_paid");
    expect(await store.purchases.get(test.id)).toMatchObject({ status: "duplicate_paid", livemode: false });
    expect((await store.purchases.get(test.id))?.caseId).toBeUndefined();
  });

  it("criterion 18: a try Stripe refused (502, no session) uses up none of the hour's checkouts; a session Stripe made does", async () => {
    process.env.PAYMENTS_CHECKOUTS_PER_HOUR = "2";
    for (let i = 0; i < 3; i++) {
      await store.cases.put({ ...(await store.cases.get("case-a"))!, id: `case-f${i}`, code: `SNAP-FAIL0${i}` });
      fake.failNext = true;
      expect((await checkout({ kind: "fast_scan", caseId: `case-f${i}` })).status).toBe(502);
    }
    expect((await rows()).map((p) => [p.status, p.stripeCheckoutSessionId ?? null])).toEqual([["expired", null], ["expired", null], ["expired", null]]);
    // three refused tries, and both of the hour's two places are still free
    for (let i = 0; i < 2; i++) {
      await store.cases.put({ ...(await store.cases.get("case-a"))!, id: `case-s${i}`, code: `SNAP-SESS0${i}` });
      expect((await checkout({ kind: "fast_scan", caseId: `case-s${i}` })).status).toBe(200);
    }
    // the two sessions Stripe made fill them
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-a" }))).toEqual({ status: 429, body: { error: "too_many_checkouts" } });
    expect(fake.requests).toHaveLength(5);
  });

  it("an open session Stripe cannot show right now is not reused; a new one is made", async () => {
    await checkout({ kind: "fast_scan", caseId: "case-a" });
    fake.getSession = async () => { throw new Error("fake Stripe unreachable"); };
    expect((await checkout({ kind: "fast_scan", caseId: "case-a" })).status).toBe(200);
    expect(fake.requests).toHaveLength(2);
  });

  it("Stripe unreachable: 502, and the pending row is expired so it grants nothing", async () => {
    fake.failNext = true;
    expect(await bodyOf(await checkout({ kind: "fast_scan", caseId: "case-a" }))).toEqual({ status: 502, body: { error: "stripe_unavailable" } });
    expect((await rows()).map((p) => p.status)).toEqual(["expired"]);
  });
});

describe("criteria 10 and 17: the session request", () => {
  const purchaseId = "8a1f0c2e-0000-4000-8000-000000000001";
  const nowMs = Date.parse(T0);
  const base = {
    mode: "payment",
    line_items: [{ price: SCAN_PRICE, quantity: 1 }],
    allowed_payment_method_types: ["card"],
    client_reference_id: purchaseId,
    metadata: { purchase_id: purchaseId },
    payment_intent_data: { metadata: { purchase_id: purchaseId }, statement_descriptor_suffix: "SCAN" },
    expires_at: nowMs / 1000 + 31 * 60,
    consent_collection: { terms_of_service: "required" },
    success_url: "https://snap.kindred-ai.dev/pay/return?session_id={CHECKOUT_SESSION_ID}",
    cancel_url: `https://snap.kindred-ai.dev/pay/return?purchase=${purchaseId}`,
  };

  it("criterion 10: a Fast Scan session has exactly the listed keys and values, nested keys included", () => {
    expect(checkoutParams({ purchaseId, kind: "fast_scan", priceId: SCAN_PRICE, origin: "https://snap.kindred-ai.dev", nowMs })).toStrictEqual(base);
  });

  it("criterion 10: a Case review session adds only allow_promotion_codes and its own price and suffix", () => {
    expect(checkoutParams({ purchaseId, kind: "case_review", priceId: CASE_PRICE, origin: "https://snap.kindred-ai.dev", nowMs })).toStrictEqual({
      ...base, line_items: [{ price: CASE_PRICE, quantity: 1 }], payment_intent_data: { ...base.payment_intent_data, statement_descriptor_suffix: "CASE" }, allow_promotion_codes: true,
    });
  });

  it("criterion 10: the checkout route sends that exact request, with no email, name, hospital, bill, income, answer or case id", async () => {
    await checkout({ kind: "case_review", caseId: "case-a" });
    const [p] = await rows();
    const sent = fake.requests[0];
    expect(sent).toStrictEqual(checkoutParams({ purchaseId: p.id, kind: "case_review", priceId: CASE_PRICE, origin: BASE, nowMs: (sent.expires_at! - 31 * 60) * 1000 }));
    const c = (await store.cases.get("case-a"))!;
    const text = JSON.stringify(sent);
    for (const secret of [OWNER, "case-a", c.code, c.patientName, c.hospitalName, "@"]) expect(text).not.toContain(secret);
  });

  it("criterion 10: StripePayments passes the request to Stripe unchanged", async () => {
    const seen: unknown[] = [];
    const client: StripeLike = {
      checkout: {
        sessions: {
          create: async (params) => {
            seen.push(params);
            return { id: "cs_test_x", url: "https://checkout.invalid/x", status: "open", payment_status: "unpaid", client_reference_id: purchaseId, expires_at: base.expires_at, livemode: false } as never;
          },
          retrieve: async () => { throw new Error("not used"); },
        },
      },
    };
    const params = checkoutParams({ purchaseId, kind: "fast_scan", priceId: SCAN_PRICE, origin: "https://snap.kindred-ai.dev", nowMs });
    await new StripePayments(client, "whsec_x").createSession(params);
    expect(seen).toStrictEqual([base]);
  });

  it("criterion 17: Stripe's agree box is required on every session (the terms it links are a Stripe account setting)", () => {
    for (const kind of ["fast_scan", "case_review"] as const) {
      expect(checkoutParams({ purchaseId, kind, priceId: SCAN_PRICE, origin: BASE, nowMs }).consent_collection).toEqual({ terms_of_service: "required" });
    }
  });
});

describe("POST /api/v1/stripe/webhook", () => {
  let p: Purchase;
  let n = 0;
  const event = (type: string, object: object, id = `evt_test_${++n}`) => ({ id, object: "event", type, livemode: false, created: 1765414800, data: { object } });
  const completed = (amount: number, pi = "pi_test_1") => ({ object: "checkout.session", id: p.stripeCheckoutSessionId, client_reference_id: p.id, payment_status: "paid", status: "complete", amount_total: amount, currency: "usd", payment_intent: pi, expires_at: 1765416660, livemode: false, url: null });
  const charge = (over: object = {}) => ({ object: "charge", id: "ch_test_1", payment_intent: "pi_test_1", amount: 99, amount_refunded: 99, refunded: true, currency: "usd", ...over });

  beforeEach(async () => {
    await checkout({ kind: "fast_scan", caseId: "case-a" });
    [p] = await rows();
  });

  it("criterion 12: a bad signature gets 400 and writes nothing", async () => {
    const body = JSON.stringify(event("checkout.session.completed", completed(99), "evt_bad"));
    for (const signature of ["t=1,v1=deadbeef", ""]) {
      const r = await webhookPost(new NextRequest(BASE + "/api/v1/stripe/webhook", { method: "POST", body, headers: signature ? { "stripe-signature": signature } : {} }));
      expect(await bodyOf(r)).toEqual({ status: 400, body: { error: "bad_signature" } });
    }
    const other = new FakePayments("whsec_someone_else").sign(event("checkout.session.completed", completed(99), "evt_bad"));
    const r = await webhookPost(new NextRequest(BASE + "/api/v1/stripe/webhook", { method: "POST", body: other.body, headers: { "stripe-signature": other.signature } }));
    expect(r.status).toBe(400);
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
    // the event id was not recorded: the same event, properly signed, still makes its move
    expect(await bodyOf(await deliver(event("checkout.session.completed", completed(99), "evt_bad")))).toEqual({ status: 200, body: { received: true, result: "moved" } });
  });

  it("criterion 12: with no Stripe settings at all (production today), any delivery gets 400 and writes nothing", async () => {
    globalThis.__snapPayments = undefined;
    for (const k of SWITCH_KEYS) delete process.env[k];
    const { body, signature } = fake.sign(event("checkout.session.completed", completed(99)));
    const r = await webhookPost(new NextRequest(BASE + "/api/v1/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": signature } }));
    expect(await bodyOf(r)).toEqual({ status: 400, body: { error: "bad_signature" } });
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
  });

  it("criterion 12: with only the webhook secret set (no adapter, no key), a good signature is accepted", async () => {
    globalThis.__snapPayments = undefined;
    process.env.STRIPE_SECRET_KEY = "";
    expect(await bodyOf(await deliver(event("checkout.session.completed", completed(99))))).toEqual({ status: 200, body: { received: true, result: "moved" } });
  });

  it("checkout.session.completed marks the purchase paid with Stripe's amount, currency and payment intent", async () => {
    expect((await deliver(event("checkout.session.completed", completed(99)))).status).toBe(200);
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", amountCents: 99, currency: "usd", stripePaymentIntentId: "pi_test_1" });
  });

  it("async_payment_succeeded also marks it paid; checkout.session.expired expires a pending one", async () => {
    expect((await deliver(event("checkout.session.async_payment_succeeded", completed(99)))).status).toBe(200);
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
    await store.cases.put({ ...(await store.cases.get("case-a"))!, id: "case-x", code: "SNAP-PAYXXX" });
    // the paid scan above is unused, so a second Fast Scan checkout is refused (not_needed); a Case review still starts
    await checkout({ kind: "case_review", caseId: "case-x" });
    const q = (await rows()).find((r) => r.intendedCaseId === "case-x")!;
    expect((await deliver(event("checkout.session.expired", { object: "checkout.session", id: q.stripeCheckoutSessionId, client_reference_id: q.id, payment_status: "unpaid", status: "expired", expires_at: 1765416660, livemode: false }))).status).toBe(200);
    expect((await store.purchases.get(q.id))?.status).toBe("expired");
  });

  it("criterion 9: a full refund marks it refunded; a partial refund is noted and changes no status", async () => {
    await deliver(event("checkout.session.completed", completed(99)));
    expect((await deliver(event("charge.refunded", charge({ amount_refunded: 50, refunded: false })))).status).toBe(200);
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", refundNote: "50 of 99 usd refunded" });
    expect((await deliver(event("charge.refunded", charge()))).status).toBe(200);
    expect((await store.purchases.get(p.id))?.status).toBe("refunded");
  });

  it("criterion 9: a dispute marks it disputed; won goes back to paid; lost stays disputed", async () => {
    await deliver(event("checkout.session.completed", completed(99)));
    const dispute = (status: string) => ({ object: "dispute", id: "dp_test_1", payment_intent: "pi_test_1", charge: "ch_test_1", status });
    await deliver(event("charge.dispute.created", dispute("needs_response")));
    expect((await store.purchases.get(p.id))?.status).toBe("disputed");
    await deliver(event("charge.dispute.closed", dispute("won")));
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
    await deliver(event("charge.dispute.created", dispute("needs_response")));
    await deliver(event("charge.dispute.closed", dispute("lost")));
    expect((await store.purchases.get(p.id))?.status).toBe("disputed");
    // an inquiry (no chargeback) that closes goes back to paid
    await store.purchases.move(p.id, "dispute_won", { at: T0 });
    await deliver(event("charge.dispute.created", dispute("warning_needs_response")));
    await deliver(event("charge.dispute.closed", dispute("warning_closed")));
    expect((await store.purchases.get(p.id))?.status).toBe("paid");
  });

  it("criterion 9: a fraud warning only records its time; nothing is refunded", async () => {
    await deliver(event("checkout.session.completed", completed(99)));
    await deliver(event("radar.early_fraud_warning.created", { object: "radar.early_fraud_warning", id: "issfr_test_1", charge: "ch_test_1", payment_intent: "pi_test_1", fraud_type: "made_with_stolen_card" }));
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", fraudWarningAt: expect.any(String) });
  });

  it("criterion 9: an event with no allowed move is recorded, answered 200 and changes nothing", async () => {
    // a refund for a purchase still pending is not an allowed move
    const before = await store.purchases.get(p.id);
    await store.purchases.move(p.id, "paid", { at: T0, paymentIntentId: "pi_test_1" });
    await store.purchases.move(p.id, "refunded", { at: T0 });
    const late = event("charge.dispute.created", { object: "dispute", id: "dp_test_2", payment_intent: "pi_test_1", status: "needs_response" });
    expect(await bodyOf(await deliver(late))).toEqual({ status: 200, body: { received: true, result: "unchanged" } });
    expect(await bodyOf(await deliver(late))).toEqual({ status: 200, body: { received: true, result: "seen" } });
    expect((await store.purchases.get(p.id))?.status).toBe("refunded");
    expect(before?.status).toBe("pending");
  });

  it("no matching purchase yet: an error, so Stripe sends it again; an event type outside the list: 200, nothing changed", async () => {
    const early = event("charge.refunded", charge({ payment_intent: "pi_not_yet_paid" }));
    expect(await bodyOf(await deliver(early))).toEqual({ status: 409, body: { error: "no_purchase" } });
    const stranger = event("checkout.session.completed", { ...completed(99), client_reference_id: "not-a-purchase" });
    expect((await deliver(stranger)).status).toBe(409);
    expect(await bodyOf(await deliver(event("customer.created", { object: "customer", id: "cus_1" })))).toEqual({ status: 200, body: { received: true, result: "ignored" } });
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
  });

  it("criterion 2 (ledger): three webhook deliveries and the return page's mark-paid at the same moment give exactly one paid row", async () => {
    const paid = event("checkout.session.completed", completed(99));
    const view = fake.pay(p.stripeCheckoutSessionId!, 99, "pi_test_1");
    const answers = await Promise.all([deliver(paid), deliver(paid), deliver(paid), markPaid(store.purchases, view, T0)]);
    expect(answers.slice(0, 3).map((r) => (r as Response).status)).toEqual([200, 200, 200]);
    const all = await rows();
    expect(all.map((r) => r.status)).toEqual(["paid"]);
    expect(all[0]).toMatchObject({ amountCents: 99, stripePaymentIntentId: "pi_test_1" });
  });

  it("criterion 2 (ledger): one failed mark-paid write, then Stripe's retry, gives exactly one paid row", async () => {
    const realMove = store.purchases.move.bind(store.purchases);
    let failures = 1;
    store.purchases.move = async (...args) => {
      if (failures-- > 0) throw new Error("database unavailable");
      return realMove(...args);
    };
    const paid = event("checkout.session.completed", completed(99));
    const { body, signature } = fake.sign(paid);
    const send = () => stripeWebhook(body, signature, { env: process.env, now: () => Date.parse(T0), payments: fake, store });
    expect(await bodyOf(await send())).toEqual({ status: 500, body: { error: "write_failed" } });
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
    // the event was not recorded by the failed attempt, so the retry does the work
    expect(await bodyOf(await send())).toEqual({ status: 200, body: { received: true, result: "moved" } });
    expect(await bodyOf(await send())).toEqual({ status: 200, body: { received: true, result: "seen" } });
    expect((await rows()).map((r) => r.status)).toEqual(["paid"]);
  });
});
