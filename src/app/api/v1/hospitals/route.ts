import { connection, type NextRequest } from "next/server";
import { json, respond, signedOut } from "@/lib/server/api";
import { fastScanOn } from "@/lib/server/flags";
import { pickerScreen } from "@/lib/server/screens";

/** The hospital picker's search (?q=name or city): the web's own pickerScreen. 404 while FAST_SCAN is off, signed in or not. */
export async function GET(request: NextRequest) {
  // read at request time, never at build: the switch is a server setting
  await connection();
  if (!fastScanOn()) return json({ error: "not_found" }, 404);
  const unauthenticated = await signedOut();
  if (unauthenticated) return unauthenticated;
  return respond(() => pickerScreen(Object.fromEntries(request.nextUrl.searchParams)));
}
