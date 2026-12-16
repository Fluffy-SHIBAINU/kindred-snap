import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminPaymentsPage from "@/app/admin/payments/page";
import PayReturnPage from "@/app/(caregiver)/pay/return/page";
import { POST as webhookPost } from "@/app/api/v1/stripe/webhook/route";
import { FakePayments } from "@/lib/adapters/payments";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { loadCaseFixture } from "@/lib/fixtures";
import { adminPaymentsScreen } from "@/lib/server/adminPayments";
import { payReturnScreen } from "@/lib/server/payReturn";
import { proxy } from "@/proxy";
import type { Purchase } from "@/lib/types";

/**
 * Snap payments, step 1: the return page /pay/return (signed-in only; the address alone grants nothing) and the admin
 * payments page (counts and three lists, no case details). Stripe is FakePayments: no key, no network.
 */

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ host: "snap.kindred-ai.dev" }),
}));
const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper"; email?: string } | null, admin: false }));
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => session.viewer }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// the poller is a client component that needs the app router; its props are checked by the page's own logic
vi.mock("@/components/snap/Poller", () => ({ Poller: ({ poll }: { poll: boolean }) => (poll ? "[polling]" : null) }));
vi.mock("@/lib/server/adminUsers", async (original) => {
  const { notFound } = await import("next/navigation");
  return { ...(await original<object>()), requireAdmin: async () => (session.admin ? session.viewer : notFound()) };
});

const OWNER = "kindred:payer-a";
const OTHER = "kindred:payer-b";
const T0 = "2026-12-11T01:00:00.000Z";
const ENV = { STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: "whsec_fake_for_tests" };

let store: Store;
let fake: FakePayments;
const as = (id: string | null) => void (session.viewer = id ? { id, role: "helper" } : null);
const now = () => Date.parse(T0);
const screen = (q: Record<string, string>) => payReturnScreen(q, ENV, now);
/** What a thrown redirect or notFound() carries. */
const thrown = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return String((e as { digest?: string }).digest ?? e);
  }
  return "no throw";
};

/** A pending Stripe purchase with an open fake session, as the checkout route leaves it. */
async function pending(over: Partial<Purchase> = {}): Promise<Purchase> {
  const p: Purchase = { id: `p-${Math.random().toString(36).slice(2)}`, accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "pending", intendedCaseId: "case-a", createdAt: T0, ...over };
  const s = await fake.createSession({ client_reference_id: p.id, expires_at: Date.parse(T0) / 1000 + 1860 });
  await store.purchases.insertOnce({ ...p, stripeCheckoutSessionId: s.id, expiresAt: s.expiresAt });
  return (await store.purchases.get(p.id))!;
}

beforeEach(async () => {
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  fake = new FakePayments();
  globalThis.__snapPayments = fake;
  const fx = loadCaseFixture("main");
  await store.cases.put({ ...fx.case, id: "case-a", code: "SNAP-PAYAAA", ownerId: OWNER, consent: null, income: null, steps: [] });
  session.admin = false;
  as(OWNER);
});
afterEach(() => {
  globalThis.__snapPayments = undefined;
});

