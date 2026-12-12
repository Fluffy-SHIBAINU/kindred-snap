"use server";

import { redirect } from "next/navigation";
import { isScanCase } from "@/lib/case/route";
import { requireViewer } from "@/lib/server/access";
import { hrefFor, normalizeCode } from "@/lib/server/cases";
import { fastScanOn } from "@/lib/server/flags";
import { getServerStore } from "@/lib/server/store";

/**
 * Finds one of the viewer's own cases by its code and sends them to its current screen. The one query names the owner, so
 * another account's code and an unknown code take the same path and get the same answer.
 */
export async function resumeByCode(formData: FormData): Promise<void> {
  const viewer = await requireViewer("/resume");
  const code = normalizeCode(String(formData.get("code") ?? ""));
  const store = await getServerStore();
  // with Fast Scan off its cases are not found, as an unknown code
  const c = code ? (await store.cases.list({ code, ownerId: viewer.id })).find((x) => !x.deletedAt && (fastScanOn() || !isScanCase(x))) : undefined;
  if (!c) redirect("/resume?notfound=1");
  redirect(hrefFor(c));
}
