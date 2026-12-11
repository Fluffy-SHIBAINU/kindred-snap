import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fplPercent, guidelineCents } from "@/lib/fpl";
import { incomeHundredths, scan, type Household, type Outcome } from "@/lib/fastScan/rules";
import { hundredths, readSheet } from "@/lib/fastScan/sheet";

interface WaiveAnswer {
  tier: string;
  fpl_percent: string | null;
  discount_percent: string | null;
  missing_income_limits: boolean;
  warnings: string[];
  evidence: Array<{ path: string; quote: string | null }>;
  limited_band: boolean;
  upper_limit: string | null;
  band: [string, string] | null;
  hardship: boolean;
}
interface SharedCase {
  id: string;
  tags: string[];
  sheet: string;
  household: { size: number; annual_cents: number | null; state: string; programs: Household["programs"]; insured: boolean | null };
  waive: WaiveAnswer;
}
const shared = JSON.parse(readFileSync("fixtures/fastscan/shared-cases.json", "utf8")) as {
  waive: { repository: string; commit: string; generated_on: string };
  sheets: Record<string, unknown>;
  cases: SharedCase[];
};

/** Waive's outcome names to Snap's. Waive's one "unknown" is two answers in Snap: no income rules at all, or none for this income. */
function snapOutcome(w: WaiveAnswer): Outcome {
  const named: Record<string, Outcome> = {
    free: "free_care",
    discount: "discount",
    assistance: "assistance",
    not_owed: "not_owed",
    above_level: "above_levels",
    not_eligible: "not_resident",
    needs_info: "needs_income",
  };
  if (w.tier === "unknown") return w.missing_income_limits ? "no_income_rules" : "policy_silent";
  const outcome = named[w.tier];
  if (!outcome) throw new Error(`Waive outcome Snap does not know: ${w.tier}`);
  return outcome;
}
const pct = (v: string | null) => (v == null ? null : hundredths(v));

