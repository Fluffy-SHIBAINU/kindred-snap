import { demoResult } from "@/components/landing/ResultPreview";
import { json } from "@/lib/server/api";
import { getViewer } from "@/lib/server/supabaseAuth";

/** The start page's figures: the synthetic practice case the landing preview is drawn from, and whether a session is present. */
export async function GET() {
  return json({ signedIn: (await getViewer()) != null, preview: demoResult() });
}
