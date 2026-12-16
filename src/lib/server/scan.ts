import { randomUUID } from "node:crypto";
import { getWaive, type WaiveSource } from "@/lib/adapters/waive";
import type { Store } from "@/lib/adapters/store/types";
import { transition } from "@/lib/case/state";
import { putLive } from "@/lib/caseFlow";
import { CLEARED, sheetGate, type ClearedEntry } from "@/lib/cleared";
import { answerFor, noIncomeRules, refusalAnswer, type Answer } from "@/lib/fastScan/answer";
import { scan, type Finding, type Household, type Program } from "@/lib/fastScan/rules";
import { hundredths, readSheet, type Sheet } from "@/lib/fastScan/sheet";
import { hospitalByCcn, type Hospital } from "@/lib/hospitals";
import { stateName } from "@/lib/states";
import type { Case, Eligibility, InsuranceAnswer, Purchase, ScanFacts, StoredScan } from "@/lib/types";
import { newCaseCode, parseIncome } from "./cases";
import { fastScanE2e } from "./fastScanE2e";
import { billPhotoOn, fastScanOn } from "./flags";
import { paymentMode } from "./paymentSwitch";
import { claimScanFor, peekScan, settleHeldScan, type ScanPeek } from "./scanEntitlement";

/**
 * Fast Scan on the server (plan §1.1, §1.3, §1.4): a case started from a hospital in the hospital file, the questions,
 * the sheet read from Waive through the cleared list, the rules, and the stored answer with its outcome record. It reads
 * no bill, calls no claims adapter and never runs the investigation. Callers check the FAST_SCAN switch, sign-in and
 * ownership first (src/app/(caregiver)/scan/actions.ts, src/lib/server/screens.ts).
 */

type Env = Record<string, string | undefined>;
export type ScanDeps = { waive?: WaiveSource; cleared?: readonly ClearedEntry[]; env?: Env; now?: () => string };

const nowIso = () => new Date().toISOString();

// the sheet source and cleared list a scan reads: the caller's, else the local Playwright seam's (never in a production build), else the real ones
const waiveOf = (deps: ScanDeps) => deps.waive ?? fastScanE2e()?.waive ?? getWaive(deps.env);
const clearedOf = (deps: ScanDeps) => deps.cleared ?? fastScanE2e()?.cleared ?? CLEARED;

/** The answers on the questions screen (3 Questions), checked. The balance is optional. */
export type ScanAnswers = { householdSize: number; annualCents: number; homeState: string; insurance: InsuranceAnswer; programs: Program[]; balanceCents: number | null };

/**
 * Which answer was wrong, one key per question: income and household (W30, W31), state (W32), insurance (W33), balance
 * (W34), and "answers" for anything else, such as an unknown program, which only a changed request can send (W35).
 */
export type AnswersError = "income" | "household" | "state" | "insurance" | "balance" | "answers";

const INSURANCE: readonly InsuranceAnswer[] = ["yes", "no", "not_sure"];
const PROGRAMS: readonly Program[] = ["medicaid", "qmb", "snap"];

/** Reads the questions form. Data from a person: every field is checked, nothing unknown passes. "none" in programs is the "None of these" box. */
export function readAnswers(form: FormData): { ok: true; answers: ScanAnswers } | { ok: false; error: AnswersError } {
  const annualCents = parseIncome(String(form.get("income") ?? ""));
  if (annualCents == null) return { ok: false, error: "income" };
  const householdSize = Number(form.get("household"));
  if (!Number.isInteger(householdSize) || householdSize < 1 || householdSize > 20) return { ok: false, error: "household" };
  const homeState = String(form.get("state") ?? "").toUpperCase();
  const insurance = String(form.get("insurance") ?? "") as InsuranceAnswer;
  const picked = form.getAll("program").map(String).filter((p) => p !== "none");
  if (!stateName(homeState)) return { ok: false, error: "state" };
  if (!INSURANCE.includes(insurance)) return { ok: false, error: "insurance" };
  if (!picked.every((p) => PROGRAMS.includes(p as Program))) return { ok: false, error: "answers" };
  const rawBalance = String(form.get("balance") ?? "").trim();
  const balanceCents = rawBalance ? parseIncome(rawBalance) : null;
  if (rawBalance && balanceCents == null) return { ok: false, error: "balance" };
  return { ok: true, answers: { householdSize, annualCents, homeState, insurance, programs: [...new Set(picked)] as Program[], balanceCents } };
}

/** While PAYMENTS_SCAN is unset or off, every scan is free and recorded as an `open` row (A14). Any other value: the ledger decides (scanEntitlement.ts). */
export const scansAreFree = (env: Env = process.env) => (env.PAYMENTS_SCAN ?? "off") === "off";

