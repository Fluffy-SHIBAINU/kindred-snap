import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { startCheckout } from "@/lib/server/payments";

/**
 * Starts a Stripe checkout for a Fast Scan or a Case review (form: kind, caseId) and answers { url }, the address of
 * Stripe's hosted page; the web page goes there itself. The iPhone app buys through Apple (/api/v1/apple/*). Refusals:
 * 403 payments_off, 409 already_paid or a Fast Scan's reason (payments.ts scanRefusal), 429 too_many_checkouts, 502
 * stripe_unavailable.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  // the return addresses use the Host the browser sent: `next dev -H 127.0.0.1` names the request localhost
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (host) url.host = host;
  return respond(() => startCheckout(form, url.href));
}
