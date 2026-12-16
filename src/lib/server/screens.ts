import { notFound, redirect } from "next/navigation";
import { DELETE_SCAN_TEXT } from "@/lib/deleteScanText";
import { isScanCase, screenFor } from "@/lib/case/route";
import { WORKING_STATES, type CaseState } from "@/lib/case/state";
import { DELETE_TEXT, DELETED_TEXT, deliverResponse, demoClockFor } from "@/lib/caseFlow";
import { matchLines } from "@/lib/compare";
import { searchHospitals } from "@/lib/hospitals";
import { formatUsd } from "@/lib/money";
import { billIsBeingRead, lineMarks, paperworkReady, policyMatches } from "@/lib/motion";
import { buildSteps } from "@/lib/progress";
import { estimateOpportunity } from "@/lib/savings";
import { caseAccess, ownCases, requireViewer } from "@/lib/server/access";
import { NAME_MAX } from "@/lib/server/accounts";
import { DELETE_ACCOUNT_TEXT } from "@/lib/server/deleteAccount";
import { daysLeft, daysLeftText, firstName, hrefFor, shortDate } from "@/lib/server/cases";
import { fastScanOn, practiceCasesOn } from "@/lib/server/flags";
import { getServerStore } from "@/lib/server/store";
import { getPayments } from "@/lib/adapters/payments";
import type { Store } from "@/lib/adapters/store/types";
import { markPaid } from "@/lib/server/payments";
import { beforeRun, fastScanPagesOn, holdsNonAnswer, runScan, settleScan, whyCantCheck } from "@/lib/server/scan";
import { HOME } from "@/lib/home";
import { parseWalkHints, walkSuffix } from "@/lib/server/walk";
import { stateName } from "@/lib/states";
import { formatDate } from "@/lib/templates/facts";
import type { Case, Purchase } from "@/lib/types";

/**
 * What each caregiver screen shows, read once here for both the web page and the iPhone app's JSON (/api/v1). A loader
 * starts with caseAccess, and redirects (as the page always has) when the case belongs on another screen. Every value
 * is plain data: the page lays it out, the app decodes it.
 */

export type SearchParams = Record<string, string | string[] | undefined>;

export const INCOME_ERRORS: Record<string, string> = {
  income: "Enter the yearly income as a number, like 37,560.",
  household: "Enter how many people live in the home, from 1 to 20.",
  document: "We couldn't read an income figure from that document. Type the amount instead.",
};
/**
 * The questions screen's error lines, one per question (approved wording W30 to W35). The key also says which field the
 * line belongs to; "answers" (W35) has no field of its own, and any unknown key reads as it.
 */
export const QUESTION_ERRORS: Record<string, string> = {
  income: INCOME_ERRORS.income, // W30
  household: INCOME_ERRORS.household, // W31
  state: "Choose the patient’s home state.", // W32
  insurance: "Choose one answer.", // W33
  balance: "Enter the balance as a number, like 1,250, or leave it empty.", // W34
  answers: "Check your answers and try again.", // W35
};
const INCOME_ERROR_FALLBACK = "Something was missing. Check the fields and try again.";

/** /case/[id]: the one screen the case's state calls for. Always redirects. */
export async function caseScreen(id: string, sp: SearchParams): Promise<never> {
  const hints = parseWalkHints(sp);
  const { c } = await caseAccess(id, hints);
  redirect(hrefFor(c, hints));
}

/** Mock M02. */
export async function incomeScreen(id: string, sp: SearchParams) {
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const hints = parseWalkHints(sp);
  const { c } = await caseAccess(id, hints);
  if (c.state !== "created" || isScanCase(c)) redirect(hrefFor(c, hints));
  return {
    screen: "income" as const,
    id,
    code: c.code,
    firstName: firstName(c.patientName),
    // the demo fixture arrives prefilled so the video never types a number; a document fills it too
    income: c.income ? (c.income.annualCents / 100).toLocaleString("en-US") : c.fixtureKey === "main" ? "37,560" : "",
    household: String(c.income?.householdSize ?? 1),
    error: error ? (INCOME_ERRORS[error] ?? INCOME_ERROR_FALLBACK) : null,
  };
}

