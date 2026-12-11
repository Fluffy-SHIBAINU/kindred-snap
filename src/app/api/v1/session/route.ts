import { json, refuseWrite } from "@/lib/server/api";
import { redeemCode } from "@/lib/server/appSession";
import { verifySession } from "@/lib/server/kindred-auth";
import { getServerStore } from "@/lib/server/store";

/**
 * The app redeems the one-time code from /app/signed-in with its PKCE verifier and receives the Kindred ID session
 * (the kindred_session value) with its expiry. A wrong, used or expired code answers 400 and is gone either way.
 * No rate limit: no Snap route has one today.
 */
export async function POST(request: Request) {
  const refused = refuseWrite(request);
  if (refused) return refused;
  let body: { code?: unknown; verifier?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const token = await redeemCode(await getServerStore(), body.code, body.verifier);
  const user = token ? await verifySession(token) : null;
  if (!token || !user) return json({ error: "invalid_code" }, 400);
  return json({ token, expiresAt: new Date(user.exp * 1000).toISOString() });
}
