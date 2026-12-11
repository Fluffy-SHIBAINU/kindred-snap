import type { NextRequest } from "next/server";
import { addIncomeDocument, setIncomeAndStart } from "@/app/(caregiver)/case/[id]/income/actions";
import { deleteCaseAction } from "@/app/(caregiver)/case/[id]/resolved/actions";
import { approveAndSendAction, closeCaseAction } from "@/app/(caregiver)/case/[id]/result/actions";
import { addNoticeAndResume, retryMedicare } from "@/app/(caregiver)/case/[id]/working/actions";
import { formOf, json, MAX_BODY_BYTES, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { caseScreen, doneScreen, incomeScreen, resolvedScreen, resultScreen, workingScreen, type SearchParams } from "@/lib/server/screens";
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
};

/** POST /api/v1/cases/<id>/<action>: the web's own server action. Each starts with caseAccess(…, { write: true }). */
const ACTIONS: Record<string, (id: string, form: FormData, sp: SearchParams) => Promise<void>> = {
  income: (id, form) => setIncomeAndStart(withCase(form, id)),
  "income-document": (id, form) => addIncomeDocument(withCase(form, id)),
  notice: (id, form) => addNoticeAndResume(withCase(form, id)),
  retry: (id, form) => retryMedicare(withCase(form, id)),
  send: (id, _form, sp) => approveAndSendAction(id, parseWalkHints(sp)),
  close: (id) => closeCaseAction(id),
  delete: (id) => deleteCaseAction(id),
};

/** The case named in the path, never one a form field names. */
function withCase(form: FormData, id: string): FormData {
  form.set("caseId", id);
  return form;
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const unauthenticated = await signedOut();
  if (unauthenticated) return unauthenticated;
  const { id, name } = await params;
  const screen = Object.hasOwn(SCREENS, name) ? SCREENS[name] : undefined;
  if (!screen) return json({ error: "not_found" }, 404);
  return respond(() => screen(id, searchOf(request)));
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const { id, name } = await params;
  const action = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : undefined;
  if (!action) return json({ error: "not_found" }, 404);
  const form = (await formOf(request)) ?? new FormData();
  const doc = form.get("document");
  if (doc instanceof File && doc.size > MAX_BODY_BYTES) return json({ error: "too_large" }, 413);
  return respond(() => action(id, form, searchOf(request)));
}
