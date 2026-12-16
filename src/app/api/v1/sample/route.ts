import { GET as sampleCase } from "@/app/sample/route";
import { json, refuseWrite, respond, signedOut } from "@/lib/server/api";
import { practiceCasesOn } from "@/lib/server/flags";

/** "See a case": the web's /sample, which gives this account its own copy of the sample case. Answers { next } with that copy's screen. */
export async function POST(request: Request) {
  const refused = refuseWrite(request) ?? (await signedOut());
  if (refused) return refused;
  if (!practiceCasesOn()) return json({ error: "not_found" }, 404);
  return respond(async () => ({ next: (await sampleCase()).headers.get("Location") }));
}
