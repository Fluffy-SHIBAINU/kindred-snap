/** HHS poverty guidelines, 48 contiguous states and DC, in cents. Source: fixtures/hospitals.json → poverty_guidelines. */
export const POVERTY_GUIDELINES: Record<number, { base: number; perPerson: number }> = {
  2026: { base: 1596000, perPerson: 568000 },
  2025: { base: 1565000, perPerson: 550000 },
};
/**
 * HHS poverty guidelines for Alaska and Hawaii, in cents. Source: the same ASPE page
 * (https://aspe.hhs.gov/topics/poverty-economic-mobility/poverty-guidelines), "2026 Poverty
 * Guidelines for Alaska" and "for Hawaii", read on 2026-12-11. The 2025 tables for these two
 * states were not read (ASPE's prior-years page answered 404), so 2025 refuses them.
 */
export const STATE_GUIDELINES: Record<number, Record<"AK" | "HI", { base: number; perPerson: number }>> = {
  2026: { AK: { base: 1995000, perPerson: 710000 }, HI: { base: 1836000, perPerson: 653000 } },
};
export const DEFAULT_GUIDELINE_YEAR = 2026;

/** The guideline for a household. `state` matters only for Alaska and Hawaii; every other state uses the contiguous table. */
export function guidelineCents(householdSize: number, year = DEFAULT_GUIDELINE_YEAR, state?: string): number {
  const region = state?.trim().toUpperCase();
  const own = region === "AK" || region === "HI";
  const g = own ? STATE_GUIDELINES[year]?.[region] : POVERTY_GUIDELINES[year];
  if (!g) throw new Error(`No poverty guideline for ${own ? `${region} in ` : ""}${year}`);
  if (!Number.isInteger(householdSize) || householdSize < 1) throw new Error(`Household size must be a whole number of at least 1`);
  return g.base + g.perPerson * (householdSize - 1);
}

/** Percent of the federal poverty guideline, to one decimal place. */
export function fplPercent(annualCents: number, householdSize: number, year = DEFAULT_GUIDELINE_YEAR, state?: string): number {
  if (annualCents < 0) throw new Error("Income cannot be negative");
  return Math.round((annualCents / guidelineCents(householdSize, year, state)) * 1000) / 10;
}
