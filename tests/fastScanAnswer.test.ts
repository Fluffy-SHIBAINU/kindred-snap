import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerFor, cantCheck, cantReach, refusalAnswer, SCREEN, USES_SCAN, type AnswerKey } from "@/lib/fastScan/answer";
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
  insured: true,
  bandGrossOnly: false,
  bandCondition: null,
  levelPassed: null,
  gapBelow: null,
  gapAbove: null,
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
  unreachable: "We Can’t Check This Hospital Right Now", // W19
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
    ["policy_silent", { discountPercent: null, gapBelow: 15000, gapAbove: 20000 }, "silent", "6e", false, false],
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

  it("maps the eight answers to 6a to 6g (6f twice: not yet, and right now), each to an approved title", () => {
    expect([...new Set(Object.values(SCREEN))].sort()).toEqual(["6a", "6b", "6c", "6d", "6e", "6f", "6g"]);
    expect(SCREEN.unreachable).toBe("6f");
    expect(Object.keys(APPROVED_TITLES).sort()).toEqual(Object.keys(SCREEN).sort());
  });

  it("can't check a hospital without using a scan", () => {
    expect(cantCheck()).toMatchObject({ key: "cant", screen: "6f", bodyKey: "cant.body", usesScan: false, caseReview: false });
  });
});

describe("Medicaid or QMB", () => {
  it("never uses a scan and never offers Case review, whatever the sheet says", () => {
    for (const protectedBy of ["qmb", "medicaid"] as const) {
      const a = answerFor(finding({ outcome: "not_owed", protectedBy, warnings: ["assets_counted"], insuredExcluded: true }));
      expect(a).toMatchObject({ key: "qmb", screen: "6g", usesScan: false, caseReview: false });
    }
  });

  it("keeps QMB's approved title and line, and gives Medicaid its own title and line (W22, W24)", () => {
    expect(answerFor(finding({ outcome: "not_owed", protectedBy: "qmb" }))).toMatchObject({ titleKey: "qmb.title", bodyKey: "qmb.body" });
    expect(answerFor(finding({ outcome: "not_owed", protectedBy: "medicaid" }))).toMatchObject({ titleKey: "qmb.title.medicaid", bodyKey: "qmb.body.medicaid" });
  });
});

describe("what lowers likely to possible", () => {
  it.each([
    ["an asset test", { warnings: ["assets_counted"] }, ["possible.body.assets"]],
    ["the insured exclusion, on a sheet whose quote was checked", { insuredExcluded: true }, ["possible.body.insuredExcluded"]],
    ["a band on full charges for an insured household", { warnings: ["insured_share_not_reduced"], limitedBand: true, bandGrossOnly: true }, ["possible.body.insuredShare"]],
    ["a band on full charges, insurance not sure", { limitedBand: true, bandGrossOnly: true, insured: null }, ["possible.body.bandLimit.fullCharges"]],
    ["a band with a condition", { limitedBand: true, bandCondition: "Applies to medically necessary care." }, ["possible.body.bandLimit.condition"]],
  ] as Array<[string, Partial<Finding>, string[]]>)("%s", (_name, over, reasons) => {
    for (const outcome of ["free_care", "discount", "assistance"] as const) {
      expect(answerFor(finding({ outcome, ...over }), { insuredQuoteChecked: true })).toMatchObject({ key: "possible", reasons, usesScan: true, caseReview: true });
    }
  });

  it("lists every reason that applies, in the approved order (W5, W6/W7, W8, W9)", () => {
    const all = finding({
      warnings: ["assets_counted", "insured_share_not_reduced"],
      limitedBand: true,
      bandGrossOnly: true,
      bandCondition: "Applies to medically necessary care.",
      insuredExcluded: true,
    });
    expect(answerFor(all, { insuredQuoteChecked: true }).reasons).toEqual([
      "possible.body.insuredShare",
      "possible.body.bandLimit.condition",
      "possible.body.insuredExcluded",
      "possible.body.assets",
    ]);
    // "Not sure" puts W6 in W5's place: the share is not known
    const notSure = finding({ warnings: ["assets_counted"], insured: null, limitedBand: true, bandGrossOnly: true, bandCondition: "c" });
    expect(answerFor(notSure).reasons).toEqual(["possible.body.bandLimit.fullCharges", "possible.body.bandLimit.condition", "possible.body.assets"]);
  });

  it("keeps the 6a line first on 6b: the reasons follow it", () => {
    expect(answerFor(finding({ outcome: "free_care", warnings: ["assets_counted"] }))).toMatchObject({ key: "possible", bodyKey: "likely.body.freeCare" });
    expect(answerFor(finding({ outcome: "discount", warnings: ["assets_counted"] }))).toMatchObject({ key: "possible", bodyKey: "likely.body" });
  });

  it("gives 6a, not 6b, when insurance paid nothing and the band comes off full charges (decided 2026-12-12)", () => {
    const a = answerFor(finding({ insured: false, limitedBand: true, bandGrossOnly: true }));
    expect(a).toMatchObject({ key: "likely", screen: "6a", bodyKey: "likely.body", reasons: [] });
  });

  it("applies the insured exclusion only on a sheet whose quote the owner checked", () => {
    expect(answerFor(finding({ insuredExcluded: true }))).toMatchObject({ key: "likely", reasons: [] });
    expect(answerFor(finding({ insuredExcluded: true }), { insuredQuoteChecked: false })).toMatchObject({ key: "likely", reasons: [] });
    expect(answerFor(finding({ insuredExcluded: true }), { insuredQuoteChecked: true })).toMatchObject({ key: "possible", reasons: ["possible.body.insuredExcluded"] });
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
    ["an upper limit at or above the income", { upperLimit: 50000 }, "possible", ["possible.body.otherHelp.upperLimit"]],
    ["a band with other terms", { termsBand: { min_fpl_exclusive: "300", max_fpl_inclusive: "400", terms: "t" } }, "possible", ["possible.body.otherHelp.namedBand"]],
    ["help for large medical bills", { hardship: true }, "possible", ["possible.body.otherHelp.hardship"]],
    ["an uninsured discount, insurance paid nothing", { uninsuredDiscount: true }, "possible", ["possible.body.uninsured"]],
    ["all four", { upperLimit: 50000, termsBand: { min_fpl_exclusive: "300", max_fpl_inclusive: "400", terms: "t" }, hardship: true, uninsuredDiscount: true }, "possible",
      ["possible.body.otherHelp.upperLimit", "possible.body.otherHelp.namedBand", "possible.body.otherHelp.hardship", "possible.body.uninsured"]],
  ] as const)("with %s: the opener, then each line that applies", (_name, over, key, reasons) => {
    expect(answerFor(finding({ outcome: "above_levels", discountPercent: null, levelPassed: 40000, ...over }))).toMatchObject({ key, bodyKey: "possible.body.otherHelp", reasons });
  });

  it("with nothing else: 6c, W14", () => {
    expect(answerFor(finding({ outcome: "above_levels", discountPercent: null, levelPassed: 40000 }))).toMatchObject({ key: "none", bodyKey: "none.body.aboveLevels", reasons: [] });
  });

  it("stores the level the income passed, for W10 and W14 (the shared sheets)", () => {
    const sheet = readSheet({ eligibility: { discount_tiers: { value: [{ min_fpl_exclusive: "200", max_fpl_inclusive: "400", discount_percent: 50 }] }, assistance_ceiling_fpl: { value: "500" } } });
    const f = scan(sheet, { size: 1, annualCents: 7_200_000, state: "WA", programs: [], insured: true });
    expect(f).toMatchObject({ outcome: "above_levels", levelPassed: 40000, upperLimit: 50000 });
    expect(answerFor(f).reasons).toEqual(["possible.body.otherHelp.upperLimit"]);
  });
});

