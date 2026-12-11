/**
 * The parts of a hospital's financial-assistance sheet that Fast Scan's rules read: its
 * `eligibility` and `programs` sections, as Waive serves them at GET /atlas/<ccn>.json.
 * Waive writes most numbers as decimal strings ("200", "250.5") and discount percentages as
 * numbers (75, 63.28); both are accepted. Fields the rules never read are left out of the type and
 * pass through untouched.
 *
 * The sheet arrives from Waive untyped (PR 2's adapter). It is data, never trusted: `readSheet`
 * checks every field the rules use and throws on anything malformed.
 */

export type SheetNumber = number | string;

/** A fact and where it came from. A documented fact quotes its source word for word. */
export interface Cited<T> {
  value: T;
  quote?: string | null;
  source_id?: string | null;
}

export interface DiscountBand {
  min_fpl_exclusive: SheetNumber;
  max_fpl_inclusive: SheetNumber;
  discount_percent: SheetNumber;
  /** "gross_charges": the percentage comes off full charges only, not an insured patient's share. */
  applies_to?: "gross_charges" | null;
  /** A test the band adds, in the policy's words. */
  condition?: string | null;
}

/** A band the policy names without a percentage, in its own words. */
export interface TermsBand {
  min_fpl_exclusive: SheetNumber;
  max_fpl_inclusive: SheetNumber;
  terms: string;
}

export interface SheetEligibility {
  free_care_max_fpl?: Cited<SheetNumber> | null;
  discount_tiers?: Cited<DiscountBand[]> | null;
  /** The highest income at which the policy offers any help, when it states no band. */
  assistance_ceiling_fpl?: Cited<SheetNumber> | null;
  asset_test?: Cited<boolean> | null;
  /** Two-letter state codes the policy is limited to. */
  residency?: Cited<string[]> | null;
  insured_patients_covered?: Cited<boolean> | null;
  medical_hardship?: Cited<{ bills_percent_of_income: SheetNumber; discount_percent?: SheetNumber | null }> | null;
  uninsured_discount?: Cited<Array<{ discount_percent: SheetNumber; care?: "all" | "inpatient" | "outpatient" }>> | null;
  bands_without_percent?: Cited<TermsBand[]> | null;
  /** The share of charges the patient pays, up to an income. */
  patient_share_of_charges?: Cited<{ percent_paid: SheetNumber; max_fpl_inclusive?: SheetNumber | null }> | null;
}

export interface SheetPrograms {
  /** Programs whose members qualify without an income check. */
  presumptive?: Cited<string[]> | null;
}

export interface Sheet {
  eligibility: SheetEligibility;
  programs?: SheetPrograms | null;
}

/** A sheet percentage in hundredths of a percent, so every comparison is between whole numbers. */
export function hundredths(value: SheetNumber): number {
  if (typeof value === "string" && value.trim() === "") throw new Error("Sheet number is empty");
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Sheet number is not a percentage: ${String(value)}`);
  return Math.round(n * 100);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function cited(section: Record<string, unknown>, key: string, check: (value: unknown) => void): void {
  const field = section[key];
  if (field == null) return;
  if (!isObject(field) || !("value" in field)) throw new Error(`Sheet field ${key} is not a cited value`);
  for (const k of ["quote", "source_id"] as const) {
    if (field[k] != null && typeof field[k] !== "string") throw new Error(`Sheet field ${key}.${k} is not text`);
  }
  check(field.value);
}

const percent = (v: unknown) => {
  if (typeof v !== "number" && typeof v !== "string") throw new Error("Sheet percentage is not a number");
  hundredths(v);
};
const list = (item: (v: unknown) => void) => (v: unknown) => {
  if (!Array.isArray(v)) throw new Error("Sheet list is not a list");
  v.forEach(item);
};
const record = (fields: Record<string, (v: unknown) => void>, optional: string[] = []) => (v: unknown) => {
  if (!isObject(v)) throw new Error("Sheet entry is not an object");
  for (const [k, check] of Object.entries(fields)) if (v[k] != null || !optional.includes(k)) check(v[k]);
};
const text = (v: unknown) => {
  if (typeof v !== "string") throw new Error("Sheet text is not text");
};
const flag = (v: unknown) => {
  if (typeof v !== "boolean") throw new Error("Sheet flag is not true or false");
};
const range = (v: unknown) => {
  record({ min_fpl_exclusive: percent, max_fpl_inclusive: percent })(v);
  const r = v as { min_fpl_exclusive: SheetNumber; max_fpl_inclusive: SheetNumber };
  if (hundredths(r.max_fpl_inclusive) <= hundredths(r.min_fpl_exclusive)) throw new Error("Sheet band ends at or below its start");
};

/** Check an untyped sheet body from Waive and return it typed. Throws on anything the rules cannot read. */
export function readSheet(body: unknown): Sheet {
  if (!isObject(body) || !isObject(body.eligibility)) throw new Error("Sheet has no eligibility section");
  const e = body.eligibility;
  cited(e, "free_care_max_fpl", percent);
  cited(e, "discount_tiers", (v) => {
    list((band) => {
      range(band);
      record({ discount_percent: percent, condition: text }, ["condition"])(band);
      const scope = (band as { applies_to?: unknown }).applies_to;
      if (scope != null && scope !== "gross_charges") throw new Error(`Sheet band applies to something unknown: ${String(scope)}`);
    })(v);
    const bands = v as DiscountBand[];
    for (let i = 1; i < bands.length; i++) {
      if (hundredths(bands[i]!.min_fpl_exclusive) < hundredths(bands[i - 1]!.max_fpl_inclusive)) throw new Error("Sheet bands overlap or are out of order");
    }
  });
  cited(e, "assistance_ceiling_fpl", percent);
  cited(e, "asset_test", flag);
  cited(e, "residency", list(text));
  cited(e, "insured_patients_covered", flag);
  cited(e, "medical_hardship", record({ bills_percent_of_income: percent, discount_percent: percent }, ["discount_percent"]));
  cited(e, "uninsured_discount", list(record({ discount_percent: percent })));
  cited(e, "bands_without_percent", list((band) => (range(band), record({ terms: text })(band))));
  cited(e, "patient_share_of_charges", record({ percent_paid: percent, max_fpl_inclusive: percent }, ["max_fpl_inclusive"]));
  if (body.programs != null) {
    if (!isObject(body.programs)) throw new Error("Sheet programs section is not an object");
    cited(body.programs, "presumptive", list(text));
  }
  return body as unknown as Sheet;
}
