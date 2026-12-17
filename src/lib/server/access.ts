import { notFound, redirect } from "next/navigation";
import type { Store } from "@/lib/adapters/store/types";
import { isScanCase } from "@/lib/case/route";
import { DEMO_CASE_ID } from "@/lib/caseFlow";
import type { Actor, Case } from "@/lib/types";
import { currentRole } from "./auth";
import { canReadCase, canStaff, type Viewer } from "./authz";
import { demoControlsEnabled, fastScanOn, practiceCasesOn } from "./flags";
import { getServerStore } from "./store";
import { getViewer } from "./supabaseAuth";
import { ensureWalkCase, isWalkId, type WalkHints } from "./walk";

/**
 * Who may open a case on the caregiver screens: the signed-in Kindred ID account that started it (supabaseAuth.ts
 * getViewer), and nobody signed out. Staff are the profile role, or STAFF_BYPASS (auth.ts), and still need a session here.
 */

/** The signed-in viewer, or a redirect to sign-in that comes back to `next`. Every case entry point starts here or in caseAccess. */
export async function requireViewer(next: string): Promise<Viewer> {
  const signedIn = await getViewer();
  if (!signedIn) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return signedIn;
}

/** The viewer as the case screens see them: the session, with the staff role when STAFF_BYPASS applies; null signed out. */
async function caseViewer(): Promise<Viewer | null> {
  const [signedIn, role] = await Promise.all([getViewer(), currentRole()]);
  if (!signedIn) return null;
  return role === "staff" ? { id: signedIn.id, role: "staff" } : signedIn;
}

/** The seeded showcase (/case/demo): synthetic, so any signed-in viewer may read it; only DEMO_CONTROLS changes it. */
const isShowcase = (c: Pick<Case, "id">) => c.id === DEMO_CASE_ID;

/** The owner or staff (canReadCase), or a signed-in viewer for the showcase. */
export const canOpenCase = (viewer: Viewer | null, c: Pick<Case, "id" | "ownerId">) => viewer != null && (canReadCase(viewer, c) || isShowcase(c));

/** Whether a case is open at all: a Fast Scan case while FAST_SCAN is on, any other (a practice case) while PRACTICE_CASES is on. */
export const caseOffered = (c: { eligibility?: Case["eligibility"] }) => (isScanCase(c) ? fastScanOn() : practiceCasesOn());

/**
 * The practice flow while PRACTICE_CASES is off: a page visit or a form goes Home. The API (api.ts respond) answers a
 * redirect to "/" with its 404, the plain refusal, while the setting is off; the only other redirects to "/" are in the
 * practice flow's own income and working actions, which the API does not reach while it is off.
 */
export function practiceClosed(): never {
  redirect("/");
}

/** Throws practiceClosed() while PRACTICE_CASES is off. Every entry to the practice flow calls it first. */
export function requirePractice(): void {
  if (!practiceCasesOn()) practiceClosed();
}

export type CaseAccess = { store: Store; c: Case; canWrite: boolean; actor: Actor };

/**
 * Every caregiver page and server action that reads or changes a case starts here, before any case data is read out.
 * Signed out: a redirect to sign-in, back to the case. A viewer who may not open the case gets notFound(), the same page
 * as for a case that does not exist. Changes (income, notice, send, close, delete) are the owner's own; staff read here
 * and act in the staff workspace. `write: true` refuses anyone else. A walk case is rebuilt from its URL for its owner
 * only (walk.ts). A staff view of someone else's case is logged.
 */
export async function caseAccess(id: string, hints: WalkHints = {}, opts: { write?: boolean } = {}): Promise<CaseAccess> {
  const viewer = await caseViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/case/${id}`)}`);
  const store = await getServerStore();
  // a walk case is a practice case; refused before ensureWalkCase, which would write one
  if (isWalkId(id)) requirePractice();
  let c = await store.cases.get(id);
  if (isWalkId(id)) {
    await ensureWalkCase(store, id, hints, viewer);
    c = await store.cases.get(id);
  }
  // with Fast Scan off, its cases answer as if they did not exist
  if (!c || !canOpenCase(viewer, c) || (isScanCase(c) && !fastScanOn())) notFound();
  // after the owner check, so another account's practice case still reads as missing
  if (!caseOffered(c)) practiceClosed();
  const owner = viewer.id === c.ownerId;
  const canWrite = isShowcase(c) ? demoControlsEnabled() : owner;
  if (opts.write && !canWrite) notFound();
  // who, which case and when; nothing of the case itself goes in the event
  if (!owner && canStaff(viewer)) await store.appendAudit(c.id, { at: new Date().toISOString(), actor: viewer.id, role: "staff", action: "case.viewed" });
  return { store, c, canWrite, actor: { id: c.ownerId, role: "helper" } };
}

/** The viewer's own cases, newest first; deleted ones left out. One query by owner, so no other account's case is read. */
export async function ownCases(store: Store, viewer: Viewer): Promise<Case[]> {
  const owned = (await store.cases.list({ ownerId: viewer.id })).filter((c) => !c.deletedAt && caseOffered(c));
  return owned.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}
