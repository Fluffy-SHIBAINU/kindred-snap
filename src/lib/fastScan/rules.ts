/**
 * Fast Scan's rules: where a household stands under one hospital's financial-assistance sheet.
 *
 * Snap's own code, written to give the same outcome and the same warnings as Waive's eligibility
 * engine. tests/fastScanRules.test.ts holds it to Waive's answers on a shared set of synthetic
 * cases (fixtures/fastscan/shared-cases.json); a difference there is drift. Household income
 * never leaves Snap: the sheet comes in, nothing goes out.
 *
 * Every finding carries its evidence: the sheet field it rests on, with that field's quote and
 * source. A sheet that says nothing about an income is "policy_silent", never a denial.
 */
import { DEFAULT_GUIDELINE_YEAR, guidelineCents } from "@/lib/fpl";
import { hundredths, type Cited, type Sheet, type TermsBand } from "./sheet";

/** The programs Fast Scan asks about. Medicaid and QMB forbid billing Medicare cost-sharing at all. */
export type Program = "medicaid" | "qmb" | "snap";
const PROGRAM_NAME: Record<Program, string> = { medicaid: "Medicaid", qmb: "QMB", snap: "SNAP" };

export interface Household {
  size: number;
  /** Yearly household income in cents; null when not given yet. */
  annualCents: number | null;
  /** Two-letter home state. */
  state: string;
  programs: readonly Program[];
  /** Did insurance or Medicare pay part of the bill: true, false, or null for "Not sure". */
  insured: boolean | null;
}

export type Outcome =
  | "free_care" // income or a listed program gives free care
  | "discount" // income falls in a discount band
  | "assistance" // help exists up to a ceiling; the hospital decides the amount
  | "not_owed" // Medicaid or QMB: federal law, no sheet needed
  | "above_levels" // income above every level the sheet gives an answer at
  | "not_resident" // the policy covers residents of other states only
  | "needs_income" // the sheet has income rules and no income was given
  | "policy_silent" // the sheet has income rules but none for this income (under the lowest band, or in a gap)
  | "no_income_rules"; // the sheet has no income rules at all

export type Warning =
  | "assets_counted" // the policy also looks at savings and other assets
  | "insured_share_not_reduced"; // insurance paid part, and the band comes off full charges only

export interface Evidence {
  /** The sheet field, as Waive names it ("eligibility.discount_tiers"), or "federal.cost_sharing". */
  path: string;
  quote: string | null;
  sourceId: string | null;
}

export interface Finding {
  outcome: Outcome;
  /** Income as hundredths of a percent of the poverty guideline: 23534 is 235.34%. Null when not used. */
  fplHundredths: number | null;
  discountPercent: number | null;
  warnings: Warning[];
  evidence: Evidence[];
  /** The matched band comes off full charges only, or adds a condition. */
  limitedBand: boolean;
  /** above_levels only: the policy's own upper limit for its help, at or above this income (hundredths). */
  upperLimit: number | null;
  /** above_levels only: a band without a percentage that this income falls in. */
  termsBand: TermsBand | null;
  /** above_levels only: the sheet prints help for large medical bills. */
  hardship: boolean;
  /** not_owed only: the program that decided it. */
  protectedBy: "qmb" | "medicaid" | null;
  // Two facts Waive's engine does not read; answer.ts uses them.
  /** Insurance paid nothing and the sheet prints a discount for uninsured patients. */
  uninsuredDiscount: boolean;
  /** Insurance paid part and the sheet says the policy does not cover insured patients. */
  insuredExcluded: boolean;
  // What the answer screens name (WORDING-PR3); Waive's engine does not return these.
  /** The household's insurance answer, as given: true, false, or null for "Not sure". */
  insured: boolean | null;
  /** The matched band comes off full charges only. */
  bandGrossOnly: boolean;
  /** The matched band's added condition, in the policy's words. */
  bandCondition: string | null;
  /** above_levels only: the highest level under this income (hundredths), the one the income passed. */
  levelPassed: number | null;
  /** policy_silent only: the highest level the policy prints under this income (null: the income is under all of them)... */
  gapBelow: number | null;
  /** ...and the lowest band start above it (hundredths). */
  gapAbove: number | null;
}

