import type { NextRequest } from "next/server";
import { appReturnResponse } from "@/lib/server/payReturn";

/**
 * The iPhone app's payment return (plan §1.6): the proxy rewrites `/pay/return?…&client=app` here. No sign-in is asked
 * and nothing of an account or a case is read out; a paid session is marked paid from Stripe's own record, and every
 * address ends with a 303 to kindredsnap://paid (A12).
 */
export async function GET(request: NextRequest) {
  return appReturnResponse(request.nextUrl.searchParams.get("session_id"));
}
