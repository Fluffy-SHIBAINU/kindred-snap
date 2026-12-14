import { notFound, redirect } from "next/navigation";
import { getPayments, type SessionView } from "@/lib/adapters/payments";
import type { PurchaseKind } from "@/lib/types";
import { requireViewer } from "./access";
import { paymentMode } from "./paymentSwitch";
import { markPaid } from "./payments";
import { getServerStore } from "./store";

type Env = Record<string, string | undefined>;
type Query = Record<string, string | string[] | undefined>;

export type PayReturn =
  | { state: "paid"; amountCents: number | null; caseHref: string | null }
  | { state: "confirming" }
  | { state: "cancelled"; kind: PurchaseKind; caseId: string | null; caseHref: string | null };

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : null);

/** Where the app variant always ends: the app reloads the case from the server, which decides 5a, 5b or 5c. */
export const APP_RETURN = "kindredsnap://paid";

/**
 * The app variant (`client=app`, plan §1.6): Safari has no Kindred session, so no sign-in is asked and nothing of an
 * account or a case is read out. After paying, the same mark-paid move as the webhook's runs from Stripe's own record
 * of the session; a cancel writes nothing. Every address, valid, unknown or garbage, ends the same way: the hand-back to
 * the app. The address grants nothing (A12): only a session Stripe itself reports paid moves a purchase. With no kind able
 * to take a payment (paymentMode off for both), nobody could have paid through this deployment: neither Stripe nor the
 * store is asked, and the hand-back is the same.
 */
export async function markAppReturn(sessionId: string | null, env: Env = process.env, now: () => number = Date.now): Promise<void> {
  if (sessionId && (paymentMode("fast_scan", env).on || paymentMode("case_review", env).on)) {
    try {
      const store = await getServerStore();
      const view = await getPayments(env).getSession(sessionId);
      const row = view?.purchaseId ? await store.purchases.get(view.purchaseId) : null;
      if (view && row && row.stripeCheckoutSessionId === view.id) await markPaid(store.purchases, view, new Date(now()).toISOString());
    } catch (e) {
      // the webhook marks it anyway; the app's reload shows 5c until then
      console.error("pay return (app): not marked here:", (e as Error).message);
    }
  }
}

/**
 * The app variant's answer: a route handler (pay/return/app/route.ts, where the proxy rewrites it) so the hand-back is a
 * real 303 with Location, not a streamed page's client-side redirect, which Safari may not follow to the app.
 */
export async function appReturnResponse(sessionId: string | null, env: Env = process.env, now: () => number = Date.now): Promise<Response> {
  await markAppReturn(sessionId, env, now);
  return new Response(null, { status: 303, headers: { location: APP_RETURN, "cache-control": "no-store" } });
}

/**
 * /pay/return, where Stripe sends the person back: `session_id` after paying, `purchase` after cancelling. Signed-in only.
 * The purchase must be the signed-in account's own, or the page is the not-found page: the address alone grants nothing.
 * After paying, the session is read from Stripe and the same mark-paid move as the webhook's runs, so whichever comes
 * first marks it and the other changes nothing. Stripe's customer fields are never read out. A Fast Scan goes on to its
 * case's pay screen (screens.ts payScreen), which runs the paid scan.
 */
export async function payReturnScreen(query: Query, env: Env = process.env, now: () => number = Date.now): Promise<PayReturn> {
  const sessionId = one(query.session_id);
  const purchaseId = one(query.purchase);
  if (query.client === "app") {
    // the proxy sends this variant to the route handler; the page answers the same way if it is ever reached
    await markAppReturn(sessionId, env, now);
    redirect(APP_RETURN);
  }
  const back = sessionId ? `/pay/return?session_id=${encodeURIComponent(sessionId)}` : `/pay/return?purchase=${encodeURIComponent(purchaseId ?? "")}`;
  const viewer = await requireViewer(back);
  if (!sessionId && !purchaseId) notFound();
  const store = await getServerStore();
  const ledger = store.purchases;

  /** The case to go back to: only the viewer's own, and only while it is not deleted. */
  const caseHref = async (id: string | undefined) => {
    const c = id ? await store.cases.get(id) : null;
    return c && c.ownerId === viewer.id && !c.deletedAt ? `/case/${c.id}` : null;
  };

  // A Fast Scan goes on to its case's pay screen (5a, 5b or 5c), which reads the ledger and runs the paid scan
  const toCase = async (row: { kind: PurchaseKind; intendedCaseId?: string }) => {
    const href = row.kind === "fast_scan" ? await caseHref(row.intendedCaseId) : null;
    if (href) redirect(`${href}/pay`);
  };

  if (!sessionId) {
    const row = await ledger.get(purchaseId!);
    if (!row || row.accountId !== viewer.id) notFound();
    await toCase(row);
    if (row.status === "pending" || row.status === "expired") return { state: "cancelled", kind: row.kind, caseId: row.intendedCaseId ?? null, caseHref: await caseHref(row.intendedCaseId) };
    return { state: "paid", amountCents: row.amountCents ?? null, caseHref: await caseHref(row.caseId ?? row.intendedCaseId) };
  }

  let view: SessionView | null;
  try {
    view = await getPayments(env).getSession(sessionId);
  } catch (e) {
    // no keys here means nobody could have paid through this deployment
    if (!env.STRIPE_SECRET_KEY && !globalThis.__snapPayments) notFound();
    console.error("pay return: Stripe session not read:", (e as Error).message);
    return { state: "confirming" };
  }
  const row = view?.purchaseId ? await ledger.get(view.purchaseId) : null;
  if (!view || !row || row.accountId !== viewer.id || row.stripeCheckoutSessionId !== view.id) notFound();
  await markPaid(ledger, view, new Date(now()).toISOString());
  const after = (await ledger.get(row.id))!;
  await toCase(after);
  if (after.status === "expired" || view.status === "expired") return { state: "cancelled", kind: after.kind, caseId: after.intendedCaseId ?? null, caseHref: await caseHref(after.intendedCaseId) };
  if (after.status === "pending") return { state: "confirming" };
  return { state: "paid", amountCents: view.amountCents ?? after.amountCents ?? null, caseHref: await caseHref(after.caseId ?? after.intendedCaseId) };
}
