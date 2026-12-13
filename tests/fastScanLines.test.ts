import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerFor, cantCheck, cantReach, noIncomeRules, type Answer } from "@/lib/fastScan/answer";
import { EMPTY_BLANKS, joinAnd, level, linesFor, pct, people, type Blanks } from "@/lib/fastScan/lines";
import { scan } from "@/lib/fastScan/rules";

/**
 * Fast Scan's answer lines (src/lib/fastScan/lines.ts) against the approved PR 3 wording list's own examples, word for
 * word (curly quotes included), and every key the answer map can send (A16). The examples name the mocks' practice
 * hospital, Riverbend, as the list does.
 */

const R = "Riverbend";
const blanks = (over: Partial<Blanks> = {}): Blanks => ({ ...EMPTY_BLANKS, ...over });
const ans = (key: Answer["key"], bodyKey: string, reasons: string[] = [], titleKey = `${key}.title`, footKey: string | null = null) => ({ key, bodyKey, reasons, titleKey, footKey });
const text = (a: ReturnType<typeof ans>, b: Blanks, h = R) => linesFor(a, h, b).body.join(" ");

describe("the blanks (wording §0)", () => {
  it("{pct} rounds to a whole percent, with one decimal only when it would equal a level in the same line", () => {
    expect(pct(23534)).toBe("235");
    expect(pct(40040, [40000])).toBe("400.4");
    expect(pct(40040)).toBe("400");
    expect(pct(40000, [40000])).toBe("400");
  });
  it("{people} in words to ten, then digits", () => {
    expect(people(1)).toBe("one person");
    expect(people(3)).toBe("three people");
    expect(people(10)).toBe("ten people");
    expect(people(12)).toBe("12 people");
  });
  it("{level} as the sheet gives it", () => {
    expect(level(40000)).toBe("400%");
    expect(level(25050)).toBe("250.5%");
  });
  it("states join with and", () => {
    expect(joinAnd(["Washington"])).toBe("Washington");
    expect(joinAnd(["Washington", "Oregon"])).toBe("Washington and Oregon");
    expect(joinAnd(["Washington", "Oregon", "Idaho"])).toBe("Washington, Oregon and Idaho");
  });
});

