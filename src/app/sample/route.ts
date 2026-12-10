import { connection } from "next/server";
import { requireViewer } from "@/lib/server/access";
import { sampleCaseHref } from "@/lib/server/walk";

/** "See a case": each signed-in account gets its own copy of the sample case (a walk case), so one send changes nothing for the next. */
export async function GET() {
  await connection(); // a fresh id per request: never prerendered or cached
  await requireViewer("/sample"); // the copy is built for this account on the case page after this redirect
  return new Response(null, { status: 307, headers: { Location: sampleCaseHref(), "Cache-Control": "no-store" } });
}
