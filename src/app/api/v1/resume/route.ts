import type { NextRequest } from "next/server";
import { resumeByCode } from "@/app/(caregiver)/resume/actions";
import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { resumeScreen } from "@/lib/server/screens";

/** Find Your Case: the signed-in account's own cases, newest first, each with the screen it opens at. */
export async function GET(request: NextRequest) {
  const unauthenticated = await signedOut();
  if (unauthenticated) return unauthenticated;
  return respond(() => resumeScreen(Object.fromEntries(request.nextUrl.searchParams)));
}

/**
 * One of the account's own cases by its code: the web's resumeByCode. { next } is the case's screen, or
 * /resume?notfound=1 for any code that is not one of this account's cases (another account's code answers the same).
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(() => resumeByCode(form));
}