describe("/pay/return", () => {
  it("is signed-in only: the proxy sends a signed-out visit to sign-in, and the loader refuses again", async () => {
    const r = await proxy(new NextRequest("https://snap.kindred-ai.dev/pay/return?session_id=cs_test_fake_1"));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://snap.kindred-ai.dev/sign-in?next=%2Fpay%2Freturn%3Fsession_id%3Dcs_test_fake_1");
    as(null);
    expect(await thrown(screen({ session_id: "cs_test_fake_1" }))).toContain("/sign-in?next=%2Fpay%2Freturn%3Fsession_id%3Dcs_test_fake_1");
  });

  // a Fast Scan goes on to its case's pay screen (the tests below "a Fast Scan"); a Case review stays on this page
  it("paid: marks the purchase paid from Stripe's session and shows the amount from that session, with the way back to the case", async () => {
    const p = await pending({ kind: "case_review" });
    fake.pay(p.stripeCheckoutSessionId!, 4999);
    expect(await screen({ session_id: p.stripeCheckoutSessionId! })).toEqual({ state: "paid", amountCents: 4999, caseHref: "/case/case-a" });
    expect(await store.purchases.get(p.id)).toMatchObject({ status: "paid", amountCents: 4999 });
    const html = renderToStaticMarkup(await PayReturnPage({ searchParams: Promise.resolve({ session_id: p.stripeCheckoutSessionId! }) }));
    expect(html).toContain("We’re On It");
    expect(html.replace(/<[^>]+>/g, "")).toContain("Paid $49.99.");
    expect(html).toContain('href="/case/case-a"');
    expect(html).toContain("Back to my case");
  });

  it("shows $49.99 for a Case review, and never Stripe's customer fields", async () => {
    const p = await pending({ kind: "case_review" });
    fake.sessions.set(p.stripeCheckoutSessionId!, { ...fake.pay(p.stripeCheckoutSessionId!, 4999) });
    const html = renderToStaticMarkup(await PayReturnPage({ searchParams: Promise.resolve({ session_id: p.stripeCheckoutSessionId! }) }));
    expect(html.replace(/<[^>]+>/g, "")).toContain("Paid $49.99.");
    expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/@|customer|email/i);
  });

  it("not paid yet: Confirming Your Payment, the row stays pending, and the page keeps refreshing", async () => {
    const p = await pending({ kind: "case_review" });
    expect(await screen({ session_id: p.stripeCheckoutSessionId! })).toEqual({ state: "confirming" });
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
    const html = renderToStaticMarkup(await PayReturnPage({ searchParams: Promise.resolve({ session_id: p.stripeCheckoutSessionId! }) }));
    expect(html).toContain("Confirming Your Payment");
    // one live region, one sentence per line
    expect(html).toContain('<div role="status" class="flex flex-col gap-4"><p>This takes a few seconds.</p><p>This page moves on by itself.</p></div>');
    expect(html).toContain("[polling]");
  });

  it("cancelled: Payment Cancelled, nothing was charged, Try again and Done for now; nothing is written", async () => {
    const p = await pending({ kind: "case_review" });
    expect(await screen({ purchase: p.id })).toEqual({ state: "cancelled", kind: "case_review", caseId: "case-a", caseHref: "/case/case-a" });
    const html = renderToStaticMarkup(await PayReturnPage({ searchParams: Promise.resolve({ purchase: p.id }) }));
    for (const line of ["Payment Cancelled", "Nothing was charged.", "Try again", "Done for now"]) expect(html).toContain(line);
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
  });

  it("the address alone grants nothing: another account's session or purchase, or an unknown one, is the not-found page and changes nothing", async () => {
    const p = await pending();
    fake.pay(p.stripeCheckoutSessionId!, 99);
    as(OTHER);
    expect(await thrown(screen({ session_id: p.stripeCheckoutSessionId! }))).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(await thrown(screen({ purchase: p.id }))).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
    expect((await store.purchases.get(p.id))?.status).toBe("pending");
    as(OWNER);
    expect(await thrown(screen({ session_id: "cs_test_unknown" }))).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(await thrown(screen({}))).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("a deleted case is not linked: the paid page offers Done for now instead", async () => {
    const p = await pending();
    fake.pay(p.stripeCheckoutSessionId!, 99);
    await store.deleteCaseData("case-a", T0);
    expect(await screen({ session_id: p.stripeCheckoutSessionId! })).toEqual({ state: "paid", amountCents: 99, caseHref: null });
  });

  it("criterion 2 (ledger): three webhook deliveries and the return page at the same moment give exactly one paid row", async () => {
    const p = await pending({ kind: "case_review" });
    fake.pay(p.stripeCheckoutSessionId!, 99, "pi_test_1");
    const event = {
      id: "evt_test_c2", object: "event", type: "checkout.session.completed", livemode: false, created: 1765414800,
      data: { object: { object: "checkout.session", id: p.stripeCheckoutSessionId, client_reference_id: p.id, payment_status: "paid", status: "complete", amount_total: 99, currency: "usd", payment_intent: "pi_test_1", expires_at: 1765416660, livemode: false, url: null } },
    };
    const deliver = () => {
      const { body, signature } = fake.sign(event);
      return webhookPost(new NextRequest("http://localhost:3000/api/v1/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": signature } }));
    };
    process.env.STRIPE_WEBHOOK_SECRET = ENV.STRIPE_WEBHOOK_SECRET;
    const [a, b, c, page] = await Promise.all([deliver(), deliver(), deliver(), screen({ session_id: p.stripeCheckoutSessionId! })]);
    delete process.env.STRIPE_WEBHOOK_SECRET;
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(page).toEqual({ state: "paid", amountCents: 99, caseHref: "/case/case-a" });
    expect((await store.purchases.all()).map((r) => r.status)).toEqual(["paid"]);
  });
});

