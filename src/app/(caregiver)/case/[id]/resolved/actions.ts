"use server";

import { redirect } from "next/navigation";
import { deleteCase, demoClockFor } from "@/lib/caseFlow";
import { caseAccess } from "@/lib/server/access";
import { refreshBack } from "@/lib/server/cases";

/** "Delete documents, findings and responses": what DELETE_TEXT (caseFlow.ts) says goes and stays. */
export async function deleteCaseAction(id: string): Promise<void> {
  const { store, actor } = await caseAccess(id, {}, { write: true });
  await deleteCase(store, id, actor, (await demoClockFor(store)).now());
  refreshBack();
  redirect("/snap");
}