/**
 * The web's Fast Scan pages and Home's entry: FAST_SCAN on, and either no pay step (PAYMENTS_SCAN unset or off) or a pay
 * step that can take a payment (paymentMode on). A switch that cannot take one (no price, key or webhook secret, or
 * `test` on production) hides them, as if FAST_SCAN were off. The API routes keep their own answer (409 payment_needed).
 */
export const fastScanPagesOn = (env: Env = process.env, cleared: readonly ClearedEntry[] = CLEARED) =>
  fastScanOn(env) && (scansAreFree(env) || paymentMode("fast_scan", env, cleared).on);

/** The bill photo way in (BILL_PHOTO with a key), offered only where Fast Scan's pages are: Home's reply and the picker. */
export const billPhotoPagesOn = (env: Env = process.env, cleared: readonly ClearedEntry[] = CLEARED) => billPhotoOn(env) && fastScanPagesOn(env, cleared);

/**
 * Which "before running" form the case's next scan shows (a key, never a sentence), read from the ledger without
 * writing: "free" while PAYMENTS_SCAN is unset or off (4a, no first-scan line); with it on, the key peekScan gives
 * ("free_first": 4a with "Your first scan is free."; "pay": 4b; "paid_unused", "rerun", "no_rerun"). A switch that cannot
 * take a payment answers "pay": the scan answers payment_needed and checkout payments_off.
 */
export type BeforeRun = "free" | ScanPeek;

export async function beforeRun(store: Store, c: Case, deps: ScanDeps = {}): Promise<BeforeRun> {
  if (scansAreFree(deps.env)) return "free";
  const mode = paymentMode("fast_scan", deps.env, clearedOf(deps));
  if (!mode.on) return "pay";
  return peekScan(store.purchases, c.ownerId, c.id, mode.mode === "live");
}

/** With payments on, a stored answer whose scan was left claimed and unused is settled now (see runScan). */
export async function settleScan(store: Store, c: Case, deps: ScanDeps = {}): Promise<void> {
  const stored = c.eligibility?.scan;
  if (scansAreFree(deps.env) || c.state !== "scanned" || !stored) return;
  await settleHeldScan(store.purchases, c.ownerId, c.id, stored.answer.usesScan, (deps.now ?? nowIso)());
}

/** Why Snap may not answer from a hospital now, and the answer that says so (6f, W19 or W18). */
export type CheckRefusal = { answer: Answer; reason: string };

/**
 * Why Snap may not answer from this hospital now, or null: the cleared list, Waive and a sheet the rules can read, as the
 * scan checks them, and a sheet with no income levels and no programs (W18). One reason for every place that asks: the
 * picker (startScan), checkout before Stripe is called (canCheck, A6) and 4b (readyScreen). Reads Waive each time.
 */
export async function whyCantCheck(ccn: string, deps: ScanDeps = {}): Promise<CheckRefusal | null> {
  const gate = await sheetGate(ccn, waiveOf(deps), clearedOf(deps));
  if (!gate.ok) return { answer: refusalAnswer(gate.reason), reason: gate.reason };
  const sheet = sheetOf(gate.sheet);
  if (!sheet) return { answer: refusalAnswer("waive_error"), reason: "sheet_unreadable" };
  if (answersAtPicker(sheet)) return { answer: noIncomeRules(), reason: "no_income_rules" };
  return null;
}

/** Whether Snap may answer from this hospital now (whyCantCheck): checkout asks before Stripe is called (A6). */
export const canCheck = async (ccn: string, deps: ScanDeps = {}): Promise<boolean> => (await whyCantCheck(ccn, deps)) === null;

export type StartResult = { ok: true; caseId: string; hospital: Hospital } | ({ ok: false; hospital: Hospital | null } & (CheckRefusal | { answer: null; reason: string }));

/** The sheet through the rules' own reader (not the adapter's), which checks every field the rules read; null when it cannot be read. */
function sheetOf(s: { eligibility: unknown; programs?: unknown }): Sheet | null {
  try {
    return readSheet({ eligibility: s.eligibility, programs: s.programs });
  } catch {
    return null;
  }
}

/** The sheet sets income levels the rules can answer from. A sheet with only programs still needs the questions (a SNAP answer decides it). */
const answersAtPicker = (s: Sheet) =>
  !s.eligibility.free_care_max_fpl && !s.eligibility.discount_tiers?.value.length && !s.eligibility.assistance_ceiling_fpl && !s.programs?.presumptive?.value.length;

/**
 * The picker's choice. A hospital not in the file is refused with no answer. One Snap may not answer from (not cleared,
 * held, another version, Waive unreachable, a sheet the rules cannot read) gets 6f straight away, and so does a cleared
 * sheet with no income levels and no programs (W18): no questions, no case, no row (plan §1.3, wording §6). Otherwise a
 * new case in `created`, owned by the account, with no patient name ("the patient", decided 2026-12-12).
 */
