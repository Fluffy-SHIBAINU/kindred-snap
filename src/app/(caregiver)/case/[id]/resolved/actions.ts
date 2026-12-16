"use server";

import { redirect } from "next/navigation";
import { isScanCase } from "@/lib/case/route";
import { deleteCase, demoClockFor, finishDelete } from "@/lib/caseFlow";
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
  const store = await getServerStore();
  const was = await store.cases.get(id);
  // a Fast Scan case has no fixture; its tombstone no longer says it was a scan (deleteCaseData blanks `eligibility`).
  // A delete stopped after its tombstone (its audit row or the held scan) is finished here before it is reported.
  if (was?.deletedAt && was.ownerId === viewer.id && !was.fixtureKey) {
    if (!(await finish(() => finishDelete(store, id, was.ownerId, { id: was.ownerId, role: "helper" }, new Date().toISOString())))) return { error: "delete_failed" };
    refreshBack();
    redirect(SCAN_DELETED_HREF);
  }
  const { c, actor } = await caseAccess(id, {}, { write: true });
  if (!isScanCase(c)) {
    await deleteCase(store, id, actor, (await demoClockFor(store)).now());
    refreshBack();
    redirect("/snap");
  }
  if (!(await finish(() => deleteCase(store, id, actor, new Date().toISOString())))) return { error: "delete_failed" };
  refreshBack();
  redirect(SCAN_DELETED_HREF);
}

/** False when a store write failed; the log line is fixed text, since the error can quote a row or a path. */
async function finish(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch {
    console.error("scan delete failed: a store write failed");
    return false;
  }
}
