import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import type Stripe from "stripe";
import { BadSignature, getPayments, sessionView, verifyStripeEvent, type Payments, type SessionParams, type SessionView } from "@/lib/adapters/payments";
import { PurchaseNotFound, type Purchases, type Store } from "@/lib/adapters/store/types";
import { isScanCase } from "@/lib/case/route";
import { DEMO_CASE_ID } from "@/lib/caseFlow";
import { SNAP_ORIGIN } from "@/lib/signIn";
import type { Case, MoveResult, Purchase, PurchaseKind, PurchaseMove } from "@/lib/types";
import { caseAccess, requireViewer } from "./access";
import { json } from "./api";
import { checkoutsPerHour, paymentMode, type PaymentMode } from "./paymentSwitch";
import { beforeRun, canCheck, holdsNonAnswer } from "./scan";
import { getServerStore } from "./store";
import { isWalkId } from "./walk";

type Env = Record<string, string | undefined>;
export type PaymentDeps = { env: Env; now: () => number };
const defaults = (): PaymentDeps => ({ env: process.env, now: Date.now });

const KINDS: readonly PurchaseKind[] = ["fast_scan", "case_review"];
/** Stripe refuses an expiry under 30 minutes from its own clock; the extra minute covers our clock and the call itself. */
const SESSION_SECONDS = 30 * 60 + 60;

/** Where Stripe sends the person back: Snap's own address on production, the deployment's own on a preview or locally. */
export function returnOrigin(requestUrl: string, env: Env): string {
  return env.VERCEL_ENV === "production" ? SNAP_ORIGIN : new URL(requestUrl).origin;
}

/**
 * The checkout session request, exactly. Stripe receives the price, one unit, the purchase id (as the reference and in
 * both metadata), the two addresses and these settings, and nothing else: never the account's email or name, the
 * hospital, the bill, the income, the answer or the case id. Stripe's own agree box is required; the terms it links are
 * a Stripe account setting. Promotion codes only on Case review.
 */
export function checkoutParams(p: { purchaseId: string; kind: PurchaseKind; priceId: string; origin: string; nowMs: number }): SessionParams {
  const params: SessionParams = {
    mode: "payment",
    line_items: [{ price: p.priceId, quantity: 1 }],
    // cards only. The API version this package pins (2026-11-18) replaced payment_method_types with this filter
    allowed_payment_method_types: ["card"],
    client_reference_id: p.purchaseId,
    metadata: { purchase_id: p.purchaseId },
    payment_intent_data: { metadata: { purchase_id: p.purchaseId }, statement_descriptor_suffix: p.kind === "fast_scan" ? "SCAN" : "CASE" },
    expires_at: Math.floor(p.nowMs / 1000) + SESSION_SECONDS,
    consent_collection: { terms_of_service: "required" },
    success_url: `${p.origin}/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${p.origin}/pay/return?purchase=${encodeURIComponent(p.purchaseId)}`,
  };
  if (p.kind === "case_review") params.allow_promotion_codes = true;
  return params;
}

const paidReview = (p: Purchase, caseId: string) => p.kind === "case_review" && p.caseId === caseId && (p.status === "paid" || p.status === "disputed");

/**
 * Why a Fast Scan checkout is refused before Stripe is called, or null: a case that is not a Fast Scan case, one that
 * already has an answer (a re-run is free; a stored non-answer used no scan, so that case may be paid for again), one with no kept answers, a Medicaid or QMB case (6g, never charged), an
 * account that holds a usable scan (nothing is owed), and a hospital Snap cannot check now (A6).
 */
async function scanRefusal(store: Store, c: Case, env: Env): Promise<string | null> {
  if (!isScanCase(c) || !c.hospitalCcn) return "not_a_scan_case";
  if (c.state !== "created" && !holdsNonAnswer(c)) return "already_answered";
  const i = c.income;
  if (!i?.homeState || !i.insurance) return "no_answers";
  if (i.programs?.includes("medicaid") || i.programs?.includes("qmb")) return "not_charged";
  if ((await beforeRun(store, c, { env })) !== "pay") return "not_needed";
  if (!(await canCheck(c.hospitalCcn, { env }))) return "cant_check";
  return null;
}

/** What every checkout start has passed: the signed-in owner, the case, the switch's mode and this mode's rows. */
export type CheckoutGate = { viewerId: string; store: Store; c: Case; kind: PurchaseKind; live: boolean; mine: Purchase[] };

/**
 * The checks every checkout start makes, the web's (Stripe) and the iPhone app's (Apple): the form, sign-in and case
 * ownership (practice and showcase cases are never sold), then the kind's switch (`mode`), then a Case review already
 * paid for this case, or a Fast Scan the case cannot be charged for (scanRefusal). A Response is a refusal.
 */
