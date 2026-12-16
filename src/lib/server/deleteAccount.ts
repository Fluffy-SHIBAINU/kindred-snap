import { createHmac, randomUUID } from "node:crypto";
import type { Store } from "@/lib/adapters/store/types";
import type { Purchase } from "@/lib/types";

/**
 * Account deletion (App Store guideline 5.1.1(v)), one workflow for the web's Account page and the app's
 * (POST /api/v1/account/delete). The account id always comes from the verified session, never from the request.
 *
 * What goes: the `accounts` row (email, name), every case the account owns with its documents, findings, letters,
 * consent, response letters, resolution and audit rows, stored bill photos, and the case's lock row in `meta`, and the
 * account's bill photo read counts. What stays: the purchase rows
 * a refund or the tax record needs, and a used free scan, each moved to a one-way id (forgottenId) so nothing in them
 * names the person. PostgREST runs no transaction, so the steps are ordered to be run again: each is keyed on the
 * account id, and the account row goes last. A run that fails halfway leaves the person signed in, and the next tap
 * finishes it. A second run after a full one changes nothing.
 */

/** Names the secret for forgottenId. Read from the environment; never logged. */
export const FORGET_SECRET_ENV = "ACCOUNT_FORGET_SECRET";

type Env = Record<string, string | undefined>;

/**
 * The one-way id kept purchase rows move to: an HMAC of the account id under ACCOUNT_FORGET_SECRET, so the same account
 * always maps to the same id and nobody without the secret can turn it back. Null without the secret.
 */
export function forgottenId(accountId: string, env: Env = process.env): string | null {
  const secret = env[FORGET_SECRET_ENV];
  if (!secret) return null;
  return "forgotten:" + createHmac("sha256", secret).update(accountId).digest("hex");
}

/**
 * The rows that stay: every paid-for row, whatever store took the money, that took or may still take it (a refund, a
 * dispute and the tax record need it; a pending one can still be paid by a late notice, which finds it by its id), and a
 * free scan that was used (so a new sign-in of the same account gets no second free scan). An expired checkout, an
 * unused free scan and an `open` row (from before payments) carry nothing needed and go.
 */
export const keepOnDelete = (p: Purchase) =>
  (p.source !== "free" && p.source !== "open" && p.status !== "expired") || (p.source === "free" && !!p.usedAt);

export async function deleteAccount(store: Store, accountId: string, env: Env = process.env): Promise<void> {
  // without the secret the kept rows still lose the link, to a fresh random id; only the second-free-scan check is lost
  const keptAs = forgottenId(accountId, env) ?? "forgotten:" + randomUUID();
  await store.purchases.forgetAccount(accountId, keptAs, keepOnDelete);
  for (const c of await store.cases.list({ ownerId: accountId })) {
    await store.meta.delete("walk_lock_" + c.id);
    // a case's bill photo goes with it; a photo that cannot be removed throws here, before the account row goes
    await store.purgeCase(c.id, accountId);
  }
  await store.photoReads.forgetAccount(accountId);
  // Sign in with Apple: revoke the Apple token here, before the account row goes (Kindred ID offers /login?provider=apple&revoke=1; connected with the app's Apple sign-in)
  await store.accounts.remove(accountId);
}

/** What the confirm step says goes and stays, on the web and in the app (profileScreen carries it to both). */
export const DELETE_ACCOUNT_TEXT =
  "This deletes your account: your profile, every case, and the bills, notices and letters in them. A scan you paid for and have not used is lost. We keep a record of each payment and of a free scan you used, without your name or email, for refunds, tax and the one free scan per person. This does not delete your Google or Apple account, or anything in other Kindred services.";
