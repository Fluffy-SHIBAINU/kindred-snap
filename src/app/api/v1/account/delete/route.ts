import { json, refuseWrite } from "@/lib/server/api";
import { deleteAccount } from "@/lib/server/deleteAccount";
import { getServerStore } from "@/lib/server/store";
import { getViewerWithoutRecord } from "@/lib/server/supabaseAuth";

/**
 * Deletes the session's own account (deleteAccount, the web's deleteAccountAction): { ok: true }, then the app forgets
 * its session. 500 { error: "failed" } leaves everything as it is for the app to try again. The session is read without
 * recording the account, so the deleted row is not written back after the response.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request);
  if (refused) return refused;
  const viewer = await getViewerWithoutRecord();
  if (!viewer) return json({ error: "unauthenticated" }, 401);
  try {
    await deleteAccount(await getServerStore(), viewer.id);
  } catch {
    console.error("account delete failed: a store write failed");
    return json({ error: "failed" }, 500);
  }
  return json({ ok: true });
}
