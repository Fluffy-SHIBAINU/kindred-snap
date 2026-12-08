"use server";

import { redirect } from "next/navigation";
import { canOpenCase, caseViewer } from "@/lib/server/access";
import { hrefFor, normalizeCode } from "@/lib/server/cases";
import { getServerStore } from "@/lib/server/store";

/** Finds the case by its code and sends the caregiver to its current screen. A case this viewer may not open answers as an unknown code. */
export async function resumeByCode(formData: FormData): Promise<void> {
  const code = normalizeCode(String(formData.get("code") ?? ""));
  const store = await getServerStore();
  const c = code ? (await store.cases.list({ code }))[0] : undefined;
  if (!c || !canOpenCase(await caseViewer(c.ownerId), c)) redirect("/resume?notfound=1");
  redirect(hrefFor(c));
}
