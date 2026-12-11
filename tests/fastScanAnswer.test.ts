import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerFor, CANT_CHECK, SCREEN, USES_SCAN, type AnswerKey } from "@/lib/fastScan/answer";
import { scan, type Finding, type Outcome } from "@/lib/fastScan/rules";
import { readSheet } from "@/lib/fastScan/sheet";

const finding = (over: Partial<Finding>): Finding => ({
  outcome: "discount",
  fplHundredths: 23534,
  discountPercent: 75,
  warnings: [],
  evidence: [{ path: "eligibility.discount_tiers", quote: "q", sourceId: "s" }],
  limitedBand: false,
  upperLimit: null,
  termsBand: null,
  hardship: false,
  protectedBy: null,
  uninsuredDiscount: false,
  insuredExcluded: false,
  ...over,
});

// The titles' keys in the signed-off mocks (STRINGS.md, source/strings.js).
const APPROVED_TITLES: Record<AnswerKey, string> = {
  likely: "A Reduction Looks Likely",
  possible: "A Reduction Is Possible",
  none: "No Reduction Found",
  more: "We Need One More Answer",
  silent: "The Policy Doesn’t Say What Happens at Your Income",
  cant: "We Can’t Check This Hospital Yet",
  qmb: "You May Not Owe This at All",
};

describe("each outcome's screen and whether it uses a scan", () => {
  const cases: Array<[Outcome, Partial<Finding>, AnswerKey, string, boolean, boolean]> = [
    ["free_care", { discountPercent: 100 }, "likely", "6a", true, true],
    ["discount", {}, "likely", "6a", true, true],
    ["assistance", { discountPercent: null }, "likely", "6a", true, true],
    ["above_levels", { discountPercent: null, upperLimit: 50000 }, "possible", "6b", true, true],
    ["above_levels", { discountPercent: null }, "none", "6c", true, false],
    ["not_resident", { fplHundredths: null, discountPercent: null }, "none", "6c", true, false],
    ["needs_income", { fplHundredths: null, discountPercent: null }, "more", "6d", false, false],
    ["policy_silent", { discountPercent: null }, "silent", "6e", false, false],
    ["no_income_rules", { fplHundredths: null, discountPercent: null }, "cant", "6f", false, false],
    ["not_owed", { fplHundredths: null, discountPercent: 100, protectedBy: "qmb" }, "qmb", "6g", false, false],
  ];

  it.each(cases)("%s %j: %s (%s)", (outcome, over, key, screen, usesScan, caseReview) => {
    const a = answerFor(finding({ outcome, ...over }));
    expect(a.key).toBe(key);
    expect(a.screen).toBe(screen);
    expect(a.titleKey).toBe(`${key}.title`);
    expect(a.usesScan).toBe(usesScan);
    expect(a.caseReview).toBe(caseReview);
  });

  it("covers every outcome", () => {
    const all: Outcome[] = ["free_care", "discount", "assistance", "not_owed", "above_levels", "not_resident", "needs_income", "policy_silent", "no_income_rules"];
    expect(new Set(cases.map((c) => c[0]))).toEqual(new Set(all));
  });

  it("uses a scan for likely, possible and no reduction found only (Q5)", () => {
    expect(Object.entries(USES_SCAN).filter(([, uses]) => uses).map(([k]) => k).sort()).toEqual(["likely", "none", "possible"]);
  });

  it("maps the seven answers to 6a to 6g, each to an approved title", () => {
    expect(Object.values(SCREEN).sort()).toEqual(["6a", "6b", "6c", "6d", "6e", "6f", "6g"]);
    expect(Object.keys(APPROVED_TITLES).sort()).toEqual(Object.keys(SCREEN).sort());
  });

  it("can't check a hospital without using a scan", () => {
    expect(CANT_CHECK).toMatchObject({ key: "cant", screen: "6f", usesScan: false, caseReview: false });
  });
});

describe("Medicaid or QMB", () => {
  it("never uses a scan and never offers Case review, whatever the sheet says", () => {
    for (const protectedBy of ["qmb", "medicaid"] as const) {
      const a = answerFor(finding({ outcome: "not_owed", protectedBy, warnings: ["assets_counted"], insuredExcluded: true }));
      expect(a).toMatchObject({ key: "qmb", screen: "6g", usesScan: false, caseReview: false });
    }
  });

  it("uses the approved QMB line for QMB and a new key for Medicaid", () => {
    expect(answerFor(finding({ outcome: "not_owed", protectedBy: "qmb" })).bodyKey).toBe("qmb.body");
    expect(answerFor(finding({ outcome: "not_owed", protectedBy: "medicaid" })).bodyKey).toBe("qmb.body.medicaid");
  });
});

