import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { startCheckout } from "@/lib/server/payments";

/**
 * Starts a Stripe checkout for a Fast Scan or a Case review (form: kind, caseId) and answers { url }, the address of
 * Stripe's hosted page; the web page or the app goes there itself. Refusals: 403 payments_off, 409 already_paid,
 * 429 too_many_checkouts, 502 stripe_unavailable.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(() => startCheckout(form, request.url));
}
