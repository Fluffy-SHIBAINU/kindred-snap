import type { NextRequest } from "next/server";
import { addIncomeDocument, setIncomeAndStart } from "@/app/(caregiver)/case/[id]/income/actions";
import { deleteCaseAction } from "@/app/(caregiver)/case/[id]/resolved/actions";
import { approveAndSendAction, closeCaseAction } from "@/app/(caregiver)/case/[id]/result/actions";
import { addNoticeAndResume, retryMedicare } from "@/app/(caregiver)/case/[id]/working/actions";
import { answerQuestions } from "@/app/(caregiver)/scan/actions";
import { formOf, json, MAX_BODY_BYTES, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { fastScanOn, practiceCasesOn } from "@/lib/server/flags";
import { caseScreen, doneScreen, incomeScreen, payScreen, questionsScreen, resolvedScreen, resultScreen, scanScreen, workingScreen, type SearchParams } from "@/lib/server/screens";
import { parseWalkHints } from "@/lib/server/walk";

/** income and notice run the whole investigation inside the request, as their pages do. */
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string; name: string }> };

const searchOf = (request: NextRequest): SearchParams => Object.fromEntries(request.nextUrl.searchParams);

/** GET /api/v1/cases/<id>/<screen>: the screen's loader, the same one its page renders. Each starts with caseAccess. */
const SCREENS: Record<string, (id: string, sp: SearchParams) => Promise<unknown>> = {
  case: caseScreen,
  income: incomeScreen,
  working: workingScreen,
  result: resultScreen,
  done: doneScreen,
  resolved: resolvedScreen,
  questions: questionsScreen,
  scan: scanScreen,
  // the payment return of a Fast Scan (5a, 5b, 5c). A new name: an older app build that meets it goes Home (A11)
  pay: payScreen,
};

/** POST /api/v1/cases/<id>/<action>: the web's own server action. Each starts with caseAccess(…, { write: true }). */
const ACTIONS: Record<string, (id: string, form: FormData, sp: SearchParams) => Promise<unknown>> = {
  income: (id, form) => setIncomeAndStart(withCase(form, id)),
  "income-document": (id, form) => addIncomeDocument(withCase(form, id)),
  notice: (id, form) => addNoticeAndResume(withCase(form, id)),
  retry: (id, form) => retryMedicare(withCase(form, id)),
  send: (id, _form, sp) => approveAndSendAction(id, parseWalkHints(sp)),
  close: (id) => closeCaseAction(id),
  // a practice case, or a Fast Scan ("Delete this scan"); a scan not deleted answers 500 and the next try finishes it
  delete: async (id) => {
    const r = await deleteCaseAction(id);
    return r ? json(r, 500) : undefined;
  },
  // Fast Scan: the questions, then the scan. Answers 409 payment_needed when the case has no scan to run on (PR 5).
  scan: async (id, form) => {
    const r = await answerQuestions(withCase(form, id));
    return r ? json(r, 409) : undefined;
  },
};

/** Fast Scan's names: with FAST_SCAN off they answer 404, as an unknown name does. */
const FAST_SCAN_NAMES = new Set(["questions", "scan", "pay"]);
/** The practice flow's names (bill to letters): with PRACTICE_CASES off they answer 404 too. "case" is shared; caseAccess decides it. */
const PRACTICE_NAMES = new Set(["income", "income-document", "working", "result", "done", "resolved", "notice", "retry", "send", "close"]);
/** Shared by both flows: open while either is; caseAccess then refuses a practice case while PRACTICE_CASES is off. */
const SHARED_NAMES = new Set(["delete"]);
const offered = (name: string) =>
  SHARED_NAMES.has(name) ? fastScanOn() || practiceCasesOn() : FAST_SCAN_NAMES.has(name) ? fastScanOn() : !PRACTICE_NAMES.has(name) || practiceCasesOn();

/** The case named in the path, never one a form field names. */
function withCase(form: FormData, id: string): FormData {
  form.set("caseId", id);
  return form;
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const unauthenticated = await signedOut();
  if (unauthenticated) return unauthenticated;
  const { id, name } = await params;
  const screen = Object.hasOwn(SCREENS, name) && offered(name) ? SCREENS[name] : undefined;
  if (!screen) return json({ error: "not_found" }, 404);
  return respond(() => screen(id, searchOf(request)));
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const { id, name } = await params;
  const action = Object.hasOwn(ACTIONS, name) && offered(name) ? ACTIONS[name] : undefined;
  if (!action) return json({ error: "not_found" }, 404);
  const form = (await formOf(request)) ?? new FormData();
  const doc = form.get("document");
  if (doc instanceof File && doc.size > MAX_BODY_BYTES) return json({ error: "too_large" }, 413);
  return respond(() => action(id, form, searchOf(request)));
}
