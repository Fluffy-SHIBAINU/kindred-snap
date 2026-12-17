import { connection } from "next/server";
import { requireViewer } from "@/lib/server/access";
import { practiceCasesOn } from "@/lib/server/flags";
import { sampleCaseHref } from "@/lib/server/walk";

/** "See a case": each signed-in account gets its own copy of the sample case (a walk case), so one send changes nothing for the next. */
export async function GET() {
  await connection(); // a fresh id per request: never prerendered or cached
  // the practice flow is closed while PRACTICE_CASES is off: Home
  if (!practiceCasesOn()) return new Response(null, { status: 307, headers: { Location: "/", "Cache-Control": "no-store" } });
  await requireViewer("/sample"); // the copy is built for this account on the case page after this redirect
  return new Response(null, { status: 307, headers: { Location: sampleCaseHref(), "Cache-Control": "no-store" } });
}
