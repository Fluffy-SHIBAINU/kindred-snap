import { readBillPhotoAction, type PhotoError } from "@/app/(caregiver)/scan/actions";
import { connection } from "next/server";
import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { billPhotoPagesOn } from "@/lib/server/scan";

/** Each refusal's status; the body names it ({ error }) for the app's line. */
export const PHOTO_STATUS: Record<PhotoError, number> = { consent: 400, type: 415, too_large: 413, location: 422, unreadable: 422, amount: 400, date: 400, limit: 429, failed: 503 };

/** One read can take up to 30 seconds at Google (billHeader.ts READ_TIMEOUT_MS). */
export const maxDuration = 60;

/**
 * The app's bill photo read (form: photo, consent): the web's own readBillPhotoAction. Answers the four values, the
 * hospital match and the picker's search, or { error } with its status. 404 while BILL_PHOTO is off or has no key.
 */
export async function POST(request: Request) {
  await connection();
  if (!billPhotoPagesOn()) return json({ error: "not_found" }, 404);
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(async () => {
    const r = await readBillPhotoAction(form);
    return "error" in r ? json(r, PHOTO_STATUS[r.error]) : r;
  });
}
