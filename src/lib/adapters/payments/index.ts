import { StripePayments } from "./stripe";
import type { Payments } from "./types";

export type { Payments, SessionParams, SessionView } from "./types";
export { BadSignature, sessionView, verifyStripeEvent } from "./types";
export { FakePayments } from "./fake";
export { StripePayments } from "./stripe";

declare global {
  var __snapPayments: Payments | undefined;
}

/** The payment adapter: Stripe with the server's keys. Tests set globalThis.__snapPayments to a FakePayments. */
export function getPayments(env: Record<string, string | undefined> = process.env): Payments {
  return globalThis.__snapPayments ?? StripePayments.create(env);
}
