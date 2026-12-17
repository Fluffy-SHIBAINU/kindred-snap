import { getWaive, type WaiveSheet, type WaiveSource } from "@/lib/adapters/waive";

/**
 * A hospital sheet the owner has cleared: the hospital's CMS number and the one sheet version that was read and checked.
 * `insuredQuoteChecked`: the owner also checked the sheet's quote that insured patients are not covered; only then does
 * that rule lower "likely" to "possible" (src/lib/fastScan/answer.ts). Absent means not checked.
 */
export type ClearedEntry = { ccn: string; version: number; insuredQuoteChecked?: true };

/**
 * Snap's cleared list: the record of which hospital sheets Snap may answer from (owner's decision Q3, 2026-12-11).
 * Adding a hospital is the owner's decision, one pull request at a time. A hospital off the list answers "not_cleared";
 * while the list is empty paymentMode refuses live. When Waive publishes a new version of a listed sheet, Snap stops
 * answering for that hospital ("version_mismatch") until the version here is updated.
 */
export const CLEARED: readonly ClearedEntry[] = [
  { ccn: "220086", version: 8 }, // Beth Israel Deaconess Medical Center
  { ccn: "220163", version: 14 }, // UMass Memorial Medical Center, University Campus
  { ccn: "220001", version: 13 }, // UMass Memorial HealthAlliance Hospitals
];

/**
 * Why Snap may not answer from a hospital's sheet now. PR 3 shows each as "We can't check this hospital yet" (or its
 * Waive-unreachable variant).
 * - not_cleared: the hospital is not on the cleared list.
 * - sheet_missing: Waive has no sheet for it.
 * - sheet_held: Waive holds its newest version (under review).
 * - version_mismatch: Waive serves another version than the cleared one.
 * - no_person_check: Massachusetts, and the served version has no second check by a person (an AI check never counts).
 * - waive_unreachable: Waive did not answer (network, timeout, 5xx, WAIVE_URL unset).
 * - waive_error: Waive answered with something Snap cannot use.
 */
export type SheetRefusal = "not_cleared" | "sheet_missing" | "sheet_held" | "version_mismatch" | "no_person_check" | "waive_unreachable" | "waive_error";

export type SheetGate = { ok: true; sheet: WaiveSheet; insuredQuoteChecked: boolean } | { ok: false; reason: SheetRefusal };

const FETCH_REFUSAL = { missing: "sheet_missing", unreachable: "waive_unreachable", error: "waive_error" } as const;

/** Massachusetts sheets need a person's second check. CMS numbers of MA hospitals start with 22; a sheet with no state is treated as MA. */
const needsPersonCheck = (s: WaiveSheet) => s.state === null || s.state === "MA" || s.ccn.startsWith("22");

/**
 * May Snap answer from this hospital's sheet now? Reads Waive at the moment of asking and keeps no copy. The cleared
 * list is checked first, so a hospital off the list causes no read.
 */
export async function sheetGate(ccn: string, waive: WaiveSource = getWaive(), cleared: readonly ClearedEntry[] = CLEARED): Promise<SheetGate> {
  const entry = cleared.find((e) => e.ccn === ccn);
  if (!entry) return { ok: false, reason: "not_cleared" };
  const got = await waive.fetchSheet(ccn);
  if (!got.ok) return { ok: false, reason: FETCH_REFUSAL[got.reason] };
  const sheet = got.sheet;
  if (sheet.held) return { ok: false, reason: "sheet_held" };
  if (sheet.version !== entry.version) return { ok: false, reason: "version_mismatch" };
  if (needsPersonCheck(sheet)) {
    const check = sheet.secondCheck;
    if (check?.kind !== "person" || check.publishedVersion !== entry.version) return { ok: false, reason: "no_person_check" };
  }
  return { ok: true, sheet, insuredQuoteChecked: entry.insuredQuoteChecked === true };
}
