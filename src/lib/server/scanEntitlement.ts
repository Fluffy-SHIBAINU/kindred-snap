import { randomUUID } from "node:crypto";
import type { Purchases } from "@/lib/adapters/store/types";
import type { Purchase } from "@/lib/types";

/**
 * Which scan a Fast Scan case runs on while PAYMENTS_SCAN is `test` or `live` (plan §5 PR 5, A1 to A3, A13). Ledger only:
 * no Stripe call, no screen. With the switch off, src/lib/server/scan.ts never comes here (A14).
 *
 * The order: write the account's free row for this mode (the unique index purchases_one_free, per account, kind and
 * mode, lets one write win, so two first scans at the same moment make one free row); then claim the scan this case
 * already holds, else the free one, else the oldest unused paid one (each claim is one conditional update, so two cases
 * at the same moment cannot both take the one scan); else "payment_needed". The database decides both races, never a
 * read in this code.
 */

export type Entitlement = { ok: true; scan: Purchase } | { ok: false; error: "payment_needed" };

export async function claimScanFor(ledger: Purchases, accountId: string, caseId: string, livemode: boolean, at: string): Promise<Entitlement> {
  // "exists" when the account already has its free row of this mode, used or not: nothing is written then
  await ledger.insertOnce({ id: randomUUID(), accountId, kind: "fast_scan", source: "free", livemode, status: "paid", amountCents: 0, createdAt: at, paidAt: at });
  let got = await ledger.claimScan(accountId, caseId, livemode);
  // The case holds an unused scan of the other mode (a test scan on a case now run in live, or the reverse): it goes
  // back to the account, and this mode's scan is claimed instead, so a test scan never stands in for a live one.
  if (got && got.livemode !== livemode && !got.usedAt && (await ledger.releaseScan(got.id, caseId))) got = await ledger.claimScan(accountId, caseId, livemode);
  // A refunded or disputed scan the case holds allows no re-run (plan §2.2); one scan per case means none can be added.
  if (!got || got.status !== "paid") return { ok: false, error: "payment_needed" };
  // A used scan of any mode is a re-run on the case it paid for (an `open` row from before the switch included).
  if (got.livemode !== livemode && !got.usedAt) return { ok: false, error: "payment_needed" };
  return { ok: true, scan: got };
}

/** A case being deleted gives back the scan it claimed and did not use (A13). A used scan stays used; nothing is refunded. */
export async function releaseHeldScan(ledger: Purchases, accountId: string, caseId: string): Promise<void> {
  for (const p of await ledger.forAccount(accountId)) if (p.kind === "fast_scan" && p.caseId === caseId && !p.usedAt) await ledger.releaseScan(p.id, caseId);
}
