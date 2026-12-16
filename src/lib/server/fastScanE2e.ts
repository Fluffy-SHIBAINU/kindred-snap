import type { BillHeaderReader, BillHeaderResult } from "@/lib/adapters/extract/billHeader";
import { FakePayments } from "@/lib/adapters/payments/fake";
import type { SessionParams, SessionView } from "@/lib/adapters/payments/types";
import { FakeWaive, syntheticSheet, type FakeAnswer } from "@/lib/adapters/waive";
import { readSheet } from "@/lib/adapters/waive/types";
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

export type FastScanE2e = { hospitals: Hospital[]; cleared: ClearedEntry[]; waive: FakeWaive; payments: SeamPayments; photoReader: SeamPhotoReader; seed: (store: Store) => Promise<void> };

/**
 * The bill photo read without Google (BILL_PHOTO on with a fake key string): whatever photo is sent, the reads come in
 * turn: a fictional hospital that matches one entry, a printed name that matches none (the list opens with it), and a
 * photo that cannot be read. Nothing here reaches Google.
 */
export class SeamPhotoReader implements BillHeaderReader {
  private n = 0;
  async read(): Promise<BillHeaderResult> {
    const turn = this.n++ % 3;
    if (turn === 2) return { status: "unreadable" };
    const name = turn === 0 ? "Riverbend Community Hospital" : "Riverbend Community Hosp. East Campus";
    return { status: "ok", read: { hospitalName: name, hospitalAddress: "100 Example Way, Tacoma, WA 98400", hospitalState: "WA", amountOwedCents: 46_600, statementDate: "2026-11-30" } };
  }
}

/**
 * The pay step without Stripe (the 3106 server, PAYMENTS_SCAN=test with fake key strings): no payment page is drawn.
 * A checkout goes straight to its return address, and the case's household size picks what "happened" there: 2 people,
 * the person cancelled (5b); 3, Stripe finished but has not confirmed the payment (5c, for good); 4, Stripe makes no
 * session (the checkout answers 502 stripe_unavailable, so 4b says the page did not open); anyone else paid $0.99 (5a).
 * Nothing here reaches Stripe.
 */
export class SeamPayments extends FakePayments {
  store: Store | null = null;
  override async createSession(params: SessionParams): Promise<SessionView> {
    const view = await super.createSession(params);
    const p = this.store && params.client_reference_id ? await this.store.purchases.get(params.client_reference_id) : null;
    const c = this.store && p?.intendedCaseId ? await this.store.cases.get(p.intendedCaseId) : null;
    const size = c?.income?.householdSize;
    if (size === 4) throw new Error("seam: Stripe makes no session for a household of 4");
    const success = (params.success_url ?? "").replace("{CHECKOUT_SESSION_ID}", view.id);
    if (size !== 2 && size !== 3) this.pay(view.id, 99);
    const url = size === 2 ? (params.cancel_url ?? "") : success;
    this.sessions.set(view.id, { ...this.sessions.get(view.id)!, url, ...(size === 3 ? { status: "complete" } : {}) });
    return { ...this.sessions.get(view.id)! };
  }
}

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
  // the pay step's 4b when the hospital stops being checkable after the questions (see SECOND_READ)
  aspen: { ccn: "990008", name: "Aspen Falls Hospital", city: "Testville", state: "WA" },
  birchwood: { ccn: "990009", name: "Birchwood Hospital", city: "Testville", state: "WA" },
  coral: { ccn: "990010", name: "Coral Cove Hospital", city: "Testville", state: "WA" },
} satisfies Record<string, Hospital>;

const H = E2E_HOSPITALS;

function sheet(h: Hospital, version: number, eligibility: Record<string, unknown>, programs?: unknown): FakeAnswer {
  const body = syntheticSheet(h.ccn, version, h.state) as Record<string, unknown>;
  body.eligibility = eligibility;
  if (programs !== undefined) body.programs = programs;
  return { body };
}

const cite = (value: unknown, quote?: string) => ({ value, ...(quote ? { quote } : {}) });

/** What Waive serves on a hospital's second read only, when 4b asks (the first is the pick; every later read is the sheet again). */
const SECOND_READ: Record<string, FakeAnswer> = {
  // another version than the cleared one: 6f
  [H.aspen.ccn]: sheet(H.aspen, 2, { free_care_max_fpl: cite("200") }),
  // no income levels and no programs: W18
  [H.birchwood.ccn]: sheet(H.birchwood, 1, { asset_test: cite(true) }),
  // Waive does not answer: W19, and its Try again finds the sheet again (4b)
  [H.coral.ccn]: "unreachable",
};

/**
 * Harbor Point: Waive serves its sheet at the pick and is unreachable at the scan's run, then again in turn, so 6f after
 * the questions (Try again, Pick another hospital) can be clicked. A pass is the pick and the run; with the pay step on,
 * also 4b and the checkout before the run. Aspen Falls, Birchwood and Coral Cove: SECOND_READ.
 */
class SeamWaive extends FakeWaive {
  private reads = new Map<string, number>();
  constructor(answers: Record<string, FakeAnswer>, private readonly pass: number) {
    super(answers);
  }
  override async fetchSheet(ccn: string) {
    const n = this.reads.get(ccn) ?? 0;
    this.reads.set(ccn, n + 1);
    if (ccn === E2E_HOSPITALS.harbor.ccn && n % this.pass === this.pass - 1) return { ok: false as const, reason: "unreachable" as const };
    const second = SECOND_READ[ccn];
    if (second && n === 1) return typeof second === "string" ? { ok: false as const, reason: second } : readSheet(ccn, second.body);
    return super.fetchSheet(ccn);
  }
}

function build(env: Env): FastScanE2e {
  const payments = new SeamPayments();
  const sheets: Record<string, FakeAnswer> = {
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
    [H.aspen.ccn]: sheet(H.aspen, 1, { free_care_max_fpl: cite("200", "Free care up to 200% of the federal poverty guideline.") }),
    [H.birchwood.ccn]: sheet(H.birchwood, 1, { free_care_max_fpl: cite("200", "Free care up to 200% of the federal poverty guideline.") }),
    [H.coral.ccn]: sheet(H.coral, 1, { free_care_max_fpl: cite("200", "Free care up to 200% of the federal poverty guideline.") }),
  };
  const waive = new SeamWaive(sheets, (env.PAYMENTS_SCAN ?? "off") === "off" ? 2 : 4);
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
      { ccn: H.aspen.ccn, version: 1 },
      { ccn: H.birchwood.ccn, version: 1 },
      { ccn: H.coral.ccn, version: 1 },
    ],
    waive,
    payments,
    photoReader: new SeamPhotoReader(),
    seed: async (store) => {
      payments.store = store;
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

// one seam per server process: `next dev` loads route handlers and pages as separate module graphs, and the fake
// payments' sessions must be the same in both (as the store is, on globalThis)
const holder = globalThis as typeof globalThis & { __snapFastScanE2e?: FastScanE2e };

/** The seam, or null: always null in a production build, and unless FAST_SCAN_E2E is exactly "1". */
export function fastScanE2e(env: Env = process.env): FastScanE2e | null {
  if (env.NODE_ENV === "production" || env.FAST_SCAN_E2E !== "1") return null;
  return (holder.__snapFastScanE2e ??= build(env));
}