describe("/admin/payments", () => {
  async function seedLedger() {
    const dup = await pending({ kind: "case_review" });
    const first = await pending({ kind: "case_review" });
    await store.purchases.move(first.id, "paid", { at: T0, amountCents: 4999, paymentIntentId: "pi_first" });
    await store.purchases.move(dup.id, "paid", { at: T0, amountCents: 4999, paymentIntentId: "pi_dup" });
    const disputed = await pending({ accountId: OTHER, intendedCaseId: "case-b" });
    await store.purchases.move(disputed.id, "paid", { at: T0, amountCents: 99, paymentIntentId: "pi_disputed" });
    await store.purchases.move(disputed.id, "disputed", { at: T0 });
    await store.purchases.move(first.id, "fraud_warning", { at: T0 });
    return { dup, first, disputed };
  }

  it("is for admins only: anyone else gets the not-found page", async () => {
    expect(await thrown(adminPaymentsScreen())).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("shows counts per account and the duplicate, dispute and fraud-warning lists with the Stripe payment id; no case details", async () => {
    const { dup, first, disputed } = await seedLedger();
    session.admin = true;
    const s = await adminPaymentsScreen();
    expect(s.duplicates.map((p) => [p.id, p.stripePaymentIntentId, p.status])).toEqual([[dup.id, "pi_dup", "duplicate_paid"]]);
    expect(s.disputes.map((p) => [p.id, p.stripePaymentIntentId])).toEqual([[disputed.id, "pi_disputed"]]);
    expect(s.fraudWarnings.map((p) => [p.id, p.stripePaymentIntentId])).toEqual([[first.id, "pi_first"]]);
    expect(s.accounts.find((a) => a.accountId === OWNER)).toMatchObject({ total: 2, paid: 1 });
    const html = renderToStaticMarkup(await AdminPaymentsPage());
    for (const shown of ["pi_dup", "pi_disputed", "pi_first", "$49.99", "Duplicate Payments", "Disputes", "Fraud Warnings"]) expect(html).toContain(shown);
    const c = (await store.cases.get("case-a"))!;
    for (const hidden of ["case-a", "case-b", c.code, c.patientName, c.hospitalName]) expect(html).not.toContain(hidden);
  });

  it("counts each mode apart: one account's test and live purchases are two rows, never added together", async () => {
    await pending();
    await pending();
    const live = await pending({ livemode: true });
    await store.purchases.move(live.id, "paid", { at: T0, amountCents: 99, paymentIntentId: "pi_live" });
    session.admin = true;
    const s = await adminPaymentsScreen();
    const mine = s.accounts.filter((a) => a.accountId === OWNER).map((a) => [a.livemode, a.total, a.paid, a.pending]);
    expect(mine.sort()).toEqual([[false, 2, 0, 2], [true, 1, 1, 0]]);
    const html = renderToStaticMarkup(await AdminPaymentsPage());
    for (const shown of ["Mode", "Test", "Live"]) expect(html).toContain(shown);
  });

  it("lists the iPhone app's Apple purchases apart, with Apple's transaction id and that Apple makes their refunds", async () => {
    const started = await pending({ source: "apple" });
    const paid = await pending({ source: "apple", livemode: true });
    await store.purchases.attachAppleTransaction(paid.id, "2000000123", true);
    await store.purchases.move(paid.id, "paid", { at: T0, amountCents: 99, currency: "usd" });
    session.admin = true;
    const s = await adminPaymentsScreen();
    expect(s.apple.map((p) => [p.id, p.source, p.appleTransactionId])).toEqual([[paid.id, "apple", "2000000123"]]);
    expect(s.apple.map((p) => p.id)).not.toContain(started.id);
    expect(s.accounts.find((a) => a.accountId === OWNER && a.livemode)).toMatchObject({ apple: 1, paid: 1 });
    const html = renderToStaticMarkup(await AdminPaymentsPage());
    for (const shown of ["Apple Purchases", "2000000123", "Apple makes any refund; it cannot be made by hand in Stripe."]) expect(html).toContain(shown);
  });
});
