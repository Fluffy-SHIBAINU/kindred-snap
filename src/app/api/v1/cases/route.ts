import { createCaseFromUpload } from "@/app/(caregiver)/snap/actions";
import { formOf, json, MAX_BODY_BYTES, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { practiceCasesOn } from "@/lib/server/flags";

/** A bill read can take a while; the same ceiling as the pages that run the investigation. */
export const maxDuration = 60;

/**
 * The bill flow's "Take photo", "Pick a PDF or photo instead" and "Use the practice bill" (demo=main): the web's own
 * createCaseFromUpload. Answers { next } with the screen the web would open: /case/<id>/income, or /snap?unreadable=<reason>.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  // the bill flow is the practice flow: refused while PRACTICE_CASES is off
  if (!practiceCasesOn()) return json({ error: "not_found" }, 404);
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  const doc = form.get("document");
  if (doc instanceof File && doc.size > MAX_BODY_BYTES) return json({ error: "too_large" }, 413);
  return respond(() => createCaseFromUpload(form));
}
