import { NextResponse, type NextRequest } from "next/server";
import { APP_CALLBACK, isChallenge, issueCode } from "@/lib/server/appSession";
import { COOKIE } from "@/lib/server/kindred-auth";
import { getServerStore } from "@/lib/server/store";
import { getViewer } from "@/lib/server/supabaseAuth";

/**
 * The end of the iPhone app's Google sign-in, opened inside ASWebAuthenticationSession. Signed in: a one-time code for
 * this session, bound to the app's PKCE challenge, goes to the app's fixed callback. Signed out: through /sign-in first,
 * which comes back here. Nothing in the request chooses where the code goes.
 */
export async function GET(request: NextRequest) {
  const challenge = request.nextUrl.searchParams.get("challenge");
  if (!isChallenge(challenge)) return new Response("Bad request", { status: 400, headers: { "Cache-Control": "no-store" } });
  const token = request.cookies.get(COOKIE)?.value;
  if (!token || !(await getViewer())) {
    const back = `/app/signed-in?challenge=${challenge}`;
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(back)}`, request.url), 303);
  }
  const code = await issueCode(await getServerStore(), token, challenge);
  return new Response(null, { status: 303, headers: { Location: `${APP_CALLBACK}?code=${code}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
