"use client";

import { useState, useTransition } from "react";
import { deleteCaseAction } from "@/app/(caregiver)/case/[id]/resolved/actions";
import { DELETE_SCAN_TEXT } from "@/lib/deleteScanText";
import { SpinnerIcon } from "./icons";
import { TEXT_CLASS } from "./TextAction";

const SUMMARY = TEXT_CLASS + " cursor-pointer list-none [&::-webkit-details-marker]:hidden";

/**
 * "Delete this scan", on a Fast Scan case's questions, 4a, 4b (and the answer in 4b's place) and answer screens: built
 * as Account's "Delete my account", a text action that opens what goes and what stays, then one outlined button. It has
 * no form of its own (4a's screen is a form), so it works only with JavaScript, as the server action it calls. Deleted:
 * Account says so (deleteCaseAction). Not deleted: the line shows here and the button works again.
 */
export function DeleteScan({ id, photo }: { id: string; photo: boolean }) {
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const run = () => {
    if (pending) return;
    setFailed(false);
    start(async () => {
      try {
        if (await deleteCaseAction(id)) setFailed(true);
      } catch (e) {
        // the redirect to Account is Next's own navigation; anything else did not delete
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setFailed(true);
      }
    });
  };
  return (
    <details className="w-full">
      <summary className={SUMMARY}>{DELETE_SCAN_TEXT.action}</summary>
      <div className="mt-1 flex flex-col gap-3 rounded-card bg-paper-2 px-4 py-3">
        <p className="text-sm">{photo ? DELETE_SCAN_TEXT.withPhoto : DELETE_SCAN_TEXT.withoutPhoto}</p>
        <p className="text-sm">{DELETE_SCAN_TEXT.undone}</p>
        <button
          type="button"
          onClick={run}
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
          className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-input border border-ink bg-transparent px-5 font-medium text-ink"
        >
          {pending && <SpinnerIcon />}
          {DELETE_SCAN_TEXT.action}
        </button>
        <p role="status" className="text-sm font-medium text-accent-deep">
          {failed ? DELETE_SCAN_TEXT.failed : ""}
        </p>
      </div>
    </details>
  );
}
