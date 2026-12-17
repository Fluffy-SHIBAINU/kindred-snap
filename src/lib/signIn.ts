/**
 * Sign-in through Kindred ID (https://id.kindred-ai.dev): Google on the web, Google or Apple in the iPhone app. The Issuer sets the session cookie on kindred-ai.dev, so
 * it reaches snap.kindred-ai.dev and never a vercel.app preview. The return address is always Snap's own origin plus a
 * checked path: nothing a link or a query string carries can send the reader to another host.
 */

export const SNAP_ORIGIN = "https://snap.kindred-ai.dev";
const ISSUER = "https://id.kindred-ai.dev";

/** A path on Snap to come back to, or "/". Sign-in (a loop) and the removed /private path also go to "/". */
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

export type Provider = "google" | "apple";

/**
 * The Issuer's login, which goes to the provider and then back to this Snap path. Google is named, not left to the
 * default: a plain /login from a browser that still holds an Apple session renews through Apple (Kindred ID §3.12).
 */
export const signInUrl = (raw: unknown, provider: Provider = "google") =>
  `${ISSUER}/login?provider=${provider}&return_to=${encodeURIComponent(SNAP_ORIGIN + returnPath(raw))}`;

/**
 * The Issuer's Apple disconnect, run before an Apple account is deleted: the signed-in person confirms with Apple, the
 * Issuer revokes Snap's Apple grant and comes back to this Snap path with apple_revoked=1. That flag is not signed: it
 * only moves the flow on, it never proves who the person is and never allows a deletion.
 */
export const appleRevokeUrl = (raw: unknown) => `${signInUrl(raw, "apple")}&revoke=1`;

/** Apple's stand-in address for an account that shared none (Kindred ID §3.12). It is never shown to a person. */
export const shownEmail = (email: string | null | undefined) => (email && !email.endsWith("@apple.invalid") ? email : "");

/** The Issuer's own sign-out confirm page; it clears the session and comes back to Snap's start page. */
export const SIGN_OUT_URL = `${ISSUER}/logout?return_to=${encodeURIComponent(SNAP_ORIGIN + "/")}`;