export async function startScan(store: Store, ownerId: string, ccn: string, deps: ScanDeps = {}): Promise<StartResult> {
  const hospital = hospitalByCcn(ccn);
  if (!hospital) return { ok: false, hospital: null, answer: null, reason: "unknown_hospital" };
  const refused = await whyCantCheck(ccn, deps);
  if (refused) return { ok: false, hospital, ...refused };
  const at = (deps.now ?? nowIso)();
  const eligibility: Eligibility = { fplPercent: null, status: "unknown", discountPercent: null, quote: null, sourceUrl: null, hospitalCcn: ccn, basis: "waive" };
  const c: Case = {
    id: randomUUID(),
    code: newCaseCode(),
    state: "created",
    patientName: "",
    hospitalName: hospital.name,
    hospitalCcn: ccn,
    ownerId,
    consent: null,
    income: null,
    eligibility,
    steps: [],
    createdAt: at,
    updatedAt: at,
  };
  await store.cases.put(c);
  await store.appendAudit(c.id, { at, actor: ownerId, role: "helper", action: "case.created", details: { code: c.code, ccn } });
  return { ok: true, caseId: c.id, hospital };
}

/** The case's stored answer is a non-answer (it used no scan and gave its claimed one back): the case may be paid for again. */
export const holdsNonAnswer = (c: Case) => c.state === "scanned" && c.eligibility?.scan?.answer.usesScan === false;

export type ScanResult = { ok: true; c: Case; stored: StoredScan } | { ok: false; error: "payment_needed" | "not_a_scan_case" };

const insuredOf = (a: InsuranceAnswer): boolean | null => (a === "yes" ? true : a === "no" ? false : null);

/** The sheet's own figures the answer lines name. Read once, here; the sheet itself is not kept. */
function factsOf(sheet: Sheet | null): ScanFacts {
  const e = sheet?.eligibility;
  return {
    uninsured: (e?.uninsured_discount?.value ?? []).map((u) => ({ discountPercent: Number(u.discount_percent), care: u.care ?? "all" })),
    hardshipBillsPercent: e?.medical_hardship ? Number(e.medical_hardship.value.bills_percent_of_income) : null,
    freeCareLevel: e?.free_care_max_fpl ? hundredths(e.free_care_max_fpl.value) : null,
    ceilingLevel: e?.assistance_ceiling_fpl ? hundredths(e.assistance_ceiling_fpl.value) : null,
    residencyStates: (e?.residency?.value ?? []).map((s) => stateName(s) ?? s.toUpperCase()),
  };
}

function statusOf(f: Finding | null, a: Answer): Eligibility["status"] {
  if (a.key === "none") return "none";
  if (a.key !== "likely" && a.key !== "possible") return "unknown";
  return f?.outcome === "free_care" ? "free" : f?.outcome === "discount" ? "discount" : "unknown";
}

/**
 * Runs the scan for a Fast Scan case and stores its answer (created or scanned → scanned; a re-run replaces the answer).
 * Order: the answers are saved; Medicaid or QMB answers 6g before any sheet is read, any row is written or any pay step
 * (plan §1.4); then the pay step's switch; then the cleared list and Waive at this moment; then the rules. With the
 * switch off, a 6a, 6b or 6c answer writes the case's `open` row, already used (A14). With it on, the case first claims a
 * scan of the switch's mode (the free one, else a paid one; none: "payment_needed" and nothing runs); a 6a, 6b or 6c
 * answer marks it used, and any other answer gives it back to the account (A5). Every end, non-answers included, is
 * recorded in the audit log with its reason, the hospital number and the sheet version, and nothing else (A15).
 */
