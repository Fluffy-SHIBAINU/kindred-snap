import Stripe from "stripe";
import { verifyStripeEvent, type Payments, type SessionParams, type SessionView } from "./types";

/**
 * Stands in for Stripe in tests and CI: no key, no network. It keeps every request it gets, hands out sessions it can
 * then complete or expire, and signs webhook bodies with its own secret, checked by Stripe's real signature code.
 */
export class FakePayments implements Payments {
  readonly requests: SessionParams[] = [];
  readonly sessions = new Map<string, SessionView>();
  /** The next createSession call throws, as an unreachable Stripe would. */
  failNext = false;
  private n = 0;

  constructor(readonly webhookSecret = "whsec_fake_for_tests") {}

  async createSession(params: SessionParams): Promise<SessionView> {
    this.requests.push(structuredClone(params));
    if (this.failNext) {
      this.failNext = false;
      throw new Error("fake Stripe unreachable");
    }
    const id = `cs_test_fake_${++this.n}`;
    const view: SessionView = {
      id, url: `https://checkout.invalid/${id}`, status: "open", paymentStatus: "unpaid", purchaseId: params.client_reference_id ?? null,
      amountCents: null, currency: null, paymentIntentId: null, promo: null, expiresAt: new Date((params.expires_at ?? 0) * 1000).toISOString(), livemode: false,
      successUrl: params.success_url ?? null,
    };
    this.sessions.set(id, view);
    return { ...view };
  }

  async getSession(id: string): Promise<SessionView | null> {
    const s = this.sessions.get(id);
    return s ? { ...s } : null;
  }

  verifyEvent(rawBody: string, signature: string | null): Stripe.Event {
    return verifyStripeEvent(rawBody, signature, this.webhookSecret);
  }

  /** Marks a session paid, as Stripe would after a successful card payment. */
  pay(id: string, amountCents: number, paymentIntentId = `pi_fake_${id}`): SessionView {
    const s = { ...this.sessions.get(id)!, status: "complete", paymentStatus: "paid", amountCents, currency: "usd", paymentIntentId };
    this.sessions.set(id, s);
    return { ...s };
  }

  /** A signed webhook delivery of `event`: the raw body and its stripe-signature header. */
  sign(event: object): { body: string; signature: string } {
    const body = JSON.stringify(event);
    return { body, signature: Stripe.webhooks.generateTestHeaderString({ payload: body, secret: this.webhookSecret }) };
  }
}
