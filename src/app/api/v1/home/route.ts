import { demoResult } from "@/components/landing/ResultPreview";
import { json } from "@/lib/server/api";
import { fastScanPagesOn } from "@/lib/server/scan";
import { getViewer } from "@/lib/server/supabaseAuth";

/**
 * The start page's figures: the synthetic practice case the landing preview is drawn from, whether a session is present,
 * `demoOnly` (EXTRACTOR is not gemini), which is when the Snap screen shows the preview sentence, as the page does, and
 * `fastScan`: the web's own rule (fastScanPagesOn): FAST_SCAN on, and either no pay step or a pay step that can take a
 * payment. The app draws 4b and pays through Safari (Fast Scan PR 6b).
 */
export async function GET() {
  return json({ signedIn: (await getViewer()) != null, demoOnly: process.env.EXTRACTOR !== "gemini", fastScan: fastScanPagesOn(), preview: demoResult() });
}
