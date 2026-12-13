import { demoResult } from "@/components/landing/ResultPreview";
import { json } from "@/lib/server/api";
import { fastScanOn } from "@/lib/server/flags";
import { scansAreFree } from "@/lib/server/scan";
import { getViewer } from "@/lib/server/supabaseAuth";

/**
 * The start page's figures: the synthetic practice case the landing preview is drawn from, whether a session is present,
 * `demoOnly` (EXTRACTOR is not gemini), which is when the Snap screen shows the preview sentence, as the page does, and
 * `fastScan`: FAST_SCAN on and no pay step asked for. The web's Home also offers Fast Scan while the pay step can take a
 * payment (fastScanPagesOn); the app does not yet, since an app build without the pay step meets payment_needed as an
 * error (Fast Scan PR 6b brings the app's pay step and widens this).
 */
export async function GET() {
  return json({ signedIn: (await getViewer()) != null, demoOnly: process.env.EXTRACTOR !== "gemini", fastScan: fastScanOn() && scansAreFree(), preview: demoResult() });
}
