import { demoResult } from "@/components/landing/ResultPreview";
import { json } from "@/lib/server/api";
import { fastScanPagesOn } from "@/lib/server/scan";
import { getViewer } from "@/lib/server/supabaseAuth";

/**
 * The start page's figures: the synthetic practice case the landing preview is drawn from, whether a session is present,
 * `demoOnly` (EXTRACTOR is not gemini), which is when the Snap screen shows the preview sentence, as the page does, and
 * `fastScan`, the same rule the web's Home uses for its Fast Scan entry (FAST_SCAN on and no pay step asked for).
 */
export async function GET() {
  return json({ signedIn: (await getViewer()) != null, demoOnly: process.env.EXTRACTOR !== "gemini", fastScan: fastScanPagesOn(), preview: demoResult() });
}
