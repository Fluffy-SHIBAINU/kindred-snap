import type { PurchaseKind } from "@/lib/types";

type Env = Record<string, string | undefined>;

/** The switch for each kind. Each is `off`, `test` or `live`; unset means `off`. */
export const SWITCH: Record<PurchaseKind, "PAYMENTS_SCAN" | "PAYMENTS_CASE"> = { fast_scan: "PAYMENTS_SCAN", case_review: "PAYMENTS_CASE" };
const PRICE: Record<PurchaseKind, "STRIPE_PRICE_FAST_SCAN" | "STRIPE_PRICE_CASE_REVIEW"> = { fast_scan: "STRIPE_PRICE_FAST_SCAN", case_review: "STRIPE_PRICE_CASE_REVIEW" };

/**
 * Hospitals whose policy sheet the owner has cleared. Step 2 of the payments plan fills it; while it is empty `live` is
 * refused for both kinds.
 */
export const CLEARED_HOSPITALS: readonly string[] = [];

export type PaymentMode = { on: true; mode: "test" | "live"; priceId: string } | { on: false; reason: string };

const testKey = (k: string | undefined) => /^(sk|rk)_test_/.test(k ?? "");
const liveKey = (k: string | undefined) => /^(sk|rk)_live_/.test(k ?? "");

/**
 * Whether a checkout of this kind may be created, read when the checkout is created. `test` is refused on the production
 * deployment (VERCEL_ENV=production; a preview build is NODE_ENV=production too, so NODE_ENV is not used) and without a
 * test key. `live` is refused unless the store is Supabase, live keys are set and the cleared hospital list is not empty.
 * Both need the webhook secret and the kind's price id.
 */
export function paymentMode(kind: PurchaseKind, env: Env = process.env, cleared: readonly string[] = CLEARED_HOSPITALS): PaymentMode {
  const value = env[SWITCH[kind]] ?? "off";
  const priceId = env[PRICE[kind]];
  if (value === "off") return { on: false, reason: `${SWITCH[kind]} is off` };
  if (value !== "test" && value !== "live") return { on: false, reason: `${SWITCH[kind]}=${value} is not off, test or live` };
  if (!priceId) return { on: false, reason: `${PRICE[kind]} is not set` };
  if (!env.STRIPE_WEBHOOK_SECRET) return { on: false, reason: "STRIPE_WEBHOOK_SECRET is not set" };
  if (value === "test") {
    if (env.VERCEL_ENV === "production") return { on: false, reason: "test mode is refused on the production deployment" };
    if (!testKey(env.STRIPE_SECRET_KEY)) return { on: false, reason: "test mode needs a Stripe test key" };
    return { on: true, mode: "test", priceId };
  }
  if (env.STORE !== "supabase") return { on: false, reason: "live mode needs STORE=supabase" };
  if (!liveKey(env.STRIPE_SECRET_KEY)) return { on: false, reason: "live mode needs a Stripe live key" };
  if (cleared.length === 0) return { on: false, reason: "live mode needs a cleared hospital" };
  return { on: true, mode: "live", priceId };
}

/** Checkout sessions Stripe made that one account may start in an hour (PAYMENTS_CHECKOUTS_PER_HOUR, default 5). */
export function checkoutsPerHour(env: Env = process.env): number {
  const n = Number(env.PAYMENTS_CHECKOUTS_PER_HOUR);
  return Number.isInteger(n) && n > 0 ? n : 5;
}