const evidence = (path: string, field: Cited<unknown>, quote = field.quote ?? null): Evidence => ({ path, quote, sourceId: field.source_id ?? null });

/** Income as hundredths of a percent of the guideline, rounded half up, in whole numbers only. */
export function incomeHundredths(annualCents: number, size: number, state: string): number {
  if (!Number.isSafeInteger(annualCents) || annualCents < 0) throw new Error("Income must be a whole number of cents, not negative");
  const g = guidelineCents(size, DEFAULT_GUIDELINE_YEAR, state);
  return Math.floor((annualCents * 20000 + g) / (2 * g));
}

export function scan(sheet: Sheet, household: Household): Finding {
  const e = sheet.eligibility;
  const blank: Finding = {
    outcome: "no_income_rules",
    fplHundredths: null,
    discountPercent: null,
    warnings: e.asset_test?.value === true ? ["assets_counted"] : [],
    evidence: [],
    limitedBand: false,
    upperLimit: null,
    termsBand: null,
    hardship: false,
    protectedBy: null,
    uninsuredDiscount: household.insured === false && (e.uninsured_discount?.value.length ?? 0) > 0,
    insuredExcluded: household.insured === true && e.insured_patients_covered?.value === false,
    insured: household.insured,
    bandGrossOnly: false,
    bandCondition: null,
    levelPassed: null,
    gapBelow: null,
    gapAbove: null,
  };

  // Federal law first: no sheet rule, residency or income matters.
  const federal = household.programs.includes("qmb") ? "qmb" : household.programs.includes("medicaid") ? "medicaid" : null;
  if (federal) {
    return { ...blank, outcome: "not_owed", warnings: [], discountPercent: 100, protectedBy: federal, evidence: [{ path: "federal.cost_sharing", quote: null, sourceId: null }] };
  }

  if (e.residency) {
    const states = new Set(e.residency.value.map((s) => s.toUpperCase()));
    if (!states.has(household.state.toUpperCase())) return { ...blank, outcome: "not_resident", evidence: [evidence("eligibility.residency", e.residency)] };
  }

  const free = e.free_care_max_fpl ?? null;
  const bands = e.discount_tiers?.value ?? [];
  // A ceiling decides only when the sheet has neither a free-care level nor bands.
  const ceiling = free || bands.length ? null : (e.assistance_ceiling_fpl ?? null);

  const presumptive = sheet.programs?.presumptive;
  if (presumptive) {
    const listed = new Set(presumptive.value.map((p) => p.toLowerCase()));
    if (household.programs.some((p) => listed.has(PROGRAM_NAME[p].toLowerCase()))) {
      const proof = [evidence("programs.presumptive", presumptive)];
      // With only a ceiling the policy names no amount, so enrollment cannot promise free care.
      return ceiling ? { ...blank, outcome: "assistance", evidence: proof } : { ...blank, outcome: "free_care", discountPercent: 100, evidence: proof };
    }
  }

  if (!free && !bands.length && !ceiling) return blank;
  if (household.annualCents == null) return { ...blank, outcome: "needs_income" };

  const pct = incomeHundredths(household.annualCents, household.size, household.state);
  const at = { ...blank, fplHundredths: pct };

  if (ceiling) {
    if (pct <= hundredths(ceiling.value)) return { ...at, outcome: "assistance", evidence: [evidence("eligibility.assistance_ceiling_fpl", ceiling)] };
    return aboveLevels(sheet, at);
  }

  // Bands before free care: a band names its own incomes, so a misread free-care level never turns a discount into free care.
  for (const band of bands) {
    const lower = hundredths(band.min_fpl_exclusive);
    // A band from 0 includes no income at all.
    if ((lower === 0 ? pct >= 0 : pct > lower) && pct <= hundredths(band.max_fpl_inclusive)) {
      const gross = band.applies_to === "gross_charges";
      return {
        ...at,
        outcome: "discount",
        discountPercent: Number(band.discount_percent),
        warnings: gross && household.insured === true ? [...at.warnings, "insured_share_not_reduced"] : at.warnings,
        limitedBand: gross || !!band.condition,
        bandGrossOnly: gross,
        bandCondition: band.condition || null,
        evidence: [evidence("eligibility.discount_tiers", e.discount_tiers!)],
      };
    }
  }

  if (free && pct <= hundredths(free.value)) {
    return { ...at, outcome: "free_care", discountPercent: 100, evidence: [evidence("eligibility.free_care_max_fpl", free)] };
  }

  const [top, topPath, topField] = bands.length
    ? [Math.max(...bands.map((b) => hundredths(b.max_fpl_inclusive))), "eligibility.discount_tiers", e.discount_tiers!]
    : [hundredths(free!.value), "eligibility.free_care_max_fpl", free!];
  // Under the lowest band or between bands: the sheet does not say, so it is never a denial.
  if (pct <= top) {
    // the levels around the income: help printed up to (free care, a band's end) and band starts above it
    const ups = [...(free ? [hundredths(free.value)] : []), ...bands.map((b) => hundredths(b.max_fpl_inclusive))].filter((l) => l < pct);
    const starts = bands.map((b) => hundredths(b.min_fpl_exclusive)).filter((l) => l >= pct);
    return {
      ...at,
      outcome: "policy_silent",
      evidence: [evidence(topPath, topField)],
      gapBelow: ups.length ? Math.max(...ups) : null,
      gapAbove: starts.length ? Math.min(...starts) : null,
    };
  }
  return aboveLevels(sheet, at);
}