const dueOf = (c: Case) =>
  c.dueDate && c.balanceCents != null ? { balanceCents: c.balanceCents, dueShort: shortDate(c.dueDate), daysLeftText: daysLeftText(daysLeft(c.dueDate)) } : null;

/** Mock M03 with E02 / E04 / E05 by state. `next` is set when the case has moved on to another screen. */
export async function workingScreen(id: string, sp: SearchParams) {
  const error = typeof sp.error === "string" ? sp.error : null;
  const hints = parseWalkHints(sp);
  const q = walkSuffix(id, hints);
  const { store, c } = await caseAccess(id, hints);
  const steps = c.steps.length ? c.steps : buildSteps(c.state);
  const variant: "needs_notice" | "connector_unavailable" | "needs_review" | "working" =
    c.state === "needs_notice" || c.state === "connector_unavailable" || c.state === "needs_review" ? c.state : "working";
  const review =
    variant === "needs_review"
      ? (await store.findingsFor(id))
          .filter((f) => f.requiresReview && !f.staffStatus)
          .map((f) => ({
            id: f.id,
            explanation: f.explanation,
            evidence: f.evidence.map((e) => ({ quote: e.quote, source: `Document page ${e.page}${e.line != null ? `, line ${e.line}` : ""}` })),
          }))
      : [];
  return {
    screen: "working" as const,
    id,
    code: c.code,
    state: c.state,
    variant,
    steps,
    current: steps.find((s) => s.status === "active" || s.status === "needs_you") ?? null,
    next: screenFor(c.state) === "/working" ? null : hrefFor(c, hints),
    poll: WORKING_STATES.includes(c.state),
    readingBill: billIsBeingRead({ kind: "case", state: c.state }),
    hospitalName: c.hospitalName,
    balanceCents: c.balanceCents ?? null,
    due: dueOf(c),
    error,
    review,
    // Find Your Case: /case/<id> would only reload this screen. The name stays for iPhone builds that read it.
    caseHref: "/resume",
    resultHref: c.state === "ready_to_send" ? `/case/${id}/result${q}` : null,
  };
}

/** Mock M04 (a discrepancy) and E03 (the bill matches the notice). */
export async function resultScreen(id: string, sp: SearchParams) {
  const hints = parseWalkHints(sp);
  const { store, c } = await caseAccess(id, hints);
  if (c.state !== "ready_to_send") redirect(hrefFor(c, hints));

  const [docs, findings, actions] = await Promise.all([store.documentsFor(id), store.findingsFor(id), store.actionsFor(id)]);
  const bill = docs.find((d) => d.kind === "bill");
  const msn = docs.find((d) => d.kind === "msn");
  const flagged = findings.find((f) => f.kind === "line_not_patient_responsibility");
  const billLine = flagged ? bill?.billLines?.find((l) => l.n === flagged.evidence[0]?.line) : undefined;
  const msnLine = flagged ? msn?.msnLines?.find((l) => l.n === flagged.evidence[1]?.line) : undefined;
  const gap = findings.filter((f) => f.kind === "patient_owes_exceeds_notice" && !f.requiresReview).reduce((a, f) => a + (f.amountCents ?? 0), 0);
  const estimate = estimateOpportunity(findings, c.eligibility ?? null, c.balanceCents ?? 0);
  const e = c.eligibility;
  const reduction = estimate.cents - gap;
  const corrected = Math.max(0, (c.balanceCents ?? 0) - gap);
  // a discount of the whole balance reads "$226.00 off", not "$226.00 off $226.00"
  const off = reduction === corrected ? `${formatUsd(reduction)} off` : `${formatUsd(reduction)} off ${formatUsd(corrected)}`;
  const estimateNote = [gap > 0 ? `${formatUsd(gap)} removed` : "", reduction > 0 ? off : ""].filter(Boolean).join(" + ");

  const discrepancy =
    gap > 0 && billLine && msnLine
      ? {
          bill: {
            line: `Bill line ${billLine.n}, ${billLine.description}`,
            amountCents: billLine.chargeCents,
            source: `Bill, page ${billLine.source.page}, line ${billLine.n} (${billLine.code})${bill?.billTotals ? `, statement ${shortDate(bill.billTotals.statementDate)}` : ""}`,
          },
          msn: {
            line: `Medicare line ${msnLine.n}, you may be billed`,
            amountCents: msnLine.youMayBeBilledCents,
            source: `Medicare notice, line ${msnLine.n} (${msnLine.code})${msnLine.note ? `: ‘${msnLine.note}’` : ""}`,
          },
        }
      : null;

  const lines = bill?.billLines ?? [];
  const matches = discrepancy ? [] : matchLines(lines, msn?.msnLines ?? []).filter((m) => m.bill && m.msn);
  const noDiscrepancy = discrepancy
    ? null
    : {
        matched: matches.length,
        lines: lines.length,
        matches: matches.map((m) => ({
          n: m.bill!.n,
          line: `Line ${m.bill!.n}: ${m.bill!.description} (${m.bill!.code})`,
          billedCents: m.msn!.billedCents,
          approvedCents: m.msn!.approvedCents,
          shareCents: m.msn!.youMayBeBilledCents,
        })),
        totals: bill?.billTotals && msn?.msnTotals ? { maxYouMayBeBilledCents: msn.msnTotals.maxYouMayBeBilledCents, patientOwesCents: bill.billTotals.patientOwesCents } : null,
      };

  return {
    screen: "result" as const,
    id,
    code: c.code,
    hints,
    firstName: firstName(c.patientName),
    hospitalName: c.hospitalName,
    eligibility: e ? { status: e.status, discountPercent: e.discountPercent ?? null } : null,
    gapCents: gap,
    discrepancy,
    noDiscrepancy,
    estimate: estimate.cents > 0 ? { cents: estimate.cents, note: `Estimated. ${c.hospitalName} decides. ${estimateNote}.` } : null,
    marks: lineMarks(Boolean(flagged), policyMatches(e)),
    ready: paperworkReady(c.state, actions.length),
    letters: actions.map((a) => ({ id: a.id, title: a.title, draft: a.draft })),
    /** "You may still qualify…" shows only when there is a help-program letter to prepare. */
    helpProgramLetter: actions.some((a) => a.kind === "assistance_application"),
    dueShort: c.dueDate ? shortDate(c.dueDate) : null,
  };
}

