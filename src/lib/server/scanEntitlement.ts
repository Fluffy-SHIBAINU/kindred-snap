import { randomUUID } from "node:crypto";
import type { Purchases } from "@/lib/adapters/store/types";
import type { Purchase } from "@/lib/types";
import { forgottenId } from "./deleteAccount";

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

/**
 * An Apple Sandbox purchase (TestFlight, App Review): test money, tied to the case it was bought for when it is recorded
 * (applePay.ts). On the case that holds it, it runs in either mode, so a reviewer's purchase on a live server runs its
 * scan; it is never claimed by another case in live mode (claimScan takes only this mode's rows), and it writes no free row.
 */
const sandboxHeld = (p: Purchase, caseId: string) => p.source === "apple" && !p.livemode && p.caseId === caseId;

/**
 * Whether an earlier, deleted account of this same sign-in used its free scan of this mode (deleteAccount keeps that row
 * under the one-way forgottenId). Always false without ACCOUNT_FORGET_SECRET.
 */
async function freeUsedBefore(ledger: Purchases, accountId: string, livemode: boolean): Promise<boolean> {
  const was = forgottenId(accountId);
  return was != null && (await ledger.forAccount(was)).some((p) => p.kind === "fast_scan" && p.source === "free" && p.livemode === livemode);
}

export async function claimScanFor(ledger: Purchases, accountId: string, caseId: string, livemode: boolean, at: string): Promise<Entitlement> {
  // "exists" when the account already has its free row of this mode, used or not: nothing is written then. None after a
  // deleted account of the same sign-in used it.
  if (!(await freeUsedBefore(ledger, accountId, livemode))) await ledger.insertOnce({ id: randomUUID(), accountId, kind: "fast_scan", source: "free", livemode, status: "paid", amountCents: 0, createdAt: at, paidAt: at });
  let got = await ledger.claimScan(accountId, caseId, livemode);
  // A scan refunded or disputed before it was used is no use to the case: it goes back to the account (where nothing
  // claims it again), so the case can take another.
  if (got && got.status !== "paid" && !got.usedAt && (await ledger.releaseScan(got.id, caseId))) got = await ledger.claimScan(accountId, caseId, livemode);
  // The case holds an unused scan of the other mode (a test scan on a case now run in live, or the reverse): it goes
  // back to the account, and this mode's scan is claimed instead, so a test scan never stands in for a live one.
  if (got && got.livemode !== livemode && !got.usedAt && !sandboxHeld(got, caseId) && (await ledger.releaseScan(got.id, caseId))) got = await ledger.claimScan(accountId, caseId, livemode);
  // A refunded or disputed scan the case holds allows no re-run (plan §2.2); one scan per case means none can be added.
  if (!got || got.status !== "paid") return { ok: false, error: "payment_needed" };
  // A used scan of any mode is a re-run on the case it paid for (an `open` row from before the switch included).
  if (got.livemode !== livemode && !got.usedAt && !sandboxHeld(got, caseId)) return { ok: false, error: "payment_needed" };
  return { ok: true, scan: got };
}

/**
 * What claimScanFor would do for this case, read only (nothing is written): the key for the "before running" form.
 * - "rerun": the case holds a used scan, so a re-run is free (no first-scan line: it would be untrue);
 * - "no_rerun": the case's used scan was refunded or is disputed, so it allows no re-run (plan §2.2);
 * - "free_first": the account's free scan of this mode is not used yet (also when it went back after a non-answer);
 * - "paid_unused": the account holds an unused paid scan of this mode (one that went back after a non-answer);
 * - "pay": nothing usable; the next scan is paid for.
 * tests/purchases.contract.test.ts checks that each key says what the claim then does.
 */
export type ScanPeek = "rerun" | "no_rerun" | "free_first" | "paid_unused" | "pay";

export async function peekScan(ledger: Purchases, accountId: string, caseId: string, livemode: boolean): Promise<ScanPeek> {
  const scans = (await ledger.forAccount(accountId)).filter((p) => p.kind === "fast_scan");
  const held = scans.find((p) => p.caseId === caseId);
  if (held?.usedAt) return held.status === "paid" ? "rerun" : "no_rerun";
  if (held && held.status === "paid" && (held.livemode === livemode || sandboxHeld(held, caseId))) return held.source === "free" ? "free_first" : "paid_unused";
  const usable = (p: Purchase) => p.livemode === livemode && p.status === "paid" && !p.caseId && !p.usedAt;
  const free = scans.find((p) => p.source === "free" && p.livemode === livemode);
  if (free ? usable(free) : !(await freeUsedBefore(ledger, accountId, livemode))) return "free_first";
  return scans.some((p) => p.source !== "free" && usable(p)) ? "paid_unused" : "pay";
}

/**
 * Settles a scan a stored answer left claimed and unused (the database failed between storing the answer and marking
 * the scan): used when the answer uses a scan, else given back (A5). Run on the next visit to the answer.
 */
export async function settleHeldScan(ledger: Purchases, accountId: string, caseId: string, usesScan: boolean, at: string): Promise<void> {
  for (const p of await ledger.forAccount(accountId)) {
    if (p.kind !== "fast_scan" || p.caseId !== caseId || p.usedAt) continue;
    if (usesScan) await ledger.useScan(p.id, caseId, at);
    else await ledger.releaseScan(p.id, caseId);
  }
}

/** A case being deleted gives back the scan it claimed and did not use (A13). A used scan stays used; nothing is refunded. */
export async function releaseHeldScan(ledger: Purchases, accountId: string, caseId: string): Promise<void> {
  for (const p of await ledger.forAccount(accountId)) if (p.kind === "fast_scan" && p.caseId === caseId && !p.usedAt) await ledger.releaseScan(p.id, caseId);
}
