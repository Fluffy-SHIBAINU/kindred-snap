"use server";

import { redirect } from "next/navigation";
import { caseOffered, requireViewer } from "@/lib/server/access";
import { hrefFor, normalizeCode } from "@/lib/server/cases";
import { getServerStore } from "@/lib/server/store";

/**
 * Finds one of the viewer's own cases by its code and sends them to its current screen. The one query names the owner, so
 * another account's code and an unknown code take the same path and get the same answer.
 */
export async function resumeByCode(formData: FormData): Promise<void> {
  const viewer = await requireViewer("/resume");
  const code = normalizeCode(String(formData.get("code") ?? ""));
  const store = await getServerStore();
  // a case that is not offered (Fast Scan off, or a practice case with PRACTICE_CASES off) is not found, as an unknown code
  const c = code ? (await store.cases.list({ code, ownerId: viewer.id })).find((x) => !x.deletedAt && caseOffered(x)) : undefined;
  if (!c) redirect("/resume?notfound=1");
  redirect(hrefFor(c));
}