/** Mock M05. Delivering the hospital's simulated reply when it is due is a write, so only a viewer who may change the case triggers it. */
export async function doneScreen(id: string, sp: SearchParams) {
  const hints = parseWalkHints(sp);
  const { store, c: before, canWrite } = await caseAccess(id, hints);
  const delivered = canWrite ? await deliverResponse(store, id, (await demoClockFor(store)).now()) : null;
  const letter = delivered ?? (await store.responses.list({ caseId: id }))[0] ?? null;
  const c = letter ? ((await store.cases.get(id)) ?? before) : before;
  // once the reply exists, every link carries "responded" so a cold instance rebuilds the case with it
  const linkHints = c.state === "responded" ? { ...hints, sent: true, responded: true } : hints;
  if (c.state !== "sent" && c.state !== "responded") redirect(hrefFor(c, linkHints));
  const q = walkSuffix(id, linkHints);

  const [actions, findings] = await Promise.all([store.actionsFor(id), store.findingsFor(id)]);
  const estimate = estimateOpportunity(findings, c.eligibility ?? null, c.balanceCents ?? 0);
  const answered = Boolean(c.state === "responded" && letter);
  return {
    screen: "done" as const,
    id,
    code: c.code,
    answered,
    hospitalName: c.hospitalName,
    sent: actions.filter((a) => a.sentAt).map((a) => ({ id: a.id, title: a.title, summary: `Sent ${formatDate(a.sentAt!.slice(0, 10))}` })),
    letterReceived: answered && letter ? formatDate(letter.receivedAt.slice(0, 10)) : null,
    estimate: estimate.cents > 0 ? { cents: estimate.cents, note: estimate.parts.map((p) => formatUsd(p.cents)).join(" + ") } : null,
    dueShort: !answered && c.dueDate ? shortDate(c.dueDate) : null,
    resolvedHref: `/case/${id}/resolved${q}`,
    caseHref: "/resume",
  };
}