describe("what lowers likely to possible", () => {
  it.each([
    ["an asset test", { warnings: ["assets_counted"] }, "possible.body.assets"],
    ["the insured exclusion", { insuredExcluded: true }, "possible.body.insuredExcluded"],
    ["a band on full charges for an insured household", { warnings: ["insured_share_not_reduced"], limitedBand: true }, "possible.body.insuredShare"],
    ["a band with limits", { limitedBand: true }, "possible.body.bandLimit"],
  ] as Array<[string, Partial<Finding>, string]>)("%s", (_name, over, bodyKey) => {
    for (const outcome of ["free_care", "discount", "assistance"] as const) {
      expect(answerFor(finding({ outcome, ...over }))).toMatchObject({ key: "possible", bodyKey, usesScan: true, caseReview: true });
    }
  });

  it("never changes a no-reduction answer or a non-answer", () => {
    const lowering = { warnings: ["assets_counted" as const], insuredExcluded: true };
    expect(answerFor(finding({ outcome: "above_levels", ...lowering })).key).toBe("none");
    expect(answerFor(finding({ outcome: "not_resident", ...lowering })).key).toBe("none");
    expect(answerFor(finding({ outcome: "policy_silent", ...lowering })).key).toBe("silent");
    expect(answerFor(finding({ outcome: "needs_income", ...lowering })).key).toBe("more");
    expect(answerFor(finding({ outcome: "no_income_rules", ...lowering })).key).toBe("cant");
  });
});

describe("above every level", () => {
  it.each([
    ["an upper limit at or above the income", { upperLimit: 50000 }, "possible", "possible.body.otherHelp"],
    ["a band with other terms", { termsBand: { min_fpl_exclusive: "300", max_fpl_inclusive: "400", terms: "t" } }, "possible", "possible.body.otherHelp"],
    ["help for large medical bills", { hardship: true }, "possible", "possible.body.otherHelp"],
    ["an uninsured discount, insurance paid nothing", { uninsuredDiscount: true }, "possible", "possible.body.uninsured"],
    ["nothing else", {}, "none", "none.body.aboveLevels"],
  ] as const)("with %s", (_name, over, key, bodyKey) => {
    expect(answerFor(finding({ outcome: "above_levels", discountPercent: null, ...over }))).toMatchObject({ key, bodyKey });
  });
});

describe("body keys", () => {
  it("say why a likely answer is likely", () => {
    const program = [{ path: "programs.presumptive", quote: "q", sourceId: "s" }];
    expect(answerFor(finding({ outcome: "discount" })).bodyKey).toBe("likely.body");
    expect(answerFor(finding({ outcome: "free_care" })).bodyKey).toBe("likely.body.freeCare");
    expect(answerFor(finding({ outcome: "free_care", evidence: program })).bodyKey).toBe("likely.body.program");
    expect(answerFor(finding({ outcome: "assistance" })).bodyKey).toBe("likely.body.assistance");
    expect(answerFor(finding({ outcome: "assistance", evidence: program })).bodyKey).toBe("likely.body.programAssistance");
  });
});

describe("every shared case gets an answer", () => {
  const shared = JSON.parse(readFileSync("fixtures/fastscan/shared-cases.json", "utf8")) as {
    sheets: Record<string, unknown>;
    cases: Array<{ sheet: string; household: { size: number; annual_cents: number | null; state: string; programs: Array<"medicaid" | "qmb" | "snap">; insured: boolean | null } }>;
  };

  it("and together they reach all seven screens", () => {
    const keys = new Set<AnswerKey>();
    for (const c of shared.cases) {
      const h = c.household;
      keys.add(answerFor(scan(readSheet(shared.sheets[c.sheet]), { size: h.size, annualCents: h.annual_cents, state: h.state, programs: h.programs, insured: h.insured })).key);
    }
    keys.add(CANT_CHECK.key);
    expect([...keys].sort()).toEqual(Object.keys(SCREEN).sort());
  });
});
