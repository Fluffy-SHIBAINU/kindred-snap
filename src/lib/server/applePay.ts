import { randomUUID } from "node:crypto";
import { APPLE_BUNDLE_ID, APPLE_FAST_SCAN_PRODUCT, AppleUnavailable, BadAppleSignature, getApple, type AppleEnvironment, type AppleTransaction } from "@/lib/adapters/apple";
import { PurchaseNotFound, type Store } from "@/lib/adapters/store/types";
import type { Purchase } from "@/lib/types";
import { requireViewer } from "./access";
import { json } from "./api";
import { appleMode } from "./paymentSwitch";
import { checkoutGate, overHourly, type PaymentDeps } from "./payments";
import { getServerStore } from "./store";

/**
 * The iPhone app's Fast Scan, bought with Apple in-app purchase (the web keeps Stripe). Three calls:
 * 1. startApplePurchase: the checks of the web's checkout (checkoutGate, the hourly limit), then a pending `apple` row;
 *    its id goes back to the app, which hands it to Apple as the appAccountToken.
 * 2. recordAppleTransaction: the transaction Apple signed, verified here (Apple's library), tied to that pending row of
 *    the signed-in account, and marked paid by the same status move a Stripe payment makes. The app then reads the
 *    case's pay screen (screens.ts payScreen), which runs the paid scan, as after Stripe.
 * 3. appleNotification: App Store Server Notifications V2; a refund or revocation makes Stripe's refund move.
 * Nothing the app states about a price, product or status is read: only what Apple signed.
 */

type Env = Record<string, string | undefined>;
const defaults = (): PaymentDeps => ({ env: process.env, now: Date.now });

/**
 * POST /api/v1/apple/purchase (form: kind=fast_scan, caseId). The web checkout's refusals (403 payments_off, 409 with a
 * Fast Scan's reason, 404), then a pending Apple row for this case that no transaction has reached yet is answered
 * again, so a cancelled sheet and a second tap use up nothing; else the hourly limit (429 too_many_checkouts), then a
 * new pending row. Answers { purchaseId, productId }.
 */
export async function startApplePurchase(form: FormData, deps: PaymentDeps = defaults()): Promise<Response> {
  const gate = await checkoutGate(form, deps, () => appleMode(deps.env), ["fast_scan"]);
  if (gate instanceof Response) return gate;
  const { viewerId, store, c, live, mine } = gate;
  const answer = (p: Purchase) => json({ purchaseId: p.id, productId: APPLE_FAST_SCAN_PRODUCT });
  const open = mine.filter((p) => p.source === "apple" && p.status === "pending" && p.intendedCaseId === c.id && !p.appleTransactionId).at(-1);
  if (open) return answer(open);
  const nowMs = deps.now();
  if (overHourly(mine, nowMs, deps.env)) return json({ error: "too_many_checkouts" }, 429);
  const row: Purchase = { id: randomUUID(), accountId: viewerId, kind: "fast_scan", source: "apple", livemode: live, status: "pending", intendedCaseId: c.id, createdAt: new Date(nowMs).toISOString() };
  if ((await store.purchases.insertOnce(row)) !== "ok") return json({ error: "try_again" }, 409);
  return answer(row);
}

/** Verifies a signed transaction in these environments: the transaction, or the refusal to answer. */
async function verified(jws: string, environments: readonly AppleEnvironment[], env: Env): Promise<AppleTransaction | Response> {
  let t: AppleTransaction;
  try {
    t = await getApple(env).transaction(jws, environments);
  } catch (e) {
    if (e instanceof BadAppleSignature) return json({ error: "bad_transaction" }, 400);
    if (e instanceof AppleUnavailable) return json({ error: "apple_unavailable" }, 503);
    throw e;
  }
  // the library checks the bundle id and the environment; checked again here, with the product, so neither can widen by mistake
  if (!t.transactionId || t.bundleId !== APPLE_BUNDLE_ID || t.productId !== APPLE_FAST_SCAN_PRODUCT || !environments.includes(t.environment as AppleEnvironment)) return json({ error: "bad_transaction" }, 400);
  return t;
}

/** What the app does with an answer: `recorded` and `revoked` finish the transaction; every refusal keeps it for a later try. */
const done = (state: "recorded" | "revoked", caseId: string | undefined) => json({ state, caseId: caseId ?? null });

/**
 * POST /api/v1/apple/transaction (form: signedTransaction, Apple's JWS from StoreKit). Signed-in only; the switch on
 * (403 payments_off). Then:
 * - not verified (signature chain to Apple's root, bundle id, product, an environment the switch takes): 400 bad_transaction;
 * - a transaction already recorded: for the same account, its paid move and Sandbox hold run again (a no-op once done;
 *   finishes a record a crash cut short) and it is answered again (it pays once); for another, 409 other_account;
 * - its appAccountToken must be a pending `apple` row of this account (409 unknown_purchase, 409 other_account);
 * - revoked by Apple: nothing is given ("revoked"; the app finishes it);
 * - else the transaction id goes on the row (one row per transaction, the database's rule), and the row takes Stripe's
 *   paid move, with Apple's own price (US dollars only) and currency. A Sandbox purchase is test money and is tied to the
 *   case it was bought for, so it never stands in for a live scan elsewhere.
 * Answers { state: "recorded" | "revoked", caseId }. The app opens the case's pay screen after "recorded".
 */