/** Mock M06: the hospital's (simulated) letter, the three money labels that never merge, and the delete control. */
export async function resolvedScreen(id: string, sp: SearchParams) {
  const hints = parseWalkHints(sp);
  const { store, c, canWrite } = await caseAccess(id, hints);
  if (c.state !== "responded" && c.state !== "resolved" && c.state !== "closed") redirect(hrefFor(c, hints));

  const letter = (await store.responses.list({ caseId: id }))[0];
  const res = await store.resolutions.get(id);
  const confirmed = res?.basisDocumentId && res.confirmedAdjustmentCents != null ? res : null;
  const balanceLine = letter?.text.split("\n\n").find((p) => p.startsWith("The new balance is")) ?? "";
  const deleted = Boolean(c.deletedAt);
  return {
    screen: "resolved" as const,
    id,
    code: c.code,
    hints,
    title: letter ? `${c.hospitalName} Fixed the Bill` : "Case Closed",
    deleted,
    deletedText: DELETED_TEXT,
    deleteText: DELETE_TEXT,
    canDelete: !deleted && canWrite,
    hospitalName: c.hospitalName,
    letter: letter
      ? { firstName: firstName(c.patientName), newBalanceCents: letter.newBalanceCents, line: `‘${balanceLine}’`, source: `${c.hospitalName} letter, ${shortDate(letter.receivedAt)}` }
      : null,
    money:
      res && !deleted
        ? {
            estimatedCents: res.estimatedOpportunityCents,
            confirmed: confirmed
              ? { cents: confirmed.confirmedAdjustmentCents!, label: `Confirmed ${confirmed.recordedAt ? shortDate(confirmed.recordedAt) : ""}`.trim(), badge: `Confirmed by ${c.hospitalName}` }
              : null,
            actualCents: confirmed?.actualSavingsCents ?? null,
          }
        : null,
  };
}

/** Fast Scan's loaders answer as if they did not exist while FAST_SCAN is off. */
function fastScanOrNotFound(): void {
  if (!fastScanOn()) notFound();
}

/** Mock 2, the hospital picker: the hospital file searched by name or city (`q`). Signed out: sign-in. */
export async function pickerScreen(sp: SearchParams = {}) {
  fastScanOrNotFound();
  await requireViewer("/scan"); // Home's W28 entry, signed out: sign in and come back to the picker
  const query = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  return { screen: "picker" as const, query, hospitals: searchHospitals(query) };
}

/** The Fast Scans the account bought for this case, oldest first (one case can hold a web and an app checkout). */
/**
 * The scans bought for this case: Stripe's (the web), and Apple's (the iPhone app) once Apple's transaction is recorded.
 * An Apple row still pending is a purchase started and not (yet) paid: no payment page to wait for, so it is not listed.
 */
async function scanPurchasesFor(store: Store, c: Case): Promise<Purchase[]> {
  const bought = (p: Purchase) => p.source === "stripe" || (p.source === "apple" && p.status !== "pending");
  return (await store.purchases.forAccount(c.ownerId)).filter((p) => p.kind === "fast_scan" && bought(p) && p.intendedCaseId === c.id);
}

/** The one that counts: a paid scan still free for this case (unclaimed, or claimed by it), else the newest. */
const scanPurchaseOf = (rows: Purchase[], c: Case): Purchase | null => rows.find((p) => p.status === "paid" && (!p.caseId || p.caseId === c.id)) ?? rows.at(-1) ?? null;

/**
 * A paid scan bought for this case that has not run on it: unclaimed and unused, and the case has no answer yet, or only
 * a non-answer stored before the payment (that non-answer gave its scan back, so the case was paid for again).
 */
// times compared parsed: the database answers its own timestamp form. Strictly before: a run in the payment's own
// millisecond is the paid run, never one to run again.
// An Apple Sandbox scan is tied to its case when it is paid (applePay.ts), so "not run" is: tied to no case, or to this one, and unused.
const paidScanWaits = (c: Case, p: Purchase | null) =>
  p?.status === "paid" && (!p.caseId || p.caseId === c.id) && !p.usedAt && (c.state === "created" || (holdsNonAnswer(c) && Date.parse(c.eligibility!.scan!.at) < Date.parse(p.paidAt ?? "")));

/** A paid scan bought for the case and never run (the person paid and did not come back): its pay screen runs it. */
async function toPaidScan(store: Store, c: Case): Promise<void> {
  if (paidScanWaits(c, scanPurchaseOf(await scanPurchasesFor(store, c), c))) redirect(`/case/${c.id}/pay`);
}