export async function checkoutGate(form: FormData, deps: PaymentDeps, mode: (kind: PurchaseKind) => { on: true; mode: "test" | "live" } | { on: false }, kinds: readonly PurchaseKind[] = KINDS): Promise<CheckoutGate | Response> {
  const kind = form.get("kind");
  const caseId = form.get("caseId");
  if (typeof kind !== "string" || !kinds.includes(kind as PurchaseKind) || typeof caseId !== "string" || !caseId) return json({ error: "bad_request" }, 400);
  const viewer = await requireViewer("/");
  if (isWalkId(caseId) || caseId === DEMO_CASE_ID) notFound();
  const { store, c } = await caseAccess(caseId, {}, { write: true });
  if (c.ownerId !== viewer.id || c.deletedAt) notFound();

  const m = mode(kind as PurchaseKind);
  if (!m.on) return json({ error: "payments_off" }, 403);
  const live = m.mode === "live";
  // only this mode's rows: a test-mode row never counts toward, or stands in for, a live one (plan §2.5)
  const mine = (await store.purchases.forAccount(viewer.id)).filter((p) => p.livemode === live);
  if (kind === "case_review" && mine.some((p) => paidReview(p, caseId))) return json({ error: "already_paid" }, 409);
  if (kind === "fast_scan") {
    const refused = await scanRefusal(store, c, deps.env);
    if (refused) return json({ error: refused }, 409);
  }
  return { viewerId: viewer.id, store, c, kind: kind as PurchaseKind, live, mine };
}

/**
 * Each account may start PAYMENTS_CHECKOUTS_PER_HOUR checkouts an hour, counted from the ledger: Stripe sessions Stripe
 * made (a try Stripe refused, its row expired with no session, uses up nothing) and Apple purchases started.
 */
// shortcut: count, then insert; two requests at the same moment can both pass the last free place. Make it one statement if that ever matters.
export const overHourly = (mine: Purchase[], nowMs: number, env: Env) =>
  mine.filter((p) => ((p.source === "stripe" && p.stripeCheckoutSessionId) || p.source === "apple") && Date.parse(p.createdAt) > nowMs - 3_600_000).length >= checkoutsPerHour(env);

/**
 * POST /api/v1/checkout (form: kind, caseId), the web's. The checks of checkoutGate, then an open session for the same
 * case and kind is reused, then the hourly limit (overHourly). Then the pending row is written, the session created and
 * its address answered; the page goes there itself.
 */
export async function startCheckout(form: FormData, requestUrl: string, deps: PaymentDeps = defaults()): Promise<Response> {
  const modes = new Map<PurchaseKind, PaymentMode>();
  const gate = await checkoutGate(form, deps, (kind) => {
    modes.set(kind, paymentMode(kind, deps.env));
    return modes.get(kind)!;
  });
  if (gate instanceof Response) return gate;
  const { viewerId, store, c, kind, live, mine } = gate;
  const mode = modes.get(kind) as Extract<PaymentMode, { on: true }>;
  const ledger = store.purchases;

  const payments = getPayments(deps.env);
  const nowMs = deps.now();
  const open = mine.filter((p) => p.status === "pending" && p.kind === kind && p.intendedCaseId === c.id && p.stripeCheckoutSessionId && Date.parse(p.expiresAt ?? "") > nowMs + 60_000);
  for (const p of open.reverse()) {
    // a session Stripe cannot show right now is not reused; a new one is tried below
    const s = await payments.getSession(p.stripeCheckoutSessionId!).catch(() => null);
    if (s?.status === "open" && s.url) return json({ url: s.url });
  }
  if (overHourly(mine, nowMs, deps.env)) return json({ error: "too_many_checkouts" }, 429);

  const at = new Date(nowMs).toISOString();
  const purchase: Purchase = { id: randomUUID(), accountId: viewerId, kind, source: "stripe", livemode: live, status: "pending", intendedCaseId: c.id, createdAt: at };
  if ((await ledger.insertOnce(purchase)) !== "ok") return json({ error: "try_again" }, 409);
  let session: SessionView;
  try {
    session = await payments.createSession(checkoutParams({ purchaseId: purchase.id, kind: purchase.kind, priceId: mode.priceId, origin: returnOrigin(requestUrl, deps.env), nowMs }));
    if (!session.url) throw new Error("Stripe answered a session with no address");
  } catch (e) {
    console.error("checkout: Stripe session not created:", (e as Error).message);
    await ledger.move(purchase.id, "expired", { at });
    return json({ error: "stripe_unavailable" }, 502);
  }
  await ledger.attachSession(purchase.id, session.id, session.expiresAt);
  return json({ url: session.url });
}

