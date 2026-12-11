import { decodeJwt } from "jose";
import type { Viewer } from "./authz";
import { verifySession, type Verifier } from "./kindred-auth";
import { viewerFor, viewerFrom } from "./session";

type Env = Record<string, string | undefined>;

/** SNAP_ADMIN_EMAILS: comma separated, trimmed, compared without case. Empty or missing: nobody. */
export function adminEmails(env: Env = process.env): Set<string> {
  return new Set((env.SNAP_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
}

/**
 * The admin gate, shared by the proxy and the page (adminUsers.ts). Kept free of the store so the proxy bundle stays small.
 */

/**
 * The admin behind a request, or null. The email is the verified session's (or the local stand-in's, which only
 * exists outside production on localhost), never a stored row or anything in the request. A token that carries
 * `email_verified` must carry `true`.
 */
export async function adminFor(token: string | undefined, host: string | null, env: Env = process.env, verify: Verifier = verifySession): Promise<Viewer | null> {
  const list = adminEmails(env);
  if (list.size === 0) return null;
  const viewer = await viewerFor(token, host, env, verify);
  const email = viewer?.email?.trim().toLowerCase();
  if (!viewer || !email || !list.has(email)) return null;
  if (await viewerFrom(token, verify)) {
    // the token is verified above; its claims are read again only for the flag the verifier does not return
    const claims = decodeJwt(token!);
    if ("email_verified" in claims && claims.email_verified !== true) return null;
  }
  return viewer;
}
