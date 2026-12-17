import { NextResponse, type NextRequest } from "next/server";
import { APP_CALLBACK, isChallenge, issueCode } from "@/lib/server/appSession";
import { COOKIE } from "@/lib/server/kindred-auth";
import { providerOf } from "@/lib/server/session";
import { getServerStore } from "@/lib/server/store";
import { getViewer } from "@/lib/server/supabaseAuth";
import { signInUrl, type Provider } from "@/lib/signIn";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The end of the iPhone app's sign-in (Google or Apple, `provider`), opened inside ASWebAuthenticationSession. Signed in
 * with that provider: a one-time code for this session, bound to the app's PKCE challenge, goes to the app's fixed
 * callback. Signed out, or signed in with the other provider (the sheet shares Safari's cookies): to the Issuer's login
 * for that provider, which comes back here once (`again`). Coming back still without it ends at the callback with no
 * code, which the app reads as a sign-in that did not finish. Nothing in the request chooses where the code goes.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const challenge = q.get("challenge");
  if (!isChallenge(challenge)) return new Response("Bad request", { status: 400, headers: NO_STORE });
  const provider: Provider = q.get("provider") === "apple" ? "apple" : "google";
  const token = request.cookies.get(COOKIE)?.value;
  const viewer = token ? await getViewer() : null;
  if (!token || !viewer || providerOf(viewer.id) !== provider) {
    if (q.get("again") === "1") return new Response(null, { status: 303, headers: { Location: APP_CALLBACK, ...NO_STORE } });
    return NextResponse.redirect(signInUrl(`/app/signed-in?challenge=${challenge}&provider=${provider}&again=1`, provider), 303);
  }
  const code = await issueCode(await getServerStore(), token, challenge);
  return new Response(null, { status: 303, headers: { Location: `${APP_CALLBACK}?code=${code}`, ...NO_STORE, "Referrer-Policy": "no-referrer" } });
}