export async function runScan(store: Store, c: Case, answers: ScanAnswers, deps: ScanDeps = {}): Promise<ScanResult> {
  if (c.eligibility?.basis !== "waive" || !c.hospitalCcn) return { ok: false, error: "not_a_scan_case" };
  const at = (deps.now ?? nowIso)();
  const ccn = c.hospitalCcn;
  const household: Household = { size: answers.householdSize, annualCents: answers.annualCents, state: answers.homeState, programs: answers.programs, insured: insuredOf(answers.insurance) };
  const base: Case = {
    ...c,
    income: { annualCents: answers.annualCents, householdSize: answers.householdSize, source: "typed", homeState: answers.homeState, insurance: answers.insurance, programs: answers.programs },
    balanceCents: answers.balanceCents ?? undefined,
  };

  let finding: Finding | null = null;
  let answer: Answer;
  let reason: string;
  let sheet: Sheet | null = null;
  let version: number | null = null;
  let claimed: Purchase | null = null;
  // payment_needed keeps the answers on a case that has none yet, or only a non-answer, so a payment can run the scan from them
  const keep = async () => {
    if (c.state === "created" || holdsNonAnswer(c)) await putLive(store, { ...base, updatedAt: at });
    return { ok: false as const, error: "payment_needed" as const };
  };

  if (answers.programs.includes("qmb") || answers.programs.includes("medicaid")) {
    // federal law answers first: no sheet, so the rules get an empty one and read only the programs
    finding = scan({ eligibility: {} }, household);
    answer = answerFor(finding);
    reason = finding.outcome;
  } else {
    if (!scansAreFree(deps.env)) {
      // a switch that cannot take a payment (no price, a test key on production, …) gives no free scan either
      const mode = paymentMode("fast_scan", deps.env, clearedOf(deps));
      if (!mode.on) return keep();
      const got = await claimScanFor(store.purchases, c.ownerId, c.id, mode.mode === "live", at);
      if (!got.ok) return keep();
      claimed = got.scan;
    }
    try {
      const gate = await sheetGate(ccn, waiveOf(deps), clearedOf(deps));
      if (!gate.ok) {
        answer = refusalAnswer(gate.reason);
        reason = gate.reason;
      } else {
        sheet = sheetOf(gate.sheet);
        if (!sheet) {
          // a sheet the rules cannot read is something Snap cannot use from Waive
          answer = refusalAnswer("waive_error");
          reason = "sheet_unreadable";
        } else {
          version = gate.sheet.version;
          finding = scan(sheet, household);
          answer = answerFor(finding, { insuredQuoteChecked: gate.insuredQuoteChecked });
          reason = finding.outcome;
        }
      }
    } catch (e) {
      // a failure in the middle of the run: the scan claimed for it goes back to the account (a used one stays used)
      if (claimed) await store.purchases.releaseScan(claimed.id, c.id).catch(() => false);
      throw e;
    }
  }

  const stored: StoredScan = { answer, reason, ccn, sheetVersion: version, at, finding, evidence: finding?.evidence ?? [], facts: factsOf(sheet) };
  const eligibility: Eligibility = {
    fplPercent: finding?.fplHundredths != null ? finding.fplHundredths / 100 : null,
    status: statusOf(finding, answer),
    discountPercent: answer.usesScan ? (finding?.discountPercent ?? null) : null,
    quote: finding?.evidence[0]?.quote ?? null,
    sourceUrl: null,
    hospitalCcn: ccn,
    basis: "waive",
    scan: stored,
  };

  // the answer is stored first, so a used row never exists without its answer
  const next: Case = { ...transition(base, "scanned", at), eligibility };
  let live: boolean;
  try {
    live = await putLive(store, next);
  } catch (e) {
    if (claimed) await store.purchases.releaseScan(claimed.id, c.id).catch(() => false);
    throw e;
  }
  // deleted while it ran: the answer is not kept, and the claimed scan goes back to the account
  if (!live) {
    if (claimed) await store.purchases.releaseScan(claimed.id, c.id).catch(() => false);
    return { ok: false, error: "not_a_scan_case" };
  }
  if (claimed) {
    // A5: an answer that uses nothing gives the claimed scan back; a used one stays used (both are no-ops on a re-run).
    // The answer is already stored: a failure here is logged and settled on the next visit (settleScan), never thrown.
    const scanId = claimed.id;
    try {
      const done = answer.usesScan ? await store.purchases.useScan(scanId, c.id, at) : await store.purchases.releaseScan(scanId, c.id);
      const row = done ? null : await store.purchases.get(scanId);
      if (row && row.caseId === c.id && !row.usedAt) console.error(`scan: scan ${scanId} left claimed and unused on case ${c.id}; the next visit settles it`);
    } catch (e) {
      console.error(`scan: scan ${scanId} not settled on case ${c.id}; the next visit settles it:`, (e as Error).message);
    }
  } else if (answer.usesScan) {
    // A14: free while charging is off. Written used and tied to this case, so no later claim can take it; a re-run on the
    // same case meets the one-scan-per-case rule and writes nothing more.
    await store.purchases.insertOnce({
      id: randomUUID(), accountId: c.ownerId, kind: "fast_scan", source: "open", livemode: false, status: "paid",
      intendedCaseId: c.id, caseId: c.id, amountCents: 0, hospitalCcn: ccn, sheetVersion: String(version), createdAt: at, paidAt: at, usedAt: at,
    });
  }

  if (c.state !== "scanned") await store.appendAudit(c.id, { at, actor: "system", role: "system", action: "state.changed", details: { from: c.state, to: "scanned" } });
  await store.appendAudit(c.id, { at, actor: "system", role: "system", action: "scan.answered", details: { answer: answer.key, reason, ccn, sheetVersion: version } });
  return { ok: true, c: next, stored };
}
