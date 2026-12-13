import { fastScanE2e } from "@/lib/server/fastScanE2e";
import { StripePayments } from "./stripe";
import type { Payments } from "./types";

export type { Payments, SessionParams, SessionView } from "./types";
export { BadSignature, sessionView, verifyStripeEvent } from "./types";
export { FakePayments } from "./fake";
export { StripePayments } from "./stripe";

declare global {
  var __snapPayments: Payments | undefined;
}

/**
 * The payment adapter: Stripe with the server's keys. Tests set globalThis.__snapPayments to a FakePayments; the local
 * Playwright seam (never in a production build) has its own fake.
 */
export function getPayments(env: Record<string, string | undefined> = process.env): Payments {
  return globalThis.__snapPayments ?? fastScanE2e()?.payments ?? StripePayments.create(env);
}
