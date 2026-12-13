import type { Answer } from "./answer";

/**
 * The words of Fast Scan's answer screens (6a to 6g), from the answer's keys and the blanks the server sends
 * (scanScreen in src/lib/server/screens.ts). Every sentence here is approved, word for word: the titles and the QMB and
 * 6f lines from the signed-off mocks' STRINGS.md, the rest from the approved PR 3 wording list (W numbers beside each).
 * Fast Scan names the patient "the patient" (decided 2026-12-12). The blank rules are the wording list's section 0.
 * tests/fastScanLines.test.ts checks each line against the list's own examples.
 */

/** The blanks scanScreen sends. Percents and levels are in hundredths (23534 is 235.34%). */
export type Blanks = {
  incomeCents: number | null;
  people: number | null;
  homeState: string | null;
  pct: number | null;
  discountPercent: number | null;
  condition: string | null;
  levelPassed: number | null;
  upperLimit: number | null;
  namedBand: { min: string | number; max: string | number; terms: string } | null;
  gapBelow: number | null;
  gapAbove: number | null;
  uninsured: Array<{ discountPercent: number; care: "all" | "inpatient" | "outpatient" }>;
  hardshipBillsPercent: number | null;
  freeCareLevel: number | null;
  ceilingLevel: number | null;
  residencyStates: string[];
};

export type Lines = {
  title: string;
  /** The answer, one paragraph: its first line, then on 6b each reason that applies, in the order given. */
  body: string[];
  /** 6e's approved action line. */
  action: string | null;
  /** 6g: the law the answer rests on, its label and the next step. */
  law: { citation: string; label: string; next: string } | null;
  /** 6f's closing line. */
  foot: string | null;
  /** The answer rests on the hospital's policy: the screen shows what it rests on, and that it is not a guarantee. */
  fromPolicy: boolean;
};

export const NOT_A_GUARANTEE = "This is not a guarantee. The hospital decides.";
export const ASK_COUNSELLING = "The policy doesn’t say. Ask the hospital’s financial counselling office.";

const TITLES: Record<string, string> = {
  "likely.title": "A Reduction Looks Likely",
  "possible.title": "A Reduction Is Possible",
  "none.title": "No Reduction Found",
  "silent.title": "The Policy Doesn’t Say What Happens at Your Income",
  "cant.title": "We Can’t Check This Hospital Yet",
  "unreachable.title": "We Can’t Check This Hospital Right Now", // W19
  "qmb.title": "You May Not Owe This at All",
  "qmb.title.medicaid": "Medicaid May Cover This Bill", // W22
};

const WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** {people}: "one person", "two people" up to ten, then digits. */
export function people(n: number): string {
  const count = n <= 10 ? WORDS[n] : String(n);
  return `${count} ${n === 1 ? "person" : "people"}`;
}

/** {level}: a percent the policy prints, as the sheet gives it ("400%", "250.5%"). */
export function level(h: number): string {
  return `${String(h / 100)}%`;
}

/** {pct}: rounded to a whole percent, or one decimal when rounding would equal a level named in the same line. */
export function pct(h: number, levels: Array<number | null> = []): string {
  const whole = Math.round(h / 100);
  const clash = levels.some((l) => l != null && l === whole * 100 && h !== l);
  return clash ? (Math.round(h / 10) / 10).toFixed(1) : String(whole);
}

/** {income}: whole dollars. */
export const income = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

const possessive = (name: string) => `${name}’s`;

