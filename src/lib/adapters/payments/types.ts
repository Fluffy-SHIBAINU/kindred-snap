import Stripe from "stripe";

/** The checkout session request, exactly as Stripe receives it (built by checkoutParams in src/lib/server/checkout.ts). */
export type SessionParams = Stripe.Checkout.SessionCreateParams;

/**
 * What Snap reads back from a checkout session. Never the customer's details: Stripe collects the receipt email on its own
 * page and Snap neither asks for it nor shows it.
 */
export type SessionView = {
  id: string;
  url: string | null;
  /** "open", "complete" or "expired" */
  status: string;
  /** "paid" once the money is taken; "unpaid" before */
  paymentStatus: string;
  /** client_reference_id: our purchase id */
  purchaseId: string | null;
  amountCents: number | null;
  currency: string | null;
  paymentIntentId: string | null;
  /** the promotion code id, when one was applied on Stripe's page */
  promo: string | null;
  expiresAt: string;
  livemode: boolean;
  /** where Stripe sends the person after paying: tells a web session from an app one (`client=app`) */
  successUrl: string | null;
};

/** A webhook whose signature does not verify (or no secret is set): answered 400, nothing written. */
export class BadSignature extends Error {}

/** The Stripe calls Snap makes. StripePayments is the real one; FakePayments keeps tests and CI off the network. */
export type Payments = {
  createSession(params: SessionParams): Promise<SessionView>;
  /** Null when Stripe has no such session. */
  getSession(id: string): Promise<SessionView | null>;
  /** Checks the stripe-signature header against the raw body; throws BadSignature. */
  verifyEvent(rawBody: string, signature: string | null): Stripe.Event;
};

const idOf = (x: string | { id: string } | null | undefined) => (x == null ? null : typeof x === "string" ? x : x.id);

/** Reads the fields Snap uses from a Stripe session, from the API or from a webhook event alike. */
export function sessionView(s: Stripe.Checkout.Session): SessionView {
  return {
    id: s.id,
    url: s.url ?? null,
    status: s.status ?? "open",
    paymentStatus: s.payment_status,
    purchaseId: s.client_reference_id ?? null,
    amountCents: s.amount_total ?? null,
    currency: s.currency ?? null,
    paymentIntentId: idOf(s.payment_intent),
    promo: idOf(s.discounts?.[0]?.promotion_code),
    expiresAt: new Date(s.expires_at * 1000).toISOString(),
    livemode: s.livemode,
    successUrl: s.success_url ?? null,
  };
}

/** The signature check, with Stripe's own code; runs offline. */
export function verifyStripeEvent(rawBody: string, signature: string | null, secret: string | undefined): Stripe.Event {
  if (!secret || !signature) throw new BadSignature("no webhook secret or no signature");
  try {
    return Stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (e) {
    throw new BadSignature((e as Error).message);
  }
}
