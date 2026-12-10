import { NextResponse, type NextRequest } from "next/server";
import { COOKIE } from "@/lib/server/kindred-auth";
import { viewerFor } from "@/lib/server/supabaseAuth";

/**
 * Every case entry point needs Google sign-in through Kindred ID. A signed-out page visit goes to /sign-in and comes back
 * to the same path and query. Only GET and HEAD are redirected here; server actions and the route handlers refuse in code
 * (requireViewer, caseAccess), so this is the friendly front door, not the guard.
 */
export async function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  if (await viewerFor(request.cookies.get(COOKIE)?.value, request.headers.get("host"))) return NextResponse.next();
  const next = request.nextUrl.pathname + request.nextUrl.search;
  return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(next)}`, request.url), 303);
}

export const config = { matcher: ["/snap", "/case/:path*", "/account", "/resume", "/sample", "/practice-bill"] };
