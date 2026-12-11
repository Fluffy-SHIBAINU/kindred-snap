import Stripe from "stripe";
import { sessionView, verifyStripeEvent, type Payments, type SessionParams, type SessionView } from "./types";

/** The subset of the Stripe client used, so a test can pass a stand-in and see the exact request. */
export type StripeLike = {
  checkout: { sessions: { create(params: SessionParams): Promise<Stripe.Checkout.Session>; retrieve(id: string): Promise<Stripe.Checkout.Session> } };
};

/**
 * Stripe Checkout, hosted by Stripe: the page goes there with a plain top-level move, so Snap's content security policy
 * stays closed (no Stripe.js). The request is passed through unchanged; checkoutParams builds it.
 */
export class StripePayments implements Payments {
  constructor(private client: StripeLike, private webhookSecret: string | undefined) {}

  static create(env: Record<string, string | undefined> = process.env): StripePayments {
    if (!env.STRIPE_SECRET_KEY) throw new Error("payments need STRIPE_SECRET_KEY");
    // 10 s per call and two retries keep a slow Stripe call inside the route's time limit
    return new StripePayments(new Stripe(env.STRIPE_SECRET_KEY, { timeout: 10_000, maxNetworkRetries: 2 }), env.STRIPE_WEBHOOK_SECRET);
  }

  async createSession(params: SessionParams): Promise<SessionView> {
    return sessionView(await this.client.checkout.sessions.create(params));
  }

  async getSession(id: string): Promise<SessionView | null> {
    try {
      return sessionView(await this.client.checkout.sessions.retrieve(id));
    } catch (e) {
      if (e instanceof Stripe.errors.StripeInvalidRequestError && e.statusCode === 404) return null;
      throw e;
    }
  }

  verifyEvent(rawBody: string, signature: string | null): Stripe.Event {
    return verifyStripeEvent(rawBody, signature, this.webhookSecret);
  }
}
