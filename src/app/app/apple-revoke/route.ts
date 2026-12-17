import { NextResponse, type NextRequest } from "next/server";
import { APP_APPLE_REVOKED } from "@/lib/server/appSession";
import { COOKIE, verifySession } from "@/lib/server/kindred-auth";
import { providerOf, viewerFrom } from "@/lib/server/session";
import { appleRevokeUrl, signInUrl } from "@/lib/signIn";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The iPhone app's Apple disconnect before it deletes an Apple account, opened in ASWebAuthenticationSession (not
 * ephemeral: the Issuer needs the kindred_session cookie). The app keeps its own session, so the sheet's cookie can be
 * missing, expired or a Google one: then Apple sign-in first, once (`signed`), and back here. With an Apple session, the
 * Issuer's revoke, which comes back here with `back` (and apple_revoked=1 when Apple confirmed). Every end is the app's
 * fixed callback, carrying only apple_revoked=1 or nothing. The flag is not proof of anything: the app reads it only to
 * go on with the deletion the person already asked for, and an Issuer error page closed by the person is "not revoked".
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const done = (revoked: boolean) =>
    new Response(null, { status: 303, headers: { Location: revoked ? `${APP_APPLE_REVOKED}?apple_revoked=1` : APP_APPLE_REVOKED, ...NO_STORE } });
  if (q.get("back") === "1") return done(q.get("apple_revoked") === "1");
  // the cookie itself, never the local test stand-in: the Issuer reads this same cookie
  const viewer = await viewerFrom(request.cookies.get(COOKIE)?.value, verifySession);
  if (viewer && providerOf(viewer.id) === "apple") return NextResponse.redirect(appleRevokeUrl("/app/apple-revoke?back=1"), 303);
  if (q.get("signed") === "1") return done(false);
  return NextResponse.redirect(signInUrl("/app/apple-revoke?signed=1", "apple"), 303);
}
