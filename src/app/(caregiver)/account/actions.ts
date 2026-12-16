"use server";

import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/server/access";
import { cleanName } from "@/lib/server/accounts";
import { deleteAccount } from "@/lib/server/deleteAccount";
import { getServerStore } from "@/lib/server/store";
import { getViewerWithoutRecord } from "@/lib/server/supabaseAuth";
import { SIGN_OUT_URL } from "@/lib/signIn";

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
 */
export async function deleteAccountAction(): Promise<void> {
  const viewer = await getViewerWithoutRecord();
  if (!viewer) redirect("/sign-in?next=%2Faccount");
  let deleted = true;
  try {
    await deleteAccount(await getServerStore(), viewer.id);
  } catch {
    // fixed text: the error can quote a row
    console.error("account delete failed: a store write failed");
    deleted = false;
  }
  redirect(deleted ? SIGN_OUT_URL : "/account?profile=delete_failed");
}
