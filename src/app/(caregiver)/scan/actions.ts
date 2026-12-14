"use server";

import { notFound, redirect } from "next/navigation";
import { isScanCase } from "@/lib/case/route";
import { caseAccess, requireViewer } from "@/lib/server/access";
import { refreshBack } from "@/lib/server/cases";
import { fastScanOn } from "@/lib/server/flags";
import { fastScanPagesOn, readAnswers, runScan, startScan } from "@/lib/server/scan";
import { QUESTION_ERRORS } from "@/lib/server/screens";
import { getServerStore } from "@/lib/server/store";

/**
 * Fast Scan's two writes, for the web and the iPhone app (/api/v1/scan and /api/v1/cases/<id>/scan). With FAST_SCAN off
 * both answer as if they did not exist. Sign-in first; a case is its owner's alone (caseAccess with write), and a case
 * code alone opens nothing.
 */

/** The picker's choice (form: ccn). A usable hospital: a new case, then its questions. Otherwise 6f's answer, and no case. */
export async function startScanAction(formData: FormData) {
  if (!fastScanOn()) notFound();
  const viewer = await requireViewer("/");
  const r = await startScan(await getServerStore(), viewer.id, String(formData.get("ccn") ?? ""));
  if (r.ok) {
    refreshBack();
    redirect(`/case/${r.caseId}/questions`);
  }
  if (!r.hospital) notFound();
  return { screen: "scan" as const, hospitalName: r.hospital.name, answer: r.answer };
}

/** The questions (3 Questions), then the scan, then the answer screen. Bad income or household size re-shows the questions with the approved line. */
export async function answerQuestions(formData: FormData): Promise<{ error: "payment_needed" } | void> {
  if (!fastScanOn()) notFound();
  const id = String(formData.get("caseId") ?? "");
  const { store, c } = await caseAccess(id, {}, { write: true });
  if (!isScanCase(c)) notFound();
  if (c.state !== "created" && c.state !== "scanned") {
    refreshBack();
    redirect(`/case/${id}`);
  }
  const read = readAnswers(formData);
  if (!read.ok) redirect(`/case/${id}/questions?error=${read.error}`);
  const r = await runScan(store, c, read.answers);
  // with PAYMENTS_SCAN on and no scan for this case (the free one used, none paid for), nothing runs: the pay step is PR 6
  if (!r.ok) {
    if (r.error === "not_a_scan_case") notFound();
    return { error: r.error };
  }
  refreshBack();
  redirect(`/case/${id}/scan`);
}

/** A rejected questions form: its line, and what the person typed, sent back to their own page only (never stored, never in the URL). */
export type QuestionsState = {
  /** Counts rejections, so the form remounts: the values refill and the field in error takes focus again. */
  n: number;
  errorKey: string;
  error: string;
  values: { household: string; income: string; state: string; insurance: string; programs: string[]; balance: string };
} | null;

/**
 * The web's questions (3 Questions), "Continue": the answers are checked and kept on the case, which stays where it is,
 * and the person sees 4a before anything runs. Medicaid or QMB needs no sheet and no pay step (plan §1.4), so it answers
 * 6g at once. A wrong answer stores nothing and returns its line (W30 to W35) with what was typed.
 */
export async function saveAnswers(prev: QuestionsState, formData: FormData): Promise<QuestionsState> {
  if (!fastScanPagesOn()) notFound();
  const id = String(formData.get("caseId") ?? "");
  const { store, c } = await caseAccess(id, {}, { write: true });
  if (!isScanCase(c)) notFound();
  if (c.state !== "created" && c.state !== "scanned") {
    refreshBack();
    redirect(`/case/${id}`);
  }
  const read = readAnswers(formData);
  if (!read.ok) {
    const text = (k: string) => String(formData.get(k) ?? "").slice(0, 100);
    return {
      n: (prev?.n ?? 0) + 1,
      errorKey: read.error,
      error: QUESTION_ERRORS[read.error] ?? QUESTION_ERRORS.answers,
      values: { household: text("household"), income: text("income"), state: text("state"), insurance: text("insurance"), programs: formData.getAll("program").map(String).slice(0, 10), balance: text("balance") },
    };
  }
  const a = read.answers;
  if (a.programs.includes("medicaid") || a.programs.includes("qmb")) {
    const r = await runScan(store, c, a);
    if (!r.ok) notFound();
    refreshBack();
    redirect(`/case/${id}/scan`);
  }
  const at = new Date().toISOString();
  await store.cases.put({
    ...c,
    income: { annualCents: a.annualCents, householdSize: a.householdSize, source: "typed", homeState: a.homeState, insurance: a.insurance, programs: a.programs },
    balanceCents: a.balanceCents ?? undefined,
    updatedAt: at,
  });
  refreshBack();
  redirect(`/case/${id}/ready`);
}

/**
 * 4a's "Run Fast Scan" on the web: the scan from the answers the page carries (answerQuestions checks them again). 4a
 * shows only when the case has a scan to run on; should it not (payment_needed), nothing ran and 4a shows again.
 */
export async function runFromReady(formData: FormData): Promise<void> {
  if (!fastScanPagesOn()) notFound();
  const id = String(formData.get("caseId") ?? "");
  await caseAccess(id, {}, { write: true });
  // payment_needed (the free scan went to another case meanwhile): 4a again, which now shows the form that applies
  if (await answerQuestions(formData)) redirect(`/case/${id}/ready`);
}
