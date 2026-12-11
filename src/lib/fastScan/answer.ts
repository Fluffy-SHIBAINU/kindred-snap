/**
 * From a Fast Scan finding to the answer screen (6a to 6g in the signed-off payments mocks) and
 * whether that answer uses up a scan.
 *
 * Shawn's decisions of 2026-12-11 (item 201): "likely", "possible" and "no reduction found" each
 * use a scan (Q5); "we need one more answer", "the policy doesn't say" and "we can't check this
 * hospital yet" use nothing. Medicaid or QMB ("you may not owe this at all") uses nothing and
 * offers neither a checkout nor Case review. It needs only the programs answer, so the scan
 * flow (PR 3) must check it before the pay step (4a/4b): 6g never reaches checkout.
 *
 * Words come by key. `titleKey` is the mock's key for the approved title in STRINGS.md. `bodyKey`
 * names the line that says why; the keys marked NEW below have no approved wording yet.
 */
import type { Finding } from "./rules";

export type AnswerKey = "likely" | "possible" | "none" | "more" | "silent" | "cant" | "qmb";

export const SCREEN: Record<AnswerKey, string> = {
  likely: "6a",
  possible: "6b",
  none: "6c",
  more: "6d",
  silent: "6e",
  cant: "6f",
  qmb: "6g",
};

/** Q5: only a real answer from a cleared sheet uses a scan. */
export const USES_SCAN: Record<AnswerKey, boolean> = {
  likely: true,
  possible: true,
  none: true,
  more: false,
  silent: false,
  cant: false,
  qmb: false,
};

export interface Answer {
  key: AnswerKey;
  screen: string;
  titleKey: `${AnswerKey}.title`;
  bodyKey: string;
  usesScan: boolean;
  /** Only "likely" and "possible" may lead to Case review (decision 9: never after "none"). */
  caseReview: boolean;
}

function answer(key: AnswerKey, bodyKey: string): Answer {
  return { key, screen: SCREEN[key], titleKey: `${key}.title`, bodyKey, usesScan: USES_SCAN[key], caseReview: key === "likely" || key === "possible" };
}

export function answerFor(f: Finding): Answer {
  switch (f.outcome) {
    case "not_owed":
      // qmb.body is approved; NEW: qmb.body.medicaid.
      return answer("qmb", f.protectedBy === "medicaid" ? "qmb.body.medicaid" : "qmb.body");
    case "needs_income":
      return answer("more", "more.body.income"); // NEW
    case "policy_silent":
      return answer("silent", "silent.body.gap"); // NEW
    case "no_income_rules":
      return answer("cant", "cant.body");
    case "not_resident":
      return answer("none", "none.body.residency"); // NEW
    case "above_levels":
      // Other help the sheet prints for this income keeps the door open; so does an uninsured discount.
      if (f.upperLimit != null || f.termsBand || f.hardship) return answer("possible", "possible.body.otherHelp"); // NEW
      if (f.uninsuredDiscount) return answer("possible", "possible.body.uninsured"); // NEW
      return answer("none", "none.body.aboveLevels"); // NEW
    case "free_care":
    case "discount":
    case "assistance": {
      // A band with limits, or the insured share it does not reduce, makes it "possible".
      if (f.warnings.includes("insured_share_not_reduced")) return answer("possible", "possible.body.insuredShare"); // NEW
      if (f.limitedBand) return answer("possible", "possible.body.bandLimit"); // NEW
      // The only two things that lower "likely" (proposal, section 4).
      if (f.insuredExcluded) return answer("possible", "possible.body.insuredExcluded"); // NEW
      if (f.warnings.includes("assets_counted")) return answer("possible", "possible.body.assets"); // NEW
      const program = f.evidence[0]?.path === "programs.presumptive";
      if (f.outcome === "discount") return answer("likely", "likely.body");
      if (f.outcome === "assistance") return answer("likely", program ? "likely.body.programAssistance" : "likely.body.assistance"); // NEW
      return answer("likely", program ? "likely.body.program" : "likely.body.freeCare"); // NEW
    }
  }
}

/** The answer for a hospital Fast Scan cannot read: not cleared, held, or at another version (plan 1.3). Waive unreachable needs its own words. */
export const CANT_CHECK: Answer = answer("cant", "cant.body");
