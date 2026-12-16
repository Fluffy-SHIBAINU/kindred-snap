import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { startApplePurchase } from "@/lib/server/applePay";

/**
 * The iPhone app starts an Apple purchase of a Fast Scan (form: kind=fast_scan, caseId) and gets { purchaseId,
 * productId }; the app passes purchaseId to Apple as the appAccountToken. Refusals as the web's checkout: 403
 * payments_off, 404, 409 with a Fast Scan's reason, 429 too_many_checkouts.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(() => startApplePurchase(form));
}
