/**
 * From a Fast Scan finding to the answer screen (6a to 6g in the signed-off payments mocks) and
 * whether that answer uses up a scan.
 *
 * Shawn's decisions of 2026-12-11 (item 201): "likely", "possible" and "no reduction found" each
 * use a scan (Q5); "we need one more answer", "the policy doesn't say" and "we can't check this
 * hospital" use nothing. Medicaid or QMB ("you may not owe this at all") uses nothing and offers
 * neither a checkout nor Case review. It needs only the programs answer, so the scan flow
 * (src/lib/server/scan.ts) checks it before the pay step: 6g never reaches checkout.
 *
 * Words come by key, never as text. Each key names one approved line: STRINGS.md for the titles,
 * or the W number in the approved PR 3 wording list (2026-12-12) noted beside it. The screens fill the blanks.
 */
import type { Finding } from "./rules";

export type AnswerKey = "likely" | "possible" | "none" | "more" | "silent" | "cant" | "unreachable" | "qmb";

export const SCREEN: Record<AnswerKey, string> = {
  likely: "6a",
  possible: "6b",
  none: "6c",
  more: "6d",
  silent: "6e",
  cant: "6f",
  unreachable: "6f",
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
  unreachable: false,
  qmb: false,
};

export interface Answer {
  key: AnswerKey;
  screen: string;
  /** "<key>.title"; Medicaid's 6g has its own (W22), and so does Waive unreachable (W19). */
  titleKey: string;
  /** The first body line. On 6b it is the 6a line that would have shown, or the opener of W10 to W13. */
  bodyKey: string;
  /** 6b's reason lines, every one that applies, in the approved order (W5, W6/W7, W8, W9; above every level W10 to W13). */
  reasons: string[];
  /** 6f's closing line: "Nothing was charged." before any payment, W21 after one. Null on other screens. */
  footKey: string | null;
  usesScan: boolean;
  /** Only "likely" and "possible" may lead to Case review (decision 9: never after "none"). */
  caseReview: boolean;
}

export type AnswerOpts = {
  /** The cleared-list entry says the owner checked the sheet's quote on insured patients (src/lib/cleared.ts). */
  insuredQuoteChecked?: boolean;
  /** A 6f shown after a payment says W21 instead of "Nothing was charged." */
  afterPayment?: boolean;
};

function answer(key: AnswerKey, bodyKey: string, reasons: string[] = [], opts: AnswerOpts = {}, titleKey = `${key}.title`): Answer {
  const sixF = key === "cant" || key === "unreachable";
  return {
    key,
    screen: SCREEN[key],
    titleKey,
    bodyKey,
    reasons,
    footKey: sixF ? (opts.afterPayment ? "cant.afterPayment" /* W21 */ : "cant.nothingCharged") : null,
    usesScan: USES_SCAN[key],
    caseReview: key === "likely" || key === "possible",
  };
}

export function answerFor(f: Finding, opts: AnswerOpts = {}): Answer {
  switch (f.outcome) {
    case "not_owed":
      return f.protectedBy === "medicaid"
        ? answer("qmb", "qmb.body.medicaid" /* W24 */, [], opts, "qmb.title.medicaid" /* W22 */)
        : answer("qmb", "qmb.body");
    case "needs_income":
      return answer("more", "more.body.income");
    case "policy_silent":
      return answer("silent", f.gapBelow == null ? "silent.body.gap.below" /* W17 */ : "silent.body.gap.between" /* W16 */);
    case "no_income_rules":
      return noIncomeRules(opts);
    case "not_resident":
      return answer("none", "none.body.residency" /* W15 */);
    case "above_levels": {
      // Other help the sheet prints for this income keeps the door open; each that applies gets its line.
      const reasons = [
        ...(f.upperLimit != null ? ["possible.body.otherHelp.upperLimit" /* W10 */] : []),
        ...(f.termsBand ? ["possible.body.otherHelp.namedBand" /* W11 */] : []),
        ...(f.hardship ? ["possible.body.otherHelp.hardship" /* W12 */] : []),
        ...(f.uninsuredDiscount ? ["possible.body.uninsured" /* W13 */] : []),
      ];
      if (reasons.length) return answer("possible", "possible.body.otherHelp" /* the W10-W13 opener */, reasons);
      return answer("none", "none.body.aboveLevels" /* W14 */);
    }
    case "free_care":
    case "discount":
    case "assistance": {
      const program = f.evidence[0]?.path === "programs.presumptive";
      const body =
        f.outcome === "discount" ? "likely.body"
        : f.outcome === "assistance" ? (program ? "likely.body.programAssistance" /* W4 */ : "likely.body.assistance" /* W2 */)
        : program ? "likely.body.program" /* W3 */ : "likely.body.freeCare"; /* W1 */
      // What lowers "likely" to "possible", every one that applies, in the approved order.
      const reasons = [
        ...(f.warnings.includes("insured_share_not_reduced") ? ["possible.body.insuredShare" /* W5 */] : []),
        // full charges only matters for "Not sure"; after "No" the bill is the full charges (decided 2026-12-12)
        ...(f.bandGrossOnly && f.insured === null ? ["possible.body.bandLimit.fullCharges" /* W6 */] : []),
        ...(f.bandCondition ? ["possible.body.bandLimit.condition" /* W7 */] : []),
        // only on sheets whose quote the owner checked
        ...(f.insuredExcluded && opts.insuredQuoteChecked ? ["possible.body.insuredExcluded" /* W8 */] : []),
        ...(f.warnings.includes("assets_counted") ? ["possible.body.assets" /* W9 */] : []),
      ];
      return answer(reasons.length ? "possible" : "likely", body, reasons);
    }
  }
}

/** A hospital Fast Scan may not answer from: not cleared, held, missing, at another version or without its person check (plan 1.3). */
export const cantCheck = (opts: AnswerOpts = {}): Answer => answer("cant", "cant.body", [], opts);

/** A cleared sheet that sets no income levels (W18); never the "not one yet" line. */
export const noIncomeRules = (opts: AnswerOpts = {}): Answer => answer("cant", "cant.body.noIncomeRules" /* W18 */, [], opts);

/** Waive did not answer, or answered with something Snap cannot use (W19, W20). */
export const cantReach = (opts: AnswerOpts = {}): Answer => answer("unreachable", "unreachable.body" /* W20 */, [], opts, "unreachable.title" /* W19 */);

/** The answer for a cleared-sheet refusal (SheetRefusal in src/lib/cleared.ts). */
export const refusalAnswer = (reason: string, opts: AnswerOpts = {}): Answer =>
  reason === "waive_unreachable" || reason === "waive_error" ? cantReach(opts) : cantCheck(opts);
