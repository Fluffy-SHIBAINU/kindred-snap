import type { NextRequest } from "next/server";
import { saveProfile } from "@/app/(caregiver)/account/actions";
import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { profileScreen } from "@/lib/server/screens";

/** The Profile section of Account: the session's email, the saved name, and the message a save left (?profile=). */
export async function GET(request: NextRequest) {
  const unauthenticated = await signedOut();
  if (unauthenticated) return unauthenticated;
  return respond(() => profileScreen(Object.fromEntries(request.nextUrl.searchParams)));
}

/** Saves the name (form field `name`): the web's saveProfile. { next } is /account with the message to show. */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(() => saveProfile(form));
}
