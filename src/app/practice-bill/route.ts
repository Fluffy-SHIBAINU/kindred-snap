import { readFileSync } from "node:fs";
import { join } from "node:path";
import { practiceCasesOn } from "@/lib/server/flags";

/**
 * The synthetic demo bill as a download, so a caregiver can run the flow with a file of their own. Public: it is the
 * repository's synthetic fixture and reads no case; starting a case with it still needs sign-in (owner, 2026-12-10).
 * Served from the fixture itself, never a copy, so its bytes match fixtures/documents/index.json and the
 * fixture extractor recognises the upload.
 */
export async function GET() {
  // the practice flow is closed while PRACTICE_CASES is off: Home
  if (!practiceCasesOn()) return new Response(null, { status: 307, headers: { Location: "/", "Cache-Control": "no-store" } });
  const bytes = readFileSync(join(process.cwd(), "fixtures", "documents", "bill-main.png"));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": 'attachment; filename="kindred-snap-practice-bill.png"',
      "Cache-Control": "private, max-age=3600",
    },
  });
}
