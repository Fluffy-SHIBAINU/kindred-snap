import type { Metadata } from "next";
import { DataTable } from "@/components/staff/DataTable";
import { adminPaymentsScreen, type AdminPurchase } from "@/lib/server/adminPayments";
import { formatUsd } from "@/lib/money";
import { shownEmail } from "@/lib/signIn";

/** Read per request; never indexed. */
export const instant = false;
export const metadata: Metadata = { title: "Payments · Kindred Snap", robots: { index: false, follow: false } };

const when = (iso: string | undefined) => (iso ? iso.slice(0, 16).replace("T", " ") + " UTC" : "");
const KIND = { fast_scan: "Fast Scan", case_review: "Case review" } as const;
const THROUGH = { stripe: "Stripe", apple: "Apple", free: "Free", open: "Free" } as const;

/**
 * Admins only (SNAP_ADMIN_EMAILS): purchases per account, and duplicate payments, disputes and fraud warnings with the
 * Stripe payment id a manual refund needs. Refunds are made by hand in Stripe; nothing here changes a purchase. Purchases
 * from the iPhone app came through Apple, and Apple makes their refunds: they are listed with Apple's transaction id. No
 * case details, as on /admin/users.
 */
export default async function AdminPaymentsPage() {
  const { accounts, duplicates, disputes, fraudWarnings, refundNotes, apple } = await adminPaymentsScreen();
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-8">
      <h1 className="text-2xl">Payments</h1>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Purchases per Account</h2>
        <DataTable>
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Email</th>
              <th scope="col">Mode</th>
              <th scope="col">Purchases</th>
              <th scope="col">From Apple</th>
              <th scope="col">Paid</th>
              <th scope="col">Pending</th>
              <th scope="col">Refunded</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={`${a.livemode}:${a.accountId}`}>
                <td className="font-mono break-all">{a.accountId}</td>
                <td className="break-all">{shownEmail(a.email)}</td>
                <td>{a.livemode ? "Live" : "Test"}</td>
                <td className="font-mono">{a.total}</td>
                <td className="font-mono">{a.apple}</td>
                <td className="font-mono">{a.paid}</td>
                <td className="font-mono">{a.pending}</td>
                <td className="font-mono">{a.refunded}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </section>
      <PurchaseList title="Duplicate Payments" note="A second Case review payment for one case. Refund it by hand in Stripe." rows={duplicates} />
      <PurchaseList title="Disputes" note="Open or lost disputes." rows={disputes} />
      <PurchaseList title="Fraud Warnings" note="Stripe's early fraud warnings. Nothing is refunded automatically." rows={fraudWarnings} />
      <PurchaseList title="Partial Refunds" note="Purchases with part of the payment refunded in Stripe. The purchase stays paid." rows={refundNotes} />
      <PurchaseList
        title="Apple Purchases"
        note="Bought in the iPhone app through Apple. Apple makes any refund; it cannot be made by hand in Stripe. When Apple refunds one, Apple tells Snap and the purchase shows as refunded here. Test mode rows are Apple's Sandbox, not real money."
        rows={apple}
      />
    </main>
  );
}

function PurchaseList({ title, note, rows }: { title: string; note: string; rows: AdminPurchase[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl">{title}</h2>
      <p className="text-sm">{note}</p>
      {rows.length === 0 ? (
        <p className="text-sm">None.</p>
      ) : (
        <DataTable>
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Kind</th>
              <th scope="col">Paid through</th>
              <th scope="col">Amount</th>
              <th scope="col">Status</th>
              <th scope="col">Created</th>
              <th scope="col">Paid</th>
              <th scope="col">Fraud warning</th>
              <th scope="col">Refund note</th>
              <th scope="col">Stripe payment id or Apple transaction id</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="font-mono break-all">{p.accountId}</td>
                <td>{KIND[p.kind]}</td>
                <td>{THROUGH[p.source]}{p.livemode ? "" : " (test)"}</td>
                <td className="font-mono">{p.amountCents != null ? formatUsd(p.amountCents) : ""}</td>
                <td>{p.status}</td>
                <td className="font-mono whitespace-nowrap">{when(p.createdAt)}</td>
                <td className="font-mono whitespace-nowrap">{when(p.paidAt)}</td>
                <td className="font-mono whitespace-nowrap">{when(p.fraudWarningAt)}</td>
                <td>{p.refundNote ?? ""}</td>
                <td className="font-mono break-all">{p.stripePaymentIntentId ?? p.appleTransactionId ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}
