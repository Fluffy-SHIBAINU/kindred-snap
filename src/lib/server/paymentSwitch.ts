import type { AppleEnvironment } from "@/lib/adapters/apple";
import { CLEARED, type ClearedEntry } from "@/lib/cleared";
import type { PurchaseKind } from "@/lib/types";

type Env = Record<string, string | undefined>;

/** The switch for each kind. Each is `off`, `test` or `live`; unset means `off`. */
export const SWITCH: Record<PurchaseKind, "PAYMENTS_SCAN" | "PAYMENTS_CASE"> = { fast_scan: "PAYMENTS_SCAN", case_review: "PAYMENTS_CASE" };
const PRICE: Record<PurchaseKind, "STRIPE_PRICE_FAST_SCAN" | "STRIPE_PRICE_CASE_REVIEW"> = { fast_scan: "STRIPE_PRICE_FAST_SCAN", case_review: "STRIPE_PRICE_CASE_REVIEW" };

export type PaymentMode = { on: true; mode: "test" | "live"; priceId: string } | { on: false; reason: string };

const testKey = (k: string | undefined) => /^(sk|rk)_test_/.test(k ?? "");
const liveKey = (k: string | undefined) => /^(sk|rk)_live_/.test(k ?? "");

/**
 * Whether a checkout of this kind may be created, read when the checkout is created. `test` is refused on the production
 * deployment (VERCEL_ENV=production; a preview build is NODE_ENV=production too, so NODE_ENV is not used) and without a
 * test key. `live` is refused unless the store is Supabase, live keys are set and the cleared list (src/lib/cleared.ts) is
 * not empty.
 * Both need the webhook secret and the kind's price id.
 */
export function paymentMode(kind: PurchaseKind, env: Env = process.env, cleared: readonly ClearedEntry[] = CLEARED): PaymentMode {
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

export type AppleMode = { on: true; mode: "test" | "live"; environments: AppleEnvironment[] } | { on: false; reason: string };

/**
 * Whether the iPhone app may buy a Fast Scan from Apple. One switch, PAYMENTS_SCAN, and one ledger mode for the web and
 * the app: Apple is on only when the web's Fast Scan payment is (paymentMode), so the scan claims in the same mode
 * whichever client paid. `test` (never on the production deployment) takes Apple's Sandbox only. `live` takes
 * Production, and Sandbox as well only with APPLE_SANDBOX_ON_LIVE=on: TestFlight and App Review buy in Sandbox against
 * the production server. A Sandbox purchase is stored as test money (livemode false) whatever the switch says, and is
 * tied to the case it was bought for (applePay.ts). Live also needs the app's Apple id (APPLE_APP_APPLE_ID), which
 * Apple's library needs to verify a Production transaction.
 */
// shortcut: Apple needs the web's Stripe settings too (one switch, one mode); give Apple its own check if the app must sell while the web does not
export function appleMode(env: Env = process.env, cleared: readonly ClearedEntry[] = CLEARED): AppleMode {
  const m = paymentMode("fast_scan", env, cleared);
  if (!m.on) return m;
  if (m.mode === "test") return { on: true, mode: "test", environments: ["Sandbox"] };
  if (!/^[1-9]\d*$/.test(env.APPLE_APP_APPLE_ID ?? "")) return { on: false, reason: "live mode needs APPLE_APP_APPLE_ID" };
  return { on: true, mode: "live", environments: env.APPLE_SANDBOX_ON_LIVE === "on" ? ["Production", "Sandbox"] : ["Production"] };
}

/** Checkouts one account may start in an hour, Stripe sessions made and Apple purchases started together (PAYMENTS_CHECKOUTS_PER_HOUR, default 5). */
export function checkoutsPerHour(env: Env = process.env): number {
  const n = Number(env.PAYMENTS_CHECKOUTS_PER_HOUR);
  return Number.isInteger(n) && n > 0 ? n : 5;
}