describe("the shared cases file", () => {
  it("records the Waive commit and the date its answers came from", () => {
    expect(shared.waive.repository).toBe("Fluffy-SHIBAINU/waive-data");
    expect(shared.waive.commit).toMatch(/^8078243[0-9a-f]{33}$/);
    expect(shared.waive.generated_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("covers every situation the plan asks for", () => {
    const tags = new Set(shared.cases.flatMap((c) => c.tags));
    for (const tag of ["above_top", "residency", "programs", "assets", "gap", "alaska", "hawaii", "presumptive", "ceiling", "no_limits", "needs_income", "insured", "boundary", "rounding"]) {
      expect(tags, tag).toContain(tag);
    }
    const outcomes = new Set(shared.cases.map((c) => snapOutcome(c.waive)));
    expect([...outcomes].sort()).toEqual(
      ["above_levels", "assistance", "discount", "free_care", "needs_income", "no_income_rules", "not_owed", "not_resident", "policy_silent"].sort(),
    );
    expect(new Set(shared.cases.map((c) => c.id)).size).toBe(shared.cases.length);
  });
});

describe("Snap's rules against Waive's answers", () => {
  it.each(shared.cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const sheet = readSheet(shared.sheets[c.sheet]);
    const h = c.household;
    const got = scan(sheet, { size: h.size, annualCents: h.annual_cents, state: h.state, programs: h.programs, insured: h.insured });
    const w = c.waive;
    expect(got.outcome).toBe(snapOutcome(w));
    expect(got.warnings).toEqual(w.warnings);
    expect(got.fplHundredths).toBe(pct(w.fpl_percent));
    expect(got.discountPercent).toBe(w.discount_percent == null ? null : Number(w.discount_percent));
    expect(got.evidence.map((e) => ({ path: e.path, quote: e.quote }))).toEqual(w.evidence);
    expect(got.limitedBand).toBe(w.limited_band);
    expect(got.upperLimit).toBe(pct(w.upper_limit));
    expect(got.termsBand && [got.termsBand.min_fpl_exclusive, got.termsBand.max_fpl_inclusive].map(String)).toEqual(w.band);
    expect(got.hardship).toBe(w.hardship);
  });
});

describe("a sheet as Waive's route sends it, with every unset field as null", () => {
  const unset = ["free_care_max_fpl", "discount_tiers", "assistance_ceiling_fpl", "asset_test", "residency", "insured_patients_covered", "min_balance", "services_excluded", "medical_hardship", "uninsured_discount", "bands_without_percent", "patient_share_of_charges"];
  const withNulls = (body: unknown) => {
    const b = body as { eligibility: Record<string, unknown>; programs?: Record<string, unknown> };
    const nulls = Object.fromEntries(unset.map((k) => [k, null]));
    return { eligibility: { ...nulls, ...b.eligibility }, programs: { presumptive: null, state_programs: null, public_programs_first: null, ...b.programs } };
  };

  it.each(shared.cases.map((c) => [c.id, c] as const))("%s gives the same finding", (_id, c) => {
    const h = c.household;
    const household = { size: h.size, annualCents: h.annual_cents, state: h.state, programs: h.programs, insured: h.insured };
    expect(scan(readSheet(withNulls(shared.sheets[c.sheet])), household)).toEqual(scan(readSheet(shared.sheets[c.sheet]), household));
  });

  it("accepts null inside a field too", () => {
    const sheet = readSheet({
      eligibility: {
        free_care_max_fpl: { value: "200", quote: null, source_id: null },
        medical_hardship: { value: { bills_percent_of_income: "25", discount_percent: null }, quote: "q", source_id: "s" },
        patient_share_of_charges: { value: { percent_paid: "27", max_fpl_inclusive: null }, quote: "q", source_id: "s" },
      },
      programs: null,
    });
    expect(scan(sheet, { size: 1, annualCents: 9000000, state: "WA", programs: [], insured: null })).toMatchObject({ outcome: "above_levels", upperLimit: null, hardship: true });
  });
});

describe("the two sheet facts Waive's engine does not read", () => {
  const sheets = shared.sheets;
  const household = (over: Partial<Household>): Household => ({ size: 1, annualCents: 3756000, state: "WA", programs: [], insured: null, ...over });

  it("an uninsured discount counts only when insurance paid nothing", () => {
    const sheet = readSheet(sheets["insured-excluded"]);
    expect(scan(sheet, household({ insured: false })).uninsuredDiscount).toBe(true);
    expect(scan(sheet, household({ insured: null })).uninsuredDiscount).toBe(false);
    expect(scan(sheet, household({ insured: true })).uninsuredDiscount).toBe(false);
    expect(scan(readSheet(sheets.tiers), household({ insured: false })).uninsuredDiscount).toBe(false);
  });

  it("the insured exclusion counts only when insurance paid part", () => {
    const sheet = readSheet(sheets["insured-excluded"]);
    expect(scan(sheet, household({ insured: true })).insuredExcluded).toBe(true);
    expect(scan(sheet, household({ insured: null })).insuredExcluded).toBe(false);
    expect(scan(readSheet(sheets.tiers), household({ insured: true })).insuredExcluded).toBe(false);
  });

  it("names the program behind a Medicaid or QMB answer, QMB first", () => {
    const sheet = readSheet(sheets.tiers);
    expect(scan(sheet, household({ programs: ["medicaid"] })).protectedBy).toBe("medicaid");
    expect(scan(sheet, household({ programs: ["medicaid", "qmb"] })).protectedBy).toBe("qmb");
    expect(scan(sheet, household({ programs: ["snap"] })).protectedBy).toBeNull();
  });
});

describe("income as a percent of the guideline", () => {
  it("rounds half up to the hundredth in whole numbers", () => {
    expect(incomeHundredths(3192001, 1, "WA")).toBe(20000);
    expect(incomeHundredths(3192638, 1, "WA")).toBe(20004);
    expect(incomeHundredths(399, 1, "WA")).toBe(3); // 0.025%: exactly half a hundredth, rounds up
    expect(incomeHundredths(398, 1, "WA")).toBe(2);
  });

  it("refuses a negative or fractional income", () => {
    expect(() => incomeHundredths(-1, 1, "WA")).toThrow();
    expect(() => incomeHundredths(10.5, 1, "WA")).toThrow();
  });
});

describe("Alaska and Hawaii poverty guidelines", () => {
  it("uses the 2026 tables for those states, in any case", () => {
    expect(guidelineCents(1, 2026, "AK")).toBe(1995000);
    expect(guidelineCents(8, 2026, "ak")).toBe(6965000);
    expect(guidelineCents(1, 2026, "HI")).toBe(1836000);
    expect(guidelineCents(8, 2026, "HI")).toBe(6407000);
    expect(fplPercent(3990000, 1, 2026, "AK")).toBe(200);
  });

  it("keeps the contiguous table for every other state and when no state is given", () => {
    expect(guidelineCents(1, 2026, "WA")).toBe(1596000);
    expect(guidelineCents(1)).toBe(1596000);
    expect(guidelineCents(1, 2025, "WA")).toBe(1565000);
  });

  it("refuses Alaska and Hawaii in a year whose tables were not read", () => {
    expect(() => guidelineCents(1, 2025, "AK")).toThrow(/AK in 2025/);
    expect(() => guidelineCents(1, 2025, "HI")).toThrow(/HI in 2025/);
  });
});

describe("reading a sheet from Waive", () => {
  const ok = { eligibility: { free_care_max_fpl: { value: "200", quote: "q", source_id: "s" } } };

  it("accepts Waive's shape, numbers as strings or numbers", () => {
    expect(readSheet(ok)).toBe(ok);
    expect(() => readSheet({ eligibility: { free_care_max_fpl: { value: 200 } }, programs: {} })).not.toThrow();
  });

  it.each([
    ["no eligibility", {}],
    ["a percentage that is not a number", { eligibility: { free_care_max_fpl: { value: "two hundred" } } }],
    ["an empty percentage", { eligibility: { free_care_max_fpl: { value: "" } } }],
    ["a field without a value", { eligibility: { free_care_max_fpl: { quote: "q" } } }],
    ["a quote that is not text", { eligibility: { free_care_max_fpl: { value: "200", quote: 7 } } }],
    ["bands out of order", { eligibility: { discount_tiers: { value: [{ min_fpl_exclusive: "300", max_fpl_inclusive: "400", discount_percent: 50 }, { min_fpl_exclusive: "200", max_fpl_inclusive: "300", discount_percent: 75 }] } } }],
    ["a band that ends at its start", { eligibility: { discount_tiers: { value: [{ min_fpl_exclusive: "300", max_fpl_inclusive: "300", discount_percent: 50 }] } } }],
    ["a band without a discount", { eligibility: { discount_tiers: { value: [{ min_fpl_exclusive: "0", max_fpl_inclusive: "300" }] } } }],
    ["a band on something unknown", { eligibility: { discount_tiers: { value: [{ min_fpl_exclusive: "0", max_fpl_inclusive: "300", discount_percent: 50, applies_to: "net" }] } } }],
    ["a residency that is not a list", { eligibility: { residency: { value: "MA" } } }],
    ["an asset test that is not true or false", { eligibility: { asset_test: { value: "yes" } } }],
    ["programs that are not a list", { eligibility: {}, programs: { presumptive: { value: "SNAP" } } }],
  ])("refuses %s", (_name, body) => {
    expect(() => readSheet(body)).toThrow();
  });
});
