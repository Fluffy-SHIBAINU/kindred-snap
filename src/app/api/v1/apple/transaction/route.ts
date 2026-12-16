import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { recordAppleTransaction } from "@/lib/server/applePay";

/**
 * The iPhone app sends the transaction Apple signed (form: signedTransaction). Verified on the server, tied to the
 * signed-in account's pending purchase and marked paid once; answers { state: "recorded" | "revoked", caseId }, after
 * which the app finishes the transaction. Refusals keep it unfinished: 400 bad_transaction, 403 payments_off, 409
 * other_account, unknown_purchase or try_again, 503 apple_unavailable.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(() => recordAppleTransaction(form));
}