/** Whether the case keeps a bill photo: which words "Delete this scan" uses (DELETE_SCAN_TEXT). */
const keepsPhoto = async (store: Store, id: string) => (await store.documentsFor(id)).some((d) => d.kind === "bill" && !!d.storagePath);

/**
 * Mock 3, the questions. Open while the case has no answer, and again from an answer ("Change my answers"). `before` is
 * the key of the "before running" form the next scan shows (scan.ts beforeRun); the iPhone app's 4a reads it here, and
 * its 4b asks for `cant` (sp.cant=1).
 */
export async function questionsScreen(id: string, sp: SearchParams) {
  fastScanOrNotFound();
  const { store, c, canWrite } = await caseAccess(id);
  if (!isScanCase(c)) notFound();
  if (c.state !== "created" && c.state !== "scanned") redirect(hrefFor(c));
  if (canWrite) await toPaidScan(store, c);
  const error = typeof sp.error === "string" ? sp.error : null;
  const i = c.income;
  const before = await beforeRun(store, c);
  return {
    screen: "questions" as const,
    id,
    code: c.code,
    hospitalName: c.hospitalName,
    household: String(i?.householdSize ?? 1),
    income: i ? (i.annualCents / 100).toLocaleString("en-US") : "",
    homeState: i?.homeState ?? null,
    insurance: i?.insurance ?? null,
    programs: i?.programs ?? [],
    balance: c.balanceCents != null ? (c.balanceCents / 100).toLocaleString("en-US") : "",
    photo: await keepsPhoto(store, id),
    // the key names the field the line belongs to; an unknown key is "answers" (W35)
    errorKey: error ? (error in QUESTION_ERRORS ? error : "answers") : null,
    error: error ? (QUESTION_ERRORS[error] ?? QUESTION_ERRORS.answers) : null,
    before,
    // the iPhone app's 4b asks (cant=1): the picker's answer when the hospital cannot be checked now, as the web's /ready
    // shows (readyScreen). Read only when asked and only for 4b, never stored; others pay for no Waive read.
    ...(sp.cant === "1" ? { cant: before === "pay" && c.hospitalCcn ? await whyCantCheck(c.hospitalCcn) : null } : {}),
  };
}

/**
 * Mock 4a in its free form, or 4b (web only): the answers kept by "Continue", ready to run. The form carries them back to the
 * scan, which checks them again. A case with no kept answers goes back to its questions.
 */
export async function readyScreen(id: string) {
  fastScanOrNotFound();
  const { store, c, canWrite } = await caseAccess(id);
  if (!isScanCase(c)) notFound();
  const i = c.income;
  if ((c.state !== "created" && c.state !== "scanned") || !i?.homeState || !i.insurance) redirect(`/case/${id}/questions`);
  if (canWrite) await toPaidScan(store, c);
  const before = await beforeRun(store, c);
  // a refunded or disputed scan allows no re-run (plan §2.2): the stored answer stays where it is
  if (before === "no_rerun") redirect(`/case/${id}/scan`);
  // 4b only: a hospital Snap cannot check now shows the picker's answer (6f, W19, W18) in 4b's place, before any payment.
  // Read, never stored: the case, its answers and the ledger stay as they are, and the next visit asks again.
  const cant = before === "pay" && c.hospitalCcn ? await whyCantCheck(c.hospitalCcn) : null;
  return {
    screen: "ready" as const,
    id,
    code: c.code,
    hospitalName: c.hospitalName,
    before,
    cant,
    photo: await keepsPhoto(store, id),
    answers: {
      income: String(i.annualCents / 100),
      household: String(i.householdSize),
      state: i.homeState,
      insurance: i.insurance,
      programs: i.programs?.length ? i.programs : ["none"],
      balance: c.balanceCents != null ? String(c.balanceCents / 100) : "",
    },
  };
}

/**
 * Mocks 6a to 6g: the stored answer by key (src/lib/fastScan/answer.ts), with the blanks its lines name. No text: the
 * screen holds the approved lines. Percents are in hundredths (23534 is 235.34%).
 */
