import { startScanAction } from "@/app/(caregiver)/scan/actions";
import { connection } from "next/server";
import { formOf, json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { PHOTO_STATUS } from "./photo/route";
import { fastScanOn } from "@/lib/server/flags";

/**
 * The app's hospital pick (form: ccn): the web's own startScanAction. Answers { next: "/case/<id>/questions" }, or 6f's
 * answer when Snap may not answer from that hospital (no case is made). 404 while FAST_SCAN is off, signed in or not.
 * With a photo (BILL_PHOTO): the confirmed start, which keeps the photo with the new case; a refused photo answers { error }.
 */
export async function POST(request: Request) {
  await connection();
  if (!fastScanOn()) return json({ error: "not_found" }, 404);
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  const form = await formOf(request);
  if (!form) return json({ error: "bad_request" }, 400);
  return respond(async () => {
    const r = await startScanAction(form);
    return r && "error" in r && r.error ? json(r, PHOTO_STATUS[r.error]) : r;
  });
}
