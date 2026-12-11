"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { approveAndSend, closeCase, DEMO_CASE_ID, demoClockFor } from "@/lib/caseFlow";
import { caseAccess, requireViewer } from "@/lib/server/access";
import { hrefFor } from "@/lib/server/cases";
import { demoControlsEnabled } from "@/lib/server/flags";
import { isWalkId, sampleCaseHref, walkQuery, type WalkHints } from "@/lib/server/walk";

/** "Draft the letters and send": the one approval, then every draft is sent (simulated) and the case is `sent`. */
export async function approveAndSendAction(id: string, hints: WalkHints = {}): Promise<void> {
  if (id === DEMO_CASE_ID && !demoControlsEnabled()) {
    // the shared sample is never sent from the caregiver screens (an old link to /case/demo): the send lands on the account's own copy; the /demo video controls keep it
    await requireViewer(`/case/${DEMO_CASE_ID}/result`);
    refresh();
    redirect(sampleCaseHref("done", { sent: true }));
  }
  if (isWalkId(id)) {
    // the walk case is rebuilt (on a cold instance) and sent in one go; the hint carries "sent" to every later page
    const sent = { ...hints, sent: true };
    await caseAccess(id, sent, { write: true });
    refresh();
    redirect(`/case/${id}/done${walkQuery(sent)}`);
  }
  const { store, c, actor } = await caseAccess(id, {}, { write: true });
  // a press on a result screen the case has already left (Back, a second tab) moves on to where the case is now
  if (c.state !== "ready_to_send") {
    refresh();
    redirect(hrefFor(c));
  }
  await approveAndSend(store, id, actor, (await demoClockFor(store)).now());
  refresh();
  redirect(`/case/${id}/done`);
}

/** "Done for now": close the case without sending anything. */
export async function closeCaseAction(id: string): Promise<void> {
  const { store } = await caseAccess(id, {}, { write: true });
  await closeCase(store, id, (await demoClockFor(store)).now());
  refresh();
  redirect(`/case/${id}/resolved`);
}