describe("the answer lines, as the wording list's examples", () => {
  it("6a and W1 to W4", () => {
    expect(text(ans("likely", "likely.body"), blanks({ pct: 23534, discountPercent: 75 }))).toBe(
      "The patient’s household income, about 235% of the federal poverty guideline, falls in Riverbend’s 75% tier.",
    );
    expect(text(ans("likely", "likely.body.freeCare"), blanks({ pct: 17544, freeCareLevel: 20000 }))).toBe(
      "The patient’s household income, about 175% of the federal poverty guideline, is within Riverbend’s free-care level, which goes up to 200%.",
    );
    expect(text(ans("likely", "likely.body.assistance"), blanks({ pct: 20800, ceilingLevel: 30000 }))).toBe(
      "The patient’s household income, about 208% of the federal poverty guideline, is within the 300% limit in Riverbend’s policy. The policy does not say how much help; the hospital decides.",
    );
    expect(text(ans("likely", "likely.body.program"), blanks())).toBe(
      "You said the patient gets SNAP. Riverbend’s policy says people on SNAP qualify for its help without an income check.",
    );
    expect(text(ans("likely", "likely.body.programAssistance"), blanks())).toBe(
      "You said the patient gets SNAP. Riverbend’s policy says people on SNAP qualify for its help without an income check. The policy does not say how much help; the hospital decides.",
    );
  });

  it("6b: the 6a line, then every reason in the order given (W5 to W9)", () => {
    const a = ans("possible", "likely.body", ["possible.body.insuredShare", "possible.body.bandLimit.condition", "possible.body.insuredExcluded", "possible.body.assets"]);
    expect(linesFor(a, R, blanks({ pct: 23534, discountPercent: 75, condition: "Applies to medically necessary care." })).body).toEqual([
      "The patient’s household income, about 235% of the federal poverty guideline, falls in Riverbend’s 75% tier.",
      "You said insurance paid part of this bill.",
      "The policy takes this discount off full charges, so it may not lower the part left to the patient.",
      "The policy adds a condition for this tier: “Applies to medically necessary care.”",
      "The policy says it does not cover patients with insurance, and you said insurance paid part of this bill.",
      "The policy also looks at savings and other assets.",
      "Snap does not ask about those.",
    ]);
    expect(text(ans("possible", "likely.body", ["possible.body.bandLimit.fullCharges"]), blanks({ pct: 23534, discountPercent: 75 }))).toMatch(
      / The policy takes this discount off full charges, before any insurance payment\.$/,
    );
    // a condition with no wording from the sheet: its sentence is left out
    expect(linesFor(ans("possible", "likely.body", ["possible.body.bandLimit.condition"]), R, blanks({ pct: 23534, discountPercent: 75 })).body).toHaveLength(1);
  });

  it("6b above every level: the opener, then W10 to W13", () => {
    const b = blanks({
      incomeCents: 7_200_000, people: 1, pct: 45113, levelPassed: 40000, upperLimit: 50000,
      namedBand: { min: "400", max: "600", terms: "Interest-free payment plans are available." }, hardshipBillsPercent: 20,
      uninsured: [{ discountPercent: 40, care: "all" }, { discountPercent: 30, care: "inpatient" }, { discountPercent: 20, care: "outpatient" }],
    });
    const a = ans("possible", "possible.body.otherHelp", ["possible.body.otherHelp.upperLimit", "possible.body.otherHelp.namedBand", "possible.body.otherHelp.hardship", "possible.body.uninsured"]);
    expect(linesFor(a, R, b).body).toEqual([
      "At $72,000 for one person, the patient’s income is about 451% of the federal poverty guideline, above Riverbend’s 400% level.",
      "But the policy offers some help up to 500%.",
      "For incomes from 400% to 600%, the policy says: “Interest-free payment plans are available.”",
      "The policy also offers help when medical bills are more than 20% of yearly household income.",
      "You said insurance paid nothing.",
      "The policy gives patients without insurance 40% off.",
      "The policy gives patients without insurance 30% off hospital stays.",
      "The policy gives patients without insurance 20% off outpatient visits.",
    ]);
  });

  it("6c (W14, W15) and 6e (W16, W17)", () => {
    expect(text(ans("none", "none.body.aboveLevels"), blanks({ incomeCents: 7_200_000, people: 1, pct: 45113, levelPassed: 40000 }))).toBe(
      "At $72,000 for one person, the patient’s income is about 451% of the federal poverty guideline. Riverbend’s policy lists help up to 400%.",
    );
    expect(text(ans("none", "none.body.residency"), blanks({ residencyStates: ["Washington"], homeState: "Oregon" }))).toBe(
      "Riverbend’s policy covers residents of Washington only. You said the patient lives in Oregon.",
    );
    expect(text(ans("silent", "silent.body.gap.between"), blanks({ incomeCents: 4_780_000, people: 3, pct: 17500, gapBelow: 15000, gapAbove: 20000 }))).toBe(
      "At $47,800 for three people, the patient’s income is about 175% of the federal poverty guideline. Riverbend’s policy lists help up to 150% and above 200%. It says nothing about incomes in between.",
    );
    const below = linesFor(ans("silent", "silent.body.gap.below"), R, blanks({ incomeCents: 1_000_000, people: 1, pct: 6266, gapAbove: 10000 }));
    expect(below.body.join(" ")).toBe(
      "At $10,000 for one person, the patient’s income is about 63% of the federal poverty guideline. Riverbend’s policy lists help only above 100%. It says nothing about lower incomes.",
    );
    expect(below.action).toBe("The policy doesn’t say. Ask the hospital’s financial counselling office.");
  });

  it("6f: not one yet, W18, W19 to W21", () => {
    const juniper = linesFor(cantCheck(), "Juniper Ridge Medical Center", EMPTY_BLANKS);
    expect(juniper).toMatchObject({ title: "We Can’t Check This Hospital Yet", foot: "Nothing was charged." });
    expect(juniper.body.join(" ")).toBe("Snap answers only from hospital policies we have read and checked. Juniper Ridge Medical Center is not one yet.");
    expect(linesFor(noIncomeRules(), R, EMPTY_BLANKS).body.join(" ")).toBe(
      "Riverbend’s policy does not set its help by income, so Snap cannot check it. Ask the hospital’s financial counselling office.",
    );
    const down = linesFor(cantReach(), R, EMPTY_BLANKS);
    expect(down.title).toBe("We Can’t Check This Hospital Right Now");
    expect(down.body.join(" ")).toBe("Snap could not read Riverbend’s policy just now. Try again in a few minutes.");
    expect(linesFor(cantReach({ afterPayment: true }), R, EMPTY_BLANKS).foot).toBe("Your scan was not used. It stays on your account for later.");
  });

  it("6g: QMB as approved, Medicaid with W22 to W26", () => {
    const household = { size: 1, annualCents: 0, state: "WA", insured: null };
    const qmb = linesFor(answerFor(scan({ eligibility: {} }, { ...household, programs: ["qmb"] })), R, EMPTY_BLANKS);
    expect(qmb).toMatchObject({
      title: "You May Not Owe This at All",
      law: { citation: "Social Security Act §1902(n)(3)(B), 42 U.S.C. §1396a(n)(3)(B)", label: "Federal law", next: "Tell Riverbend’s billing office that the patient is in QMB, and ask for a corrected bill." },
    });
    expect(qmb.body.join(" ")).toBe("You said the patient is in a Medicare Savings Program (QMB). Federal law says a hospital may not bill a person in QMB for Medicare deductibles, coinsurance or copays.");
    const medicaid = linesFor(answerFor(scan({ eligibility: {} }, { ...household, programs: ["medicaid"] })), R, EMPTY_BLANKS);
    expect(medicaid).toMatchObject({
      title: "Medicaid May Cover This Bill",
      law: { citation: "42 C.F.R. §447.15", label: "Federal rule", next: "Tell Riverbend’s billing office that the patient had Medicaid on the day of care, and ask them to bill Medicaid." },
    });
    expect(medicaid.body.join(" ")).toBe(
      "You said the patient has Medicaid. Under federal rules, a hospital that takes the patient’s Medicaid must accept what Medicaid pays, plus any copay Medicaid sets, as payment in full for the care Medicaid covers.",
    );
  });
});

