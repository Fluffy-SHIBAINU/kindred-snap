import { CCN, readSheet, type SheetFetch, type WaiveSource } from "./types";

/** What the fake serves for one hospital: a raw 200 body, or how Waive fails. */
export type FakeAnswer = { body: unknown } | "missing" | "unreachable" | "error";

/**
 * Serves synthetic sheets for tests. Bodies go through the same reader as the live adapter, so a test of the fake tests
 * the parsing too. A hospital it does not hold is missing.
 */
export class FakeWaive implements WaiveSource {
  readonly asked: string[] = [];
  constructor(private readonly answers: Record<string, FakeAnswer> = {}) {}

  async fetchSheet(ccn: string): Promise<SheetFetch> {
    this.asked.push(ccn);
    if (!CCN.test(ccn)) return { ok: false, reason: "error" };
    const a = this.answers[ccn] ?? "missing";
    return typeof a === "string" ? { ok: false, reason: a } : readSheet(ccn, a.body);
  }
}

/** A synthetic published sheet body in Waive's shape. Fictional hospital; no real policy figures. */
export function syntheticSheet(ccn: string, version: number, state: string, secondCheck?: { kind: string; published_version?: number }) {
  return {
    hospital: { ccn, name: "Synthetic Test Hospital", city: "Testville", state, zip: "00000", ownership: "Voluntary non-profit - Private" },
    version,
    status: "published",
    eligibility: { free_care_max_fpl: { value: "200", checked_on: "2026-12-01" } },
    sources: [],
    ...(secondCheck ? { second_check: { by: "Test Checker", date: "2026-12-01", version, published_version: version, ...secondCheck } } : {}),
    ledger: null,
  };
}

/** A synthetic held body: Waive serves who the hospital is and that it waits, no version and no figures. */
export function syntheticHeld(ccn: string, state: string) {
  return { ccn, name: "Synthetic Test Hospital", city: "Testville", state, status: "under_review", ledger: null };
}