/** Full state names joined with "and" ("Washington and Oregon"; three or more: "A, B and C"). */
export function joinAnd(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

const need = <T>(v: T | null | undefined, what: string): T => {
  if (v == null) throw new Error(`Fast Scan line needs ${what}`);
  return v;
};

const CARE = { all: "", inpatient: " hospital stays", outpatient: " outpatient visits" } as const;

/** One body line by key, as sentences. Throws when a blank it names is missing: a line never shows with a hole in it. */
function line(key: string, hospital: string, b: Blanks): string[] {
  const H = possessive(hospital);
  const p = (levels: Array<number | null> = []) => pct(need(b.pct, "the income percent"), levels);
  const at = (levels: Array<number | null>) =>
    `At ${income(need(b.incomeCents, "the income"))} for ${people(need(b.people, "the household size"))}, the patient’s income is about ${p(levels)}% of the federal poverty guideline`;
  switch (key) {
    case "likely.body":
      return [`The patient’s household income, about ${p()}% of the federal poverty guideline, falls in ${H} ${need(b.discountPercent, "the discount")}% tier.`];
    case "likely.body.freeCare": // W1
      return [`The patient’s household income, about ${p([b.freeCareLevel])}% of the federal poverty guideline, is within ${H} free-care level, which goes up to ${level(need(b.freeCareLevel, "the free-care level"))}.`];
    case "likely.body.assistance": // W2
      return [
        `The patient’s household income, about ${p([b.ceilingLevel])}% of the federal poverty guideline, is within the ${level(need(b.ceilingLevel, "the upper limit"))} limit in ${H} policy.`,
        "The policy does not say how much help; the hospital decides.",
      ];
    case "likely.body.program": // W3
      return ["You said the patient gets SNAP.", `${H} policy says people on SNAP qualify for its help without an income check.`];
    case "likely.body.programAssistance": // W4
      return [...line("likely.body.program", hospital, b), "The policy does not say how much help; the hospital decides."];
    case "possible.body.otherHelp": // the W10 to W13 opener
      return [`${at([b.levelPassed])}, above ${H} ${level(need(b.levelPassed, "the level passed"))} level.`];
    case "possible.body.insuredShare": // W5
      return ["You said insurance paid part of this bill.", "The policy takes this discount off full charges, so it may not lower the part left to the patient."];
    case "possible.body.bandLimit.fullCharges": // W6
      return ["The policy takes this discount off full charges, before any insurance payment."];
    case "possible.body.bandLimit.condition": // W7; with no wording from the sheet, no sentence
      return b.condition ? [`The policy adds a condition for this tier: “${b.condition}”`] : [];
    case "possible.body.insuredExcluded": // W8
      return ["The policy says it does not cover patients with insurance, and you said insurance paid part of this bill."];
    case "possible.body.assets": // W9
      return ["The policy also looks at savings and other assets.", "Snap does not ask about those."];
    case "possible.body.otherHelp.upperLimit": // W10
      return [`But the policy offers some help up to ${level(need(b.upperLimit, "the upper limit"))}.`];
    case "possible.body.otherHelp.namedBand": { // W11
      const band = need(b.namedBand, "the named band");
      return [`For incomes from ${band.min}% to ${band.max}%, the policy says: “${band.terms}”`];
    }
    case "possible.body.otherHelp.hardship": // W12
      return [`The policy also offers help when medical bills are more than ${need(b.hardshipBillsPercent, "the hardship share")}% of yearly household income.`];
    case "possible.body.uninsured": // W13: one line for each discount the policy prints
      return ["You said insurance paid nothing.", ...b.uninsured.map((u) => `The policy gives patients without insurance ${u.discountPercent}% off${CARE[u.care]}.`)];
    case "none.body.aboveLevels": // W14
      return [`${at([b.levelPassed])}.`, `${H} policy lists help up to ${level(need(b.levelPassed, "the level passed"))}.`];
    case "none.body.residency": // W15
      return [`${H} policy covers residents of ${joinAnd(b.residencyStates)} only.`, `You said the patient lives in ${need(b.homeState, "the home state")}.`];
    case "silent.body.gap.between": { // W16
      const lower = need(b.gapBelow, "the level below");
      const upper = need(b.gapAbove, "the level above");
      return [`${at([lower, upper])}.`, `${H} policy lists help up to ${level(lower)} and above ${level(upper)}.`, "It says nothing about incomes in between."];
    }
    case "silent.body.gap.below": { // W17: {lower} is the lowest level the policy prints
      const lower = need(b.gapAbove, "the lowest level");
      return [`${at([lower])}.`, `${H} policy lists help only above ${level(lower)}.`, "It says nothing about lower incomes."];
    }
    case "cant.body":
      return ["Snap answers only from hospital policies we have read and checked.", `${hospital} is not one yet.`];
    case "cant.body.noIncomeRules": // W18
      return [`${H} policy does not set its help by income, so Snap cannot check it.`, "Ask the hospital’s financial counselling office."];
    case "unreachable.body": // W20
      return [`Snap could not read ${H} policy just now.`, "Try again in a few minutes."];
    case "qmb.body":
      return ["You said the patient is in a Medicare Savings Program (QMB).", "Federal law says a hospital may not bill a person in QMB for Medicare deductibles, coinsurance or copays."];
    case "qmb.body.medicaid": // W24
      return [
        "You said the patient has Medicaid.",
        "Under federal rules, a hospital that takes the patient’s Medicaid must accept what Medicaid pays, plus any copay Medicaid sets, as payment in full for the care Medicaid covers.",
      ];
  }
  throw new Error(`No approved line for ${key}`);
}

const FOOT: Record<string, string> = {
  "cant.nothingCharged": "Nothing was charged.",
  "cant.afterPayment": "Your scan was not used. It stays on your account for later.", // W21
};

/** Every line of one answer screen. 6d ("more") is not built in version 1 and has no lines. */
export function linesFor(a: Pick<Answer, "key" | "titleKey" | "bodyKey" | "reasons" | "footKey">, hospital: string, b: Blanks): Lines {
  if (a.key === "more") throw new Error("6d is not built");
  const title = TITLES[a.titleKey];
  if (!title) throw new Error(`No approved title for ${a.titleKey}`);
  const medicaid = a.bodyKey === "qmb.body.medicaid";
  const H = possessive(hospital);
  return {
    title,
    body: [...line(a.bodyKey, hospital, b), ...a.reasons.flatMap((r) => line(r, hospital, b))],
    action: a.key === "silent" ? ASK_COUNSELLING : null,
    law:
      a.key !== "qmb"
        ? null
        : medicaid
          ? { citation: "42 C.F.R. §447.15", label: "Federal rule", next: `Tell ${H} billing office that the patient had Medicaid on the day of care, and ask them to bill Medicaid.` } // W25, W23, W26
          : { citation: "Social Security Act §1902(n)(3)(B), 42 U.S.C. §1396a(n)(3)(B)", label: "Federal law", next: `Tell ${H} billing office that the patient is in QMB, and ask for a corrected bill.` },
    foot: a.footKey ? (FOOT[a.footKey] ?? null) : null,
    fromPolicy: a.key === "likely" || a.key === "possible" || a.key === "none" || a.key === "silent",
  };
}

/** The 6f answers the picker shows before any case exists (startScanAction). */
export const pickerRefusal = (a: Pick<Answer, "key" | "titleKey" | "bodyKey" | "reasons" | "footKey">, hospital: string): Lines => linesFor(a, hospital, EMPTY_BLANKS);

export const EMPTY_BLANKS: Blanks = {
  incomeCents: null, people: null, homeState: null, pct: null, discountPercent: null, condition: null, levelPassed: null, upperLimit: null, namedBand: null,
  gapBelow: null, gapAbove: null, uninsured: [], hardshipBillsPercent: null, freeCareLevel: null, ceilingLevel: null, residencyStates: [],
};
