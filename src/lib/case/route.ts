import type { CaseState } from "@/lib/case/state";
import type { Eligibility } from "@/lib/types";

/** A Fast Scan case: started from the hospital picker, with no bill (src/lib/server/scan.ts). */
export const isScanCase = (c: { eligibility?: Eligibility }) => c.eligibility?.basis === "waive";

/** Resume-by-state: every case state has exactly one caregiver screen. */
export function screenFor(state: CaseState): "/snap" | "/working" | "/result" | "/done" | "/resolved" | "/scan" {
  switch (state) {
    case "created":
    case "reading":
    case "unreadable":
      return "/snap";
    case "needs_notice":
    case "connector_unavailable":
    case "comparing":
    case "checking_assistance":
    case "drafting":
    case "needs_review":
      return "/working";
    case "ready_to_send":
      return "/result";
    case "sent":
    case "responded":
      return "/done";
    case "resolved":
    case "closed":
      return "/resolved";
    // Fast Scan: the stored answer (Case review's screen comes with review_ready's edges)
    case "scanned":
    case "review_ready":
      return "/scan";
  }
}
