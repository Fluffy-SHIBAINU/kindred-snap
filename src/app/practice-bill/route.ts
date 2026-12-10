import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requireViewer } from "@/lib/server/access";

/**
 * The synthetic demo bill as a download, so a signed-in caregiver can run the flow with a file of their own.
 * Served from the fixture itself, never a copy, so its bytes match fixtures/documents/index.json and the
 * fixture extractor recognises the upload.
 */
export async function GET() {
  await requireViewer("/practice-bill");
  const bytes = readFileSync(join(process.cwd(), "fixtures", "documents", "bill-main.png"));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": 'attachment; filename="kindred-snap-practice-bill.png"',
      "Cache-Control": "private, max-age=3600",
    },
  });
}