export async function recordAppleTransaction(form: FormData, deps: PaymentDeps & { store?: Store } = defaults()): Promise<Response> {
  const jws = form.get("signedTransaction");
  if (typeof jws !== "string" || !jws) return json({ error: "bad_request" }, 400);
  const viewer = await requireViewer("/");
  const mode = appleMode(deps.env);
  if (!mode.on) return json({ error: "payments_off" }, 403);
  const t = await verified(jws, mode.environments, deps.env);
  if (t instanceof Response) return t;

  const ledger = (deps.store ?? (await getServerStore())).purchases;
  const at = new Date(deps.now()).toISOString();
  const live = t.environment === "Production";
  // Both steps are conditional (paid from pending only; hold only a paid, unheld, unused scan), so running them again on
  // a row a crash left half done finishes it, and on a finished or refunded row changes nothing.
  const settle = async (row: Purchase) => {
    const usd = t.currency === "USD" && t.priceMilli != null;
    await ledger.move(row.id, "paid", { at, amountCents: usd ? Math.round(t.priceMilli! / 10) : undefined, currency: t.currency?.toLowerCase() });
    // a Sandbox scan is held for its case, unless the case was deleted meanwhile: then it stays on the account
    const target = !live && row.intendedCaseId ? await (deps.store ?? (await getServerStore())).cases.get(row.intendedCaseId) : null;
    if (target && !target.deletedAt) await ledger.holdScan(row.id, target.id);
    return done("recorded", row.intendedCaseId);
  };
  const already = async (): Promise<Response | null> => {
    const seen = await ledger.byAppleTransaction(t.transactionId);
    if (!seen) return null;
    if (seen.accountId !== viewer.id) return json({ error: "other_account" }, 409);
    if (t.revoked) {
      await ledger.move(seen.id, "refunded", { at });
      return done("revoked", seen.intendedCaseId);
    }
    return settle(seen);
  };
  const again = await already();
  if (again) return again;

  const token = t.appAccountToken ? await ledger.get(t.appAccountToken) : null;
  if (!token || token.source !== "apple" || token.kind !== "fast_scan") return json({ error: "unknown_purchase" }, 409);
  if (token.accountId !== viewer.id) return json({ error: "other_account" }, 409);
  if (t.revoked) return done("revoked", token.intendedCaseId);

  // a second transaction for one start (two purchases made from one token): it is a payment too, and gets its own row
  let row = token;
  if (token.status !== "pending" || token.appleTransactionId) {
    row = { ...token, id: randomUUID(), status: "pending", appleTransactionId: undefined, caseId: undefined, usedAt: undefined, paidAt: undefined, amountCents: undefined, currency: undefined, createdAt: at };
    if ((await ledger.insertOnce(row)) !== "ok") return json({ error: "try_again" }, 409);
  }
  const attached = await ledger.attachAppleTransaction(row.id, t.transactionId, live);
  // the same transaction recorded by a request at the same moment, or for another account
  if (attached === "taken") return (await already()) ?? json({ error: "try_again" }, 409);
  if (attached === "not_pending") return json({ error: "try_again" }, 409);

  return settle(row);
}

/** The environments a notification may come from: Sandbox always, Production once the app's Apple id is set. Independent of the switch, so a refund is recorded even with it off. */
export const noticeEnvironments = (env: Env): AppleEnvironment[] => (/^[1-9]\d*$/.test(env.APPLE_APP_APPLE_ID ?? "") ? ["Production", "Sandbox"] : ["Sandbox"]);

/**
 * POST /api/v1/apple/notifications, App Store Server Notifications V2. Public: Apple signs it, and the signature is the
 * guard; one that does not verify gets 400 and writes nothing. A notice id already handled answers 200 and changes
 * nothing. REFUND and REVOKE make Stripe's refund move (paid to refunded) on the row holding the transaction; no such row
 * yet answers 409, so Apple sends it again. Any other type answers 200 and changes nothing. The id is recorded after the
 * move: a move is idempotent, so a notice handled twice changes nothing more.
 */
export async function appleNotification(rawBody: string, deps: PaymentDeps & { store?: Store } = defaults()): Promise<Response> {
  let payload: unknown;
  try {
    payload = (JSON.parse(rawBody) as { signedPayload?: unknown }).signedPayload;
  } catch {
    payload = null;
  }
  if (typeof payload !== "string" || !payload) return json({ error: "bad_request" }, 400);
  const environments = noticeEnvironments(deps.env);
  const apple = getApple(deps.env);
  try {
    const n = await apple.notification(payload, environments);
    if (!n.id) return json({ error: "bad_signature" }, 400);
    const ledger = (deps.store ?? (await getServerStore())).purchases;
    if (await ledger.noticeSeen(n.id)) return json({ received: true, result: "seen" });
    let result = "ignored";
    if (n.type === "REFUND" || n.type === "REVOKE") {
      const t = n.signedTransaction ? await apple.transaction(n.signedTransaction, environments) : null;
      if (!t || t.bundleId !== APPLE_BUNDLE_ID) return json({ error: "bad_signature" }, 400);
      const row = await ledger.byAppleTransaction(t.transactionId);
      if (!row) throw new PurchaseNotFound(t.transactionId);
      result = await ledger.move(row.id, "refunded", { at: new Date(deps.now()).toISOString() });
    }
    await ledger.recordNotice(n.id, n.type);
    return json({ received: true, result });
  } catch (e) {
    if (e instanceof BadAppleSignature) return json({ error: "bad_signature" }, 400);
    if (e instanceof AppleUnavailable) return json({ error: "apple_unavailable" }, 503);
    if (e instanceof PurchaseNotFound) return json({ error: "no_purchase" }, 409);
    console.error("apple notification:", (e as Error).message);
    return json({ error: "write_failed" }, 500);
  }
}
