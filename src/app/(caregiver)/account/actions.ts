"use server";

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/server/access";
import { cleanName } from "@/lib/server/accounts";
import { deleteAccount } from "@/lib/server/deleteAccount";
import { providerOf } from "@/lib/server/session";
import { getServerStore } from "@/lib/server/store";
import { getViewerWithoutRecord } from "@/lib/server/supabaseAuth";
import { appleRevokeUrl, SIGN_OUT_URL } from "@/lib/signIn";

/** Marks that this account's delete already went through Apple once (hash of the account id; 10 minutes). */
const APPLE_REVOKE_COOKIE = "snap_apple_revoke";
const offeredTo = (accountId: string) => createHash("sha256").update(accountId).digest("base64url");

/**
 * Saves the signed-in account's name. The row is always the session's own (viewer.id) and the email the session's;
 * nothing in the form names an account. Answers on Account: saved, too_long (nothing stored) or failed.
 */
export async function saveProfile(formData: FormData): Promise<void> {
  const viewer = await requireViewer("/account");
  const clean = cleanName(formData.get("name"));
  if (!clean.ok) redirect("/account?profile=too_long");
  let saved = true;
  try {
    await (await getServerStore()).accounts.saveName(viewer.id, viewer.email ?? "", clean.name, new Date().toISOString());
  } catch {
    // fixed text: the error can quote the row
    console.error("profile save failed: the accounts write failed");
    saved = false;
  }
  redirect(saved ? "/account?profile=saved" : "/account?profile=failed");
}

/**
 * "Delete my account": deleteAccount for the session's own account, then the Issuer's sign-out. On a failure the person
 * stays signed in on Account with a message, and the next tap finishes what the first left.
 *
 * An Apple account's first tap goes to the Issuer's Apple disconnect instead (App Store guideline 5.1.1(v): revoke the
 * Apple token), which comes back to Account with apple_revoked=1 and the confirm step open. Whatever Apple did (confirmed,
 * cancelled, refused, failed), the next tap within 10 minutes deletes, so the revoke never blocks a deletion. Only this
 * POST deletes: apple_revoked=1 in a link opens the step and allows nothing.
 */
export async function deleteAccountAction(): Promise<void> {
  const viewer = await getViewerWithoutRecord();
  if (!viewer) redirect("/sign-in?next=%2Faccount");
  const jar = await cookies();
  if (providerOf(viewer.id) === "apple" && jar.get(APPLE_REVOKE_COOKIE)?.value !== offeredTo(viewer.id)) {
    jar.set(APPLE_REVOKE_COOKIE, offeredTo(viewer.id), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
    redirect(appleRevokeUrl("/account"));
  }
  let deleted = true;
  try {
    await deleteAccount(await getServerStore(), viewer.id);
  } catch {
    // fixed text: the error can quote a row
    console.error("account delete failed: a store write failed");
    deleted = false;
  }
  if (deleted) jar.delete(APPLE_REVOKE_COOKIE);
  redirect(deleted ? SIGN_OUT_URL : "/account?profile=delete_failed");
}
