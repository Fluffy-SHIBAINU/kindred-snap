import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/server/supabaseAuth";
import { returnPath, signInUrl } from "@/lib/signIn";

/** Google sign-in through Kindred ID. Signed in already: straight back to the page. Otherwise to the Issuer's login. */
export async function GET(request: NextRequest) {
  const next = request.nextUrl.searchParams.get("next");
  if (await getViewer()) return NextResponse.redirect(new URL(returnPath(next), request.url), 303);
  return NextResponse.redirect(signInUrl(next), 303);
}