export async function scanScreen(id: string) {
  fastScanOrNotFound();
  const { store, c, canWrite } = await caseAccess(id);
  if (!isScanCase(c)) notFound();
  const stored = c.eligibility?.scan;
  if (c.state !== "scanned" || !stored) redirect(hrefFor(c));
  // a scan the run left claimed and unused (the database failed after the answer was stored) is settled here
  if (canWrite) await settleScan(store, c);
  const f = stored.finding;
  return {
    screen: "scan" as const,
    id,
    code: c.code,
    hospitalName: c.hospitalName,
    answer: stored.answer,
    photo: await keepsPhoto(store, id),
    blanks: {
      incomeCents: c.income?.annualCents ?? null,
      people: c.income?.householdSize ?? null,
      homeState: c.income?.homeState ? stateName(c.income.homeState) : null,
      pct: f?.fplHundredths ?? null,
      discountPercent: f?.discountPercent ?? null,
      condition: f?.bandCondition ?? null,
      levelPassed: f?.levelPassed ?? null,
      upperLimit: f?.upperLimit ?? null,
      namedBand: f?.termsBand ? { min: f.termsBand.min_fpl_exclusive, max: f.termsBand.max_fpl_inclusive, terms: f.termsBand.terms } : null,
      gapBelow: f?.gapBelow ?? null,
      gapAbove: f?.gapAbove ?? null,
      ...stored.facts,
    },
    evidence: stored.evidence,
    sheetVersion: stored.sheetVersion,
  };
}

/**
 * The one line a case tile says about where the case stands, by state (approved 2026-12-11, spot 6). A case still on
 * the income step (`created`) has no approved line, so it shows none; nor does a Fast Scan case.
 */
export function tileStatus(c: Pick<Case, "state" | "hospitalName">): string | null {
  const lines: Record<CaseState, string | null> = {
    created: null,
    reading: "We’re on it",
    comparing: "We’re on it",
    checking_assistance: "We’re on it",
    drafting: "We’re on it",
    unreadable: "We couldn’t read that photo",
    needs_notice: "We need Medicare’s notice",
    connector_unavailable: "Medicare isn’t responding right now",
    needs_review: "Waiting for a billing specialist",
    ready_to_send: "Ready for you",
    sent: "You will hear back in 2 to 4 weeks",
    responded: `${c.hospitalName} answered`,
    resolved: "Case closed",
    closed: "Case closed",
    // Fast Scan: no approved tile line yet
    scanned: null,
    review_ready: null,
  };
  return lines[c.state];
}

/** One case as a tile: the code, the patient's first name, the amount and due date when known, its status line and its current screen. */
export function caseTile(c: Case) {
  return {
    code: c.code,
    status: tileStatus(c),
    firstName: c.patientName ? firstName(c.patientName) : null,
    balanceCents: c.balanceCents ?? null,
    dueShort: c.dueDate ? shortDate(c.dueDate) : null,
    href: hrefFor(c),
  };
}
export type CaseTileData = ReturnType<typeof caseTile>;

/**
 * Where a new case starts, by Home's rule: Fast Scan's picker (W28) when its pages are on, else the practice flow's
 * /snap while PRACTICE_CASES is on, else nowhere (null: the screen shows no button).
 */
export function startEntry(): { href: string; label: string } | null {
  if (fastScanPagesOn()) return { href: "/scan", label: HOME.entry };
  return practiceCasesOn() ? { href: "/snap", label: "Snap a bill" } : null;
}

/** Account: the signed-in account's newest case, and where a new one starts. Signed out: sign-in (the API answers 401). */
export async function accountScreen() {
  const viewer = await requireViewer("/account");
  const [latest] = await ownCases(await getServerStore(), viewer);
  return { screen: "account" as const, latest: latest ? caseTile(latest) : null, start: startEntry() };
}

export const PROFILE_MESSAGES: Record<string, string> = {
  saved: "Saved.",
  too_long: `Your name is too long. Use ${NAME_MAX} characters or fewer.`,
  failed: "Your name could not be saved. Try again.",
  delete_failed: "Your account was not deleted. Try again.",
  // "Delete this scan" lands here (DELETE_SCAN_TEXT.deleted)
  scan_deleted: DELETE_SCAN_TEXT.deleted,
};

