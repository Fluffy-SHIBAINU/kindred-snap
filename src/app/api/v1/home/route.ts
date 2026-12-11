import { demoResult } from "@/components/landing/ResultPreview";
import { json } from "@/lib/server/api";
import { getViewer } from "@/lib/server/supabaseAuth";

/**
 * The start page's figures: the synthetic practice case the landing preview is drawn from, whether a session is present,
 * and `demoOnly` (EXTRACTOR is not gemini), which is when the Snap screen shows the preview sentence, as the page does.
 */
export async function GET() {
  return json({ signedIn: (await getViewer()) != null, demoOnly: process.env.EXTRACTOR !== "gemini", preview: demoResult() });
}
