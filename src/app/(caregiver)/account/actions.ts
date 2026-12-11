"use server";

import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/server/access";
import { cleanName } from "@/lib/server/accounts";
import { getServerStore } from "@/lib/server/store";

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