/**
 * The Profile section of Account: the email of the verified session (never the stored row's) and the saved name. A
 * failed read (for example, no accounts table yet) shows the email and an empty name, so Account still opens.
 */
export async function profileScreen(sp: SearchParams = {}) {
  const viewer = await requireViewer("/account");
  let name: string | null = null;
  try {
    name = (await (await getServerStore()).accounts.get(viewer.id))?.name ?? null;
  } catch {
    console.error("profile read skipped: the accounts read failed");
  }
  const key = typeof sp.profile === "string" ? sp.profile : "";
  return { screen: "profile" as const, email: viewer.email ?? "", name, message: PROFILE_MESSAGES[key] ?? null, deleteText: DELETE_ACCOUNT_TEXT };
}

/** Find Your Case: the signed-in account's own cases, newest first. Signed out: sign-in (the API answers 401). */
export async function resumeScreen(sp: SearchParams = {}) {
  const viewer = await requireViewer("/resume");
  const cases = await ownCases(await getServerStore(), viewer);
  return { screen: "resume" as const, notFound: sp.notfound != null, cases: cases.map(caseTile), start: startEntry() };
}

/**
 * The payment return of a Fast Scan, by case (the payments mocks' 5a, 5b and 5c), for the web (after /pay/return) and
 * the iPhone app (after the server recorded its Apple transaction). Owner only. For each pending scan bought for the case, Stripe's
 * own record is read and the webhook's mark-paid move runs (whichever comes first wins); then the one that counts is a
 * paid one still free for the case, else the newest:
 * - pending: Stripe done but a payment not confirmed yet, or Stripe unreadable: "5c", and the page asks again by itself.
 *   Stripe's page left without paying (the session still open) or expired: "5b", nothing was charged;
 * - paid: "5a". A case with no answer yet runs its scan now from the answers it keeps, once (a case already answered
 *   runs nothing), and `next` is its answer;
 * - nothing bought, refunded or disputed: the case's own screen.
 */
export async function payScreen(id: string) {
  fastScanOrNotFound();
  const { store, c } = await caseAccess(id, {}, { write: true });
  if (!isScanCase(c)) notFound();
  let rows = await scanPurchasesFor(store, c);
  // a payment Stripe finished that is not confirmed yet, or a Stripe that cannot be read: keep asking (5c), never "nothing was charged"
  let confirming = false;
  for (const r of rows) {
    if (r.status !== "pending" || !r.stripeCheckoutSessionId) continue;
    try {
      const view = await getPayments().getSession(r.stripeCheckoutSessionId);
      if (view && view.purchaseId === r.id) {
        await markPaid(store.purchases, view, new Date().toISOString());
        if (view.status === "complete") confirming = true;
      }
    } catch (e) {
      console.error("pay screen: Stripe session not read:", (e as Error).message);
      confirming = true;
    }
  }
  rows = await scanPurchasesFor(store, c);
  const p = scanPurchaseOf(rows, c);
  if (!p) redirect(hrefFor(c));
  const base = { screen: "pay" as const, id, code: c.code, hospitalName: c.hospitalName, kind: "fast_scan" as const, amountCents: p.amountCents ?? null };
  if (p.status === "pending" || (p.status === "expired" && confirming)) return { ...base, step: confirming ? ("5c" as const) : ("5b" as const), next: null };
  if (p.status === "expired") return { ...base, step: "5b" as const, next: null };
  if (p.status !== "paid") redirect(hrefFor(c));
  let now = c;
  const i = c.income;
  if (c.state === "created" || paidScanWaits(c, p)) {
    if (!i?.homeState || !i.insurance) redirect(`/case/${id}/questions`);
    const answers = { householdSize: i.householdSize, annualCents: i.annualCents, homeState: i.homeState, insurance: i.insurance, programs: i.programs ?? [], balanceCents: c.balanceCents ?? null };
    const r = await runScan(store, c, answers);
    // payment_needed: the paid scan went to another case at the same moment; the case's own screen says what is next
    if (!r.ok) redirect(hrefFor(c));
    now = r.c;
  }
  return { ...base, step: "5a" as const, next: now.state === "scanned" ? `/case/${id}/scan` : hrefFor(now) };
}
