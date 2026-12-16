import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { getAccessFallbackHTTPStatus, isHTTPAccessFallbackError } from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { SNAP_ORIGIN } from "@/lib/signIn";
import { practiceCasesOn } from "./flags";
import { getViewer } from "./supabaseAuth";

/**
 * The JSON face of the caregiver flow for the iPhone app (/api/v1). A route runs the same server action or page loader
 * the web runs; where the web would redirect, the route answers { next: "<the same path>" }, and where the web shows
 * the not-found page, the route answers 404. The app authenticates with the Kindred ID session cookie a browser sends
 * (kindred_session); without one every case route answers 401, and a case that is not this account's answers 404.
 */

/** The server action body limit (next.config.ts serverActions.bodySizeLimit), applied to the app's uploads too. */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A mutating request from a browser page on another origin. URLSession sends no Origin, so the rule is: refuse when an
 * Origin is present and is not Snap's (or this server's own, for `next dev`). Siblings on *.kindred-ai.dev are same-site,
 * so SameSite cookies alone would let them through.
 */
export function foreignOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin == null || origin === SNAP_ORIGIN) return false;
  const url = new URL(request.url);
  // `next dev -H 127.0.0.1` names the request localhost; the Host header the browser sent is the page's own (as Next's
  // server actions compare it). Another site cannot make a browser send this server's Host with its own Origin.
  const host = request.headers.get("host");
  return origin !== url.origin && (host == null || origin !== `${url.protocol}//${host}`);
}

/** Over the body limit by its declared length. */
export function tooLarge(request: Request): boolean {
  const n = Number(request.headers.get("content-length") ?? "0");
  return Number.isFinite(n) && n > MAX_BODY_BYTES;
}

/** The request's form, or null when the body is not a form. */
export async function formOf(request: Request): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

/** 401 without a session: the app then signs in. Every route that reads or changes a case checks this first. */
export async function signedOut(): Promise<Response | null> {
  return (await getViewer()) ? null : json({ error: "unauthenticated" }, 401);
}

/**
 * Runs an action or loader: its value as JSON, a redirect as { next }, notFound() as 404. A redirect to sign-in (the
 * session ended during the call) is 401. Anything else is rethrown.
 */
export async function respond(run: () => Promise<unknown>): Promise<Response> {
  try {
    const value = await run();
    // a run that chose its own status (the checkout's refusals) answers as it is
    if (value instanceof Response) return value;
    return json(value ?? { ok: true });
  } catch (e) {
    if (isRedirectError(e)) {
      const next = getURLFromRedirectError(e);
      // while PRACTICE_CASES is off, Home is the closed practice flow's answer (access.ts practiceClosed), and the only
      // redirect to "/" a reachable route can throw: the API refuses it as a missing case. On, it is { next: "/" } as before.
      if (next === "/" && !practiceCasesOn()) return json({ error: "not_found" }, 404);
      return next.startsWith("/sign-in") ? json({ error: "unauthenticated" }, 401) : json({ next });
    }
    if (isHTTPAccessFallbackError(e)) {
      const status = getAccessFallbackHTTPStatus(e);
      return json({ error: status === 404 ? "not_found" : "refused" }, status);
    }
    throw e;
  }
}

/** The common gate of every mutating route: origin, then size. */
export function refuseWrite(request: Request): Response | null {
  if (foreignOrigin(request)) return json({ error: "origin" }, 403);
  if (tooLarge(request)) return json({ error: "too_large" }, 413);
  return null;
}