/**
 * Marks the session's purchase paid, from Stripe's own session (the webhook's or the return page's). The same move runs
 * for both, so either may come first and the other changes nothing. A session Stripe has not been paid for changes
 * nothing; with an event, that event is still recorded.
 */
export async function markPaid(ledger: Purchases, s: SessionView, at: string, event?: { id: string; type: string }): Promise<MoveResult | "not_ours"> {
  if (!s.purchaseId) return "not_ours";
  if (s.paymentStatus !== "paid") return event ? ledger.move(s.purchaseId, "none", { at }, event) : "unchanged";
  return ledger.move(s.purchaseId, "paid", { at, amountCents: s.amountCents ?? undefined, currency: s.currency ?? undefined, promo: s.promo ?? undefined, paymentIntentId: s.paymentIntentId ?? undefined }, event);
}

const idOf = (x: string | { id: string } | null | undefined) => (x == null ? null : typeof x === "string" ? x : x.id);

/** The purchase a charge, dispute or fraud warning is about, by its payment intent. None yet: Stripe sends it again. */
async function byIntent(ledger: Purchases, paymentIntent: string | { id: string } | null | undefined): Promise<Purchase> {
  const pi = idOf(paymentIntent);
  const row = pi ? await ledger.byPaymentIntent(pi) : null;
  if (!row) throw new PurchaseNotFound(pi ?? "(no payment intent)");
  return row;
}

/** One verified event to its move. Types outside this list answer 200 and change nothing. */
async function apply(ledger: Purchases, event: Stripe.Event, at: string): Promise<MoveResult | "not_ours" | "ignored"> {
  const e = { id: event.id, type: event.type };
  const to = async (row: Purchase, move: PurchaseMove, extra: { refundNote?: string } = {}) => ledger.move(row.id, move, { at, ...extra }, e);
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return markPaid(ledger, sessionView(event.data.object), at, e);
    case "checkout.session.expired": {
      const id = event.data.object.client_reference_id;
      return id ? ledger.move(id, "expired", { at }, e) : "not_ours";
    }
    case "charge.refunded": {
      const ch = event.data.object;
      const row = await byIntent(ledger, ch.payment_intent);
      // full: refunded, and what it bought is locked; partial: noted, nothing locked
      return ch.refunded ? to(row, "refunded") : to(row, "refund_partial", { refundNote: `${ch.amount_refunded} of ${ch.amount} ${ch.currency} refunded` });
    }
    case "charge.dispute.created":
      return to(await byIntent(ledger, event.data.object.payment_intent), "disputed");
    case "charge.dispute.closed": {
      const d = event.data.object;
      // won, or an inquiry closed without a chargeback: back to paid. Lost (or any other close): stays disputed; a dispute
      // whose opening event never came is marked now
      return to(await byIntent(ledger, d.payment_intent), d.status === "won" || d.status === "warning_closed" ? "dispute_won" : "disputed");
    }
    case "radar.early_fraud_warning.created":
      return to(await byIntent(ledger, event.data.object.payment_intent), "fraud_warning");
    default:
      return "ignored";
  }
}

/**
 * POST /api/v1/stripe/webhook. Public: Stripe signs it, and the signature is the guard. The raw body is read once by
 * the route and checked here; a bad signature gets 400 and writes nothing. Each handled event makes its move and records
 * its id in one transaction (purchase_move). An event with no allowed move is recorded and answered 200. No matching
 * purchase yet (409) or a failed write (500) answers an error, so Stripe sends the event again.
 */
export async function stripeWebhook(rawBody: string, signature: string | null, deps: PaymentDeps & { payments?: Payments; store?: Store } = defaults()): Promise<Response> {
  let event: Stripe.Event;
  try {
    // only the webhook secret is needed to verify: with no Stripe settings at all this is still a 400, never a 500
    const payments = deps.payments ?? globalThis.__snapPayments;
    event = payments ? payments.verifyEvent(rawBody, signature) : verifyStripeEvent(rawBody, signature, deps.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    if (e instanceof BadSignature) return json({ error: "bad_signature" }, 400);
    throw e;
  }
  try {
    const store = deps.store ?? (await getServerStore());
    const result = await apply(store.purchases, event, new Date(deps.now()).toISOString());
    return json({ received: true, result });
  } catch (e) {
    if (e instanceof PurchaseNotFound) return json({ error: "no_purchase" }, 409);
    console.error("stripe webhook:", event.type, (e as Error).message);
    return json({ error: "write_failed" }, 500);
  }
}