describe("the policy says nothing at this income (6e)", () => {
  const sheet = readSheet({ eligibility: { free_care_max_fpl: { value: "150" }, discount_tiers: { value: [{ min_fpl_exclusive: "200", max_fpl_inclusive: "300", discount_percent: 50 }] } } });
  const under = readSheet({ eligibility: { discount_tiers: { value: [{ min_fpl_exclusive: "100", max_fpl_inclusive: "300", discount_percent: 50 }] } } });

  it("between two levels: W16, with both levels", () => {
    const f = scan(sheet, { size: 3, annualCents: 4_780_000, state: "WA", programs: [], insured: true });
    expect(f).toMatchObject({ outcome: "policy_silent", gapBelow: 15000, gapAbove: 20000 });
    expect(answerFor(f).bodyKey).toBe("silent.body.gap.between");
  });

  it("under the lowest level: W17", () => {
    const f = scan(under, { size: 1, annualCents: 1_000_000, state: "WA", programs: [], insured: true });
    expect(f).toMatchObject({ outcome: "policy_silent", gapBelow: null, gapAbove: 10000 });
    expect(answerFor(f).bodyKey).toBe("silent.body.gap.below");
  });
});

describe("6f", () => {
  it("a cleared sheet with no income rules has its own line (W18), never the not-one-yet line", () => {
    expect(answerFor(finding({ outcome: "no_income_rules", fplHundredths: null }))).toMatchObject({ key: "cant", screen: "6f", bodyKey: "cant.body.noIncomeRules", usesScan: false });
  });

  it("Waive unreachable or answering badly has its own title and line (W19, W20), apart from can't check", () => {
    for (const reason of ["waive_unreachable", "waive_error"]) {
      expect(refusalAnswer(reason)).toMatchObject({ key: "unreachable", screen: "6f", titleKey: "unreachable.title", bodyKey: "unreachable.body", usesScan: false, caseReview: false });
    }
    for (const reason of ["not_cleared", "sheet_missing", "sheet_held", "version_mismatch", "no_person_check"]) {
      expect(refusalAnswer(reason)).toMatchObject({ key: "cant", titleKey: "cant.title", bodyKey: "cant.body" });
    }
  });

  it("ends with \"Nothing was charged.\" before a payment and W21 after one, on every 6f", () => {
    const sixF = [cantCheck, cantReach, (o: { afterPayment?: boolean }) => answerFor(finding({ outcome: "no_income_rules" }), o)];
    for (const make of sixF) {
      expect(make({}).footKey).toBe("cant.nothingCharged");
      expect(make({ afterPayment: true }).footKey).toBe("cant.afterPayment");
    }
    expect(answerFor(finding({})).footKey).toBeNull();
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

  it("and together they reach every answer", () => {
    const keys = new Set<AnswerKey>();
    for (const c of shared.cases) {
      const h = c.household;
      keys.add(answerFor(scan(readSheet(shared.sheets[c.sheet]), { size: h.size, annualCents: h.annual_cents, state: h.state, programs: h.programs, insured: h.insured })).key);
    }
    keys.add(cantCheck().key);
    keys.add(cantReach().key);
    expect([...keys].sort()).toEqual(Object.keys(SCREEN).sort());
  });
});
