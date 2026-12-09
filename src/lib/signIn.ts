/**
 * Sign-in through Kindred ID (https://id.kindred-ai.dev, Google). The Issuer sets the session cookie on kindred-ai.dev, so
 * it reaches snap.kindred-ai.dev and never a vercel.app preview. The return address is always Snap's own origin plus a
 * checked path: nothing a link or a query string carries can send the reader to another host.
 */

export const SNAP_ORIGIN = "https://snap.kindred-ai.dev";
const ISSUER = "https://id.kindred-ai.dev";

/** A path on Snap to come back to, or "/". Sign-in (a loop) and private mode (nothing in a URL) also go to "/". */
export function returnPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 1024 || !raw.startsWith("/") || raw.startsWith("//") || /[\\\s\x00-\x1f\x7f]/.test(raw)) return "/";
  let u: URL;
  try {
    u = new URL(raw, SNAP_ORIGIN);
  } catch {
    return "/";
  }
  // checked after parsing too: dot segments ("/.//host") collapse into a "//host" path that would leave Snap
  if (u.origin !== SNAP_ORIGIN || u.pathname.startsWith("//") || u.pathname.startsWith("/sign-in") || u.pathname.startsWith("/private")) return "/";
  return u.pathname + u.search;
}

/** The Issuer's login, which goes to Google and then back to this Snap path. */
export const signInUrl = (raw: unknown) => `${ISSUER}/login?return_to=${encodeURIComponent(SNAP_ORIGIN + returnPath(raw))}`;

/** The Issuer's own sign-out confirm page; it clears the session and comes back to Snap's start page. */
export const SIGN_OUT_URL = `${ISSUER}/logout?return_to=${encodeURIComponent(SNAP_ORIGIN + "/")}`;
