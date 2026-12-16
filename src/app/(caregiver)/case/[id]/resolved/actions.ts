"use server";

import { redirect } from "next/navigation";
import { isScanCase } from "@/lib/case/route";
import { deleteCase, demoClockFor } from "@/lib/caseFlow";
import { caseAccess, requireViewer } from "@/lib/server/access";
import { refreshBack } from "@/lib/server/cases";
import { SCAN_DELETED_HREF } from "@/lib/deleteScanText";
import { getServerStore } from "@/lib/server/store";

/**
 * Deletes a case for its owner (deleteCase, the one deletion path). A practice case: "Delete documents, findings and
 * responses" on its resolved screen (DELETE_TEXT), then /snap. A Fast Scan case: "Delete this scan" on its questions, 4a,
 * 4b and answer screens (DELETE_SCAN_TEXT), then Account; caseAccess opens it while PRACTICE_CASES is off, as every
 * Fast Scan screen. A Fast Scan delete that fails (a stored photo that cannot be removed) says so and keeps the case for
 * the next tap, which finishes it; a tap on a scan already deleted (a second tap, an old page) lands where the first did.
 * Someone else's case, deleted or not, answers as caseAccess does: not found.
 */
export async function deleteCaseAction(id: string): Promise<{ error: "delete_failed" } | void> {
  const viewer = await requireViewer(`/case/${id}`);
  const was = await (await getServerStore()).cases.get(id);
  // a Fast Scan case has no fixture; its tombstone no longer says it was a scan (deleteCaseData blanks `eligibility`)
  if (was?.deletedAt && was.ownerId === viewer.id && !was.fixtureKey) {
    refreshBack();
    redirect(SCAN_DELETED_HREF);
  }
  const { store, c, actor } = await caseAccess(id, {}, { write: true });
  const scan = isScanCase(c);
  if (!scan) {
    await deleteCase(store, id, actor, (await demoClockFor(store)).now());
    refreshBack();
    redirect("/snap");
  }
  try {
    await deleteCase(store, id, actor, new Date().toISOString());
  } catch {
    // fixed text: the error can quote a row or a path
    console.error("scan delete failed: a store write failed");
    return { error: "delete_failed" };
  }
  refreshBack();
  redirect(SCAN_DELETED_HREF);
}
