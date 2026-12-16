import { json } from "@/lib/server/api";
import { HOME } from "@/lib/home";
import { billPhotoPagesOn, fastScanPagesOn } from "@/lib/server/scan";
import { getViewer } from "@/lib/server/supabaseAuth";

/**
 * The start page for the iPhone app: whether a session is present, `fastScan` (the web's own rule, fastScanPagesOn:
 * FAST_SCAN on, and either no pay step or a pay step that can take a payment) and Home's words, the web page's own
 * (src/lib/home.ts). With `fastScan` false the app shows `closed` in place of the button. `billPhoto`: the picker offers a
 * photo of the bill as well as the list (BILL_PHOTO on with a key). Nothing here comes from a case.
 */
export async function GET() {
  return json({ signedIn: (await getViewer()) != null, fastScan: fastScanPagesOn(), billPhoto: billPhotoPagesOn(), home: HOME });
}