describe("every key the answer map sends has its words (A16)", () => {
  const full = blanks({
    incomeCents: 1, people: 1, homeState: "Oregon", pct: 10000, discountPercent: 50, condition: "x", levelPassed: 100, upperLimit: 100,
    namedBand: { min: 1, max: 2, terms: "x" }, gapBelow: 100, gapAbove: 200, uninsured: [{ discountPercent: 1, care: "all" }], hardshipBillsPercent: 1,
    freeCareLevel: 100, ceilingLevel: 100, residencyStates: ["Washington"],
  });
  const bodies = [
    "likely.body", "likely.body.freeCare", "likely.body.assistance", "likely.body.program", "likely.body.programAssistance", "possible.body.otherHelp",
    "none.body.aboveLevels", "none.body.residency", "silent.body.gap.between", "silent.body.gap.below", "cant.body", "cant.body.noIncomeRules", "unreachable.body", "qmb.body", "qmb.body.medicaid",
  ];
  const reasons = [
    "possible.body.insuredShare", "possible.body.bandLimit.fullCharges", "possible.body.bandLimit.condition", "possible.body.insuredExcluded", "possible.body.assets",
    "possible.body.otherHelp.upperLimit", "possible.body.otherHelp.namedBand", "possible.body.otherHelp.hardship", "possible.body.uninsured",
  ];

  it("the lists here are every body and reason key answer.ts names", () => {
    const src = readFileSync("src/lib/fastScan/answer.ts", "utf8");
    const named = new Set([...src.matchAll(/"((?:likely|possible|none|silent|cant|unreachable|qmb)\.body[\w.]*)"/g)].map((m) => m[1]));
    expect([...named].filter((k) => ![...bodies, ...reasons].includes(k))).toEqual([]);
  });

  it.each(bodies)("%s", (key) => {
    expect(linesFor(ans(key.split(".")[0] as Answer["key"], key), R, full).body.length).toBeGreaterThan(0);
  });

  it.each(reasons)("%s", (key) => {
    expect(linesFor(ans("possible", "likely.body", [key]), R, full).body.length).toBeGreaterThan(1);
  });

  it("each title", () => {
    for (const t of ["likely.title", "possible.title", "none.title", "silent.title", "cant.title", "unreachable.title", "qmb.title", "qmb.title.medicaid"]) {
      expect(linesFor(ans(t.split(".")[0] as Answer["key"], "cant.body", [], t), R, full).title).not.toBe("");
    }
  });

  it("refuses 6d, an unknown key and a missing blank, so no screen shows a hole", () => {
    expect(() => linesFor(ans("more", "more.body.income"), R, full)).toThrow();
    expect(() => linesFor(ans("likely", "likely.body.nope"), R, full)).toThrow();
    expect(() => linesFor(ans("likely", "likely.body"), R, EMPTY_BLANKS)).toThrow();
  });
});
