import { NextResponse, type NextRequest } from "next/server";
import { COOKIE } from "@/lib/server/kindred-auth";
import { adminFor } from "@/lib/server/admin";
import { viewerFor } from "@/lib/server/session";

/** An unmatched path: the request is answered exactly as any path that does not exist. */
const MISSING = "/_admin-not-found";

/**
 * Every case entry point needs Google sign-in through Kindred ID. A signed-out page visit goes to /sign-in and comes back
 * to the same path and query. Only GET and HEAD are redirected here; server actions and the route handlers refuse in code
 * (requireViewer, caseAccess), so this is the friendly front door, not the guard.
 */
export async function proxy(request: NextRequest) {
  // /admin: anyone who is not an admin, signed in or out, any method, gets the same answer as a path that does not exist
  const path = request.nextUrl.pathname;
  if (path === "/admin" || path.startsWith("/admin/")) {
    if (await adminFor(request.cookies.get(COOKIE)?.value, request.headers.get("host"))) return NextResponse.next();
    return NextResponse.rewrite(new URL(MISSING, request.url));
  }
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  // the app's payment return opens in Safari, which has no session: it asks for none and reads out nothing. A route
  // handler answers it (a real 303 to the app; a streamed page would hand back with a client-side redirect)
  if (path === "/pay/return" && request.nextUrl.searchParams.get("client") === "app") return NextResponse.rewrite(new URL(`/pay/return/app${request.nextUrl.search}`, request.url));
  if (await viewerFor(request.cookies.get(COOKIE)?.value, request.headers.get("host"))) return NextResponse.next();
  const next = request.nextUrl.pathname + request.nextUrl.search;
  return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(next)}`, request.url), 303);
}

export const config = { matcher: ["/snap", "/case/:path*", "/account", "/resume", "/sample", "/pay/:path*", "/admin", "/admin/:path*"] };
