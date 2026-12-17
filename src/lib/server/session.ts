import type { Viewer } from "./authz";
import type { Provider } from "@/lib/signIn";
import { bypassUser, verifySession, type Verifier } from "./kindred-auth";

/**
 * Who a request's session names, with no other effect. The proxy imports this file and not supabaseAuth.ts, whose
 * getViewer also records the account (accounts.ts), so the proxy bundle never carries the store.
 */

/**
 * Which sign-in an account came from: Kindred ID gives an Apple account the subject "apple:…" (a Google subject never
 * starts so). The two are separate accounts, even with the same email: ownership is the id, never the address.
 */
export const providerOf = (viewerId: string): Provider => (viewerId.startsWith("kindred:apple:") ? "apple" : "google");

/** The viewer a Kindred session names, or null. Every Google or Apple account is a helper; staff stay on the env gate (auth.ts). */
export async function viewerFrom(token: string | undefined, verify: Verifier): Promise<Viewer | null> {
  const user = await verify(token);
  // the prefix keeps an account subject apart from an old guest (visitor) id or an older Supabase user id in cases.owner_id
  return user ? { id: "kindred:" + user.sub, role: "helper", email: user.email } : null;
}

type Env = Record<string, string | undefined>;

/**
 * The viewer of a request: its Kindred session, else the local test stand-in (bypassUser: KINDRED_AUTH_BYPASS, honoured
 * only outside a production build and only for a request whose Host is localhost). getViewer and the proxy both use it,
 * so a page and the sign-in redirect in front of it never disagree.
 */
export async function viewerFor(token: string | undefined, host: string | null, env: Env = process.env, verify: Verifier = verifySession): Promise<Viewer | null> {
  const signedIn = await viewerFrom(token, verify);
  if (signedIn) return signedIn;
  // `now` only sets the stand-in's exp, unused here; 0 keeps Date.now() out of a prerender (cacheComponents refuses it)
  const stand = bypassUser(env, 0, host);
  // KINDRED_AUTH_BYPASS_APPLE=1 makes the stand-in an Apple account, for the app's Apple delete path on the local server
  return stand ? { id: "kindred:" + (env.KINDRED_AUTH_BYPASS_APPLE === "1" ? "apple:" : "") + stand.sub, role: "helper", email: stand.email } : null;
}