/** Above every level the sheet answers at. Names the level it is above, then any other help the sheet prints for this income. */
function aboveLevels(sheet: Sheet, at: Finding): Finding {
  const e = sheet.eligibility;
  const pct = at.fplHundredths!;
  const levels: Array<{ at: number; proof: Evidence }> = [];
  if (e.discount_tiers?.value.length) {
    levels.push({ at: Math.max(...e.discount_tiers.value.map((b) => hundredths(b.max_fpl_inclusive))), proof: evidence("eligibility.discount_tiers", e.discount_tiers) });
  }
  if (e.free_care_max_fpl) levels.push({ at: hundredths(e.free_care_max_fpl.value), proof: evidence("eligibility.free_care_max_fpl", e.free_care_max_fpl) });
  if (e.assistance_ceiling_fpl) levels.push({ at: hundredths(e.assistance_ceiling_fpl.value), proof: evidence("eligibility.assistance_ceiling_fpl", e.assistance_ceiling_fpl) });
  const share = e.patient_share_of_charges;
  // The share's quote names an amount, so it is cited without it.
  if (share?.value.max_fpl_inclusive != null) levels.push({ at: hundredths(share.value.max_fpl_inclusive), proof: evidence("eligibility.patient_share_of_charges", share, null) });
  const terms = e.bands_without_percent;
  if (terms?.value.length) levels.push({ at: Math.max(...terms.value.map((b) => hundredths(b.max_fpl_inclusive))), proof: evidence("eligibility.bands_without_percent", terms) });

  // The highest level under this income; the first one wins a tie.
  let passed: (typeof levels)[number] | null = null;
  for (const level of levels) if (level.at < pct && (!passed || level.at > passed.at)) passed = level;
  if (!passed) throw new Error("Above every level, yet under all of them");
  const proof = [passed.proof];

  const limit = levels.find((l) => (l.proof.path === "eligibility.assistance_ceiling_fpl" || l.proof.path === "eligibility.patient_share_of_charges") && pct <= l.at) ?? null;
  if (limit) proof.push(limit.proof);
  // shortcut: of overlapping terms bands only the first is used, as Waive does; revisit when a sheet has them.
  const termsBand = terms?.value.find((b) => hundredths(b.min_fpl_exclusive) < pct && pct <= hundredths(b.max_fpl_inclusive)) ?? null;
  if (termsBand) proof.push(evidence("eligibility.bands_without_percent", terms!));
  const hardship = e.medical_hardship ?? null;
  // Cited without its quote: the quote names a discount and not its other conditions.
  if (hardship) proof.push(evidence("eligibility.medical_hardship", hardship, null));

  return { ...at, outcome: "above_levels", evidence: proof, upperLimit: limit?.at ?? null, termsBand, hardship: hardship != null, levelPassed: passed.at };
}
