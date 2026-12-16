import type { Purchase } from "@/lib/types";
import { requireAdmin } from "./adminUsers";
import { getServerStore } from "./store";

/** One purchase as the admin page shows it: no case id and nothing of a case, as on /admin/users. */
export type AdminPurchase = Pick<Purchase, "id" | "accountId" | "kind" | "source" | "livemode" | "status" | "amountCents" | "currency" | "createdAt" | "paidAt" | "fraudWarningAt" | "refundNote" | "stripePaymentIntentId" | "appleTransactionId">;

const row = (p: Purchase): AdminPurchase => ({
  id: p.id, accountId: p.accountId, kind: p.kind, source: p.source, livemode: p.livemode, status: p.status, amountCents: p.amountCents, currency: p.currency,
  createdAt: p.createdAt, paidAt: p.paidAt, fraudWarningAt: p.fraudWarningAt, refundNote: p.refundNote, stripePaymentIntentId: p.stripePaymentIntentId,
  appleTransactionId: p.appleTransactionId,
});

/**
 * /admin/payments (admins only, SNAP_ADMIN_EMAILS): purchase counts per account and mode (test, live), and the three lists that need a person:
 * duplicate payments (to refund by hand in Stripe), disputes, fraud warnings, and partial refunds with their refund note. Each row carries the Stripe payment id
 * the manual refund needs. Purchases made in the iPhone app (source `apple`) are listed on their own with Apple's transaction id: Apple makes their
 * refunds, never Stripe. Nothing of a case is read.
 */
export async function adminPaymentsScreen() {
  await requireAdmin();
  const store = await getServerStore();
  const all = await store.purchases.all();
  // shortcut: emails come from the newest accounts only (PostgREST answers at most 1000 rows); read them per account once there are more
  const emails = new Map((await store.accounts.newest(10_000)).rows.map((a) => [a.id, a.email]));
  // one row per account and mode: test-mode purchases are never added to live ones
  const perAccount = new Map<string, { accountId: string; email: string | null; livemode: boolean; total: number; apple: number; paid: number; pending: number; refunded: number }>();
  for (const p of all) {
    const key = `${p.livemode ? "live" : "test"}:${p.accountId}`;
    const a = perAccount.get(key) ?? { accountId: p.accountId, email: emails.get(p.accountId) ?? null, livemode: p.livemode, total: 0, apple: 0, paid: 0, pending: 0, refunded: 0 };
    a.total++;
    if (p.source === "apple") a.apple++;
    if (p.status === "paid") a.paid++;
    if (p.status === "pending") a.pending++;
    if (p.status === "refunded") a.refunded++;
    perAccount.set(key, a);
  }
  const newestFirst = (list: Purchase[]) => list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).map(row);
  return {
    accounts: [...perAccount.values()].sort((a, b) => b.total - a.total),
    duplicates: newestFirst(all.filter((p) => p.status === "duplicate_paid")),
    disputes: newestFirst(all.filter((p) => p.status === "disputed")),
    fraudWarnings: newestFirst(all.filter((p) => p.fraudWarningAt)),
    refundNotes: newestFirst(all.filter((p) => p.refundNote)),
    // started and never paid (a closed purchase sheet) is not listed
    apple: newestFirst(all.filter((p) => p.source === "apple" && p.status !== "pending")),
  };
}
