import { FakeWaive, syntheticSheet, type FakeAnswer } from "@/lib/adapters/waive";
import type { Store } from "@/lib/adapters/store/types";
import type { ClearedEntry } from "@/lib/cleared";
import type { Hospital } from "@/lib/hospitals";
import type { Case } from "@/lib/types";

/**
 * Local Playwright only: FAST_SCAN_E2E=1 on the 3104 `next dev` server (playwright.config.ts) gives Fast Scan fictional
 * hospitals, a cleared list naming them and a fake Waive serving synthetic sheets, so every screen can be clicked
 * through. A production build (every deployment, previews included) ignores the variable, as it ignores the stand-in
 * session (kindred-auth.ts); tests/fastScanE2e.test.ts holds both rules. The real cleared list (src/lib/cleared.ts) is
 * not touched: these entries exist only inside this seam. No real hospital, policy or person appears here.
 */

type Env = Record<string, string | undefined>;

export type FastScanE2e = { hospitals: Hospital[]; cleared: ClearedEntry[]; waive: FakeWaive; seed: (store: Store) => Promise<void> };

/** The stand-in session's account (bypassUser in src/lib/server/kindred-auth.ts). */
const BYPASS_ACCOUNT = "kindred:bypass";

/** A real bill case (no practice fixture) the investigation lock stops while FAST_SCAN is on; the W36 spec starts from it. */
export const E2E_REAL_BILL_CASE = "00000000-0000-4000-8000-0000000e2e36";

// Fictional hospitals, from the signed-off mocks' practice list (STRINGS.md) plus one more for the policy gap.
export const E2E_HOSPITALS = {
  riverbend: { ccn: "990001", name: "Riverbend Community Hospital", city: "Tacoma", state: "WA" },
  juniper: { ccn: "990002", name: "Juniper Ridge Medical Center", city: "Boise", state: "ID" },
  larkfield: { ccn: "990003", name: "Larkfield Memorial Hospital", city: "Dayton", state: "OH" },
  stonebrook: { ccn: "990004", name: "Stonebrook Valley Hospital", city: "Fresno", state: "CA" },
  millbrook: { ccn: "990005", name: "Millbrook Bay Hospital", city: "Portland", state: "ME" },
  cedar: { ccn: "990006", name: "Cedar Hollow Hospital", city: "Testville", state: "WA" },
  harbor: { ccn: "990007", name: "Harbor Point Hospital", city: "Testville", state: "WA" },
} satisfies Record<string, Hospital>;

const H = E2E_HOSPITALS;

function sheet(h: Hospital, version: number, eligibility: Record<string, unknown>, programs?: unknown): FakeAnswer {
  const body = syntheticSheet(h.ccn, version, h.state) as Record<string, unknown>;
  body.eligibility = eligibility;
  if (programs !== undefined) body.programs = programs;
  return { body };
}

const cite = (value: unknown, quote?: string) => ({ value, ...(quote ? { quote } : {}) });

/**
 * Harbor Point: Waive serves its sheet at the pick and is unreachable at the scan, then again in turn, so 6f after the
 * questions (Try again, Pick another hospital) can be clicked: one pick and one run per pass of the spec.
 */
class SeamWaive extends FakeWaive {
  private harborReads = 0;
  override async fetchSheet(ccn: string) {
    if (ccn === E2E_HOSPITALS.harbor.ccn && this.harborReads++ % 2 === 1) return { ok: false as const, reason: "unreachable" as const };
    return super.fetchSheet(ccn);
  }
}

function build(): FastScanE2e {
  const waive = new SeamWaive({
    // 6a (235%: the 75% tier), 6c above every level (451%) and by residency, and 6g
    [H.riverbend.ccn]: sheet(H.riverbend, 3, {
      free_care_max_fpl: cite("200", "Households with income at or below 200% of the federal poverty guideline receive a 100% discount on hospital charges."),
      discount_tiers: cite(
        [
          { min_fpl_exclusive: "200", max_fpl_inclusive: "300", discount_percent: 75 },
          { min_fpl_exclusive: "300", max_fpl_inclusive: "400", discount_percent: 50 },
        ],
        "Households with income between 201% and 300% of the federal poverty guideline receive a 75% discount; households between 301% and 400% receive a 50% discount.",
      ),
      residency: cite(["WA"]),
    }),
    // 6b with every reason: a full-charges band with a condition, insured patients not covered, assets counted; and above
    // its levels, an upper limit, a named band, hardship help and an uninsured discount
    [H.larkfield.ccn]: sheet(H.larkfield, 2, {
      discount_tiers: cite(
        [{ min_fpl_exclusive: "0", max_fpl_inclusive: "400", discount_percent: 60, applies_to: "gross_charges", condition: "Applies to medically necessary care." }],
        "Patients with income up to 400% of the federal poverty guideline receive a 60% discount on gross charges for medically necessary care.",
      ),
      assistance_ceiling_fpl: cite("500"),
      asset_test: cite(true),
      insured_patients_covered: cite(false),
      bands_without_percent: cite([{ min_fpl_exclusive: "400", max_fpl_inclusive: "600", terms: "Interest-free payment plans are available." }]),
      medical_hardship: cite({ bills_percent_of_income: "20" }),
      uninsured_discount: cite([{ discount_percent: 40, care: "all" }]),
    }),
    // a cleared sheet with no income levels and no programs: W18 at the picker
    [H.stonebrook.ccn]: sheet(H.stonebrook, 1, { asset_test: cite(true) }),
    // Waive does not answer: W19 and W20
    [H.millbrook.ccn]: "unreachable",
    // 6e: help up to 150%, and again above 200%; nothing in between
    [H.cedar.ccn]: sheet(H.cedar, 1, {
      free_care_max_fpl: cite("150", "Free care up to 150% of the federal poverty guideline."),
      discount_tiers: cite([{ min_fpl_exclusive: "200", max_fpl_inclusive: "300", discount_percent: 40 }], "40% off from 201% to 300%."),
    }),
    [H.harbor.ccn]: sheet(H.harbor, 1, { free_care_max_fpl: cite("200", "Free care up to 200% of the federal poverty guideline.") }),
  });
  return {
    hospitals: Object.values(H),
    // Juniper Ridge is not on it: "not one yet"
    cleared: [
      { ccn: H.riverbend.ccn, version: 3 },
      { ccn: H.larkfield.ccn, version: 2, insuredQuoteChecked: true },
      { ccn: H.stonebrook.ccn, version: 1 },
      { ccn: H.millbrook.ccn, version: 1 },
      { ccn: H.cedar.ccn, version: 1 },
      { ccn: H.harbor.ccn, version: 1 },
    ],
    waive,
    seed: async (store) => {
      if (await store.cases.get(E2E_REAL_BILL_CASE)) return;
      const at = new Date().toISOString();
      const c: Case = {
        id: E2E_REAL_BILL_CASE,
        code: "SNAP-E2E036",
        state: "created",
        patientName: "Test Patient",
        hospitalName: H.riverbend.name,
        ownerId: BYPASS_ACCOUNT,
        consent: null,
        income: null,
        steps: [],
        createdAt: at,
        updatedAt: at,
      };
      await store.cases.put(c);
    },
  };
}

let seam: FastScanE2e | null = null;

/** The seam, or null: always null in a production build, and unless FAST_SCAN_E2E is exactly "1". */
export function fastScanE2e(env: Env = process.env): FastScanE2e | null {
  if (env.NODE_ENV === "production" || env.FAST_SCAN_E2E !== "1") return null;
  return (seam ??= build());
}
