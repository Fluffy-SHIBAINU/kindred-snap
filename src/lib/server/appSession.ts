import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import type { Store } from "@/lib/adapters/store/types";

/**
 * The iPhone app's sign-in handoff. ASWebAuthenticationSession cannot hand the app a cookie, so /app/signed-in turns the
 * Kindred session it sees into a one-time code that the app redeems with its PKCE verifier (RFC 7636, S256) at
 * /api/v1/session. A code is 256 random bits, lives 60 s, works once, and is stored only as its SHA-256. The session
 * it stands for is stored encrypted under a key derived from the code itself, so a meta row without the code reads as
 * nothing. Every issue and every redeem first deletes each expired row. Nothing here is logged or audited.
 */

export const CODE_PREFIX = "app_code_";
export const CODE_TTL_MS = 60_000;
/** The app's callback. Fixed here: no request value ever names where the code goes. */
export const APP_CALLBACK = "kindredsnap://signed-in";
/** Where the app's sign-out sheet ends (src/app/app/signed-out). */
export const APP_SIGNED_OUT = "kindredsnap://signed-out";
/** Where the app's Apple disconnect ends (src/app/app/apple-revoke), with apple_revoked=1 or nothing. */
export const APP_APPLE_REVOKED = "kindredsnap://apple-revoked";

const B64URL = /^[A-Za-z0-9_-]+$/;
/** S256 of a verifier: 32 bytes, base64url without padding. */
export const isChallenge = (s: unknown): s is string => typeof s === "string" && s.length === 43 && B64URL.test(s);
const isVerifier = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9._~-]{43,128}$/.test(s);
const isCode = (s: unknown): s is string => typeof s === "string" && s.length === 43 && B64URL.test(s);

const sha256 = (s: string) => createHash("sha256").update(s).digest();
export const challengeOf = (verifier: string) => sha256(verifier).toString("base64url");
const keyOf = (code: string) => Buffer.from(hkdfSync("sha256", code, "", "kindred-snap app handoff", 32));
const rowKey = (code: string) => CODE_PREFIX + sha256(code).toString("hex");

type Row = { challenge: string; exp: number; iv: string; tag: string; box: string };

function parse(raw: string): Row | null {
  try {
    const r = JSON.parse(raw) as Row;
    return typeof r.exp === "number" && typeof r.challenge === "string" ? r : null;
  } catch {
    return null;
  }
}

/** Deletes every handoff row that has expired or cannot be read. */
export async function sweepCodes(store: Store, now: number): Promise<void> {
  for (const [key, raw] of await store.meta.list(CODE_PREFIX)) {
    const r = parse(raw);
    if (!r || r.exp <= now) await store.meta.delete(key);
  }
}

/** A new one-time code for `token`, bound to `challenge`. */
export async function issueCode(store: Store, token: string, challenge: string, now = Date.now()): Promise<string> {
  if (!isChallenge(challenge)) throw new Error("bad challenge");
  await sweepCodes(store, now);
  const code = randomBytes(32).toString("base64url");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOf(code), iv);
  const box = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const row: Row = { challenge, exp: now + CODE_TTL_MS, iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), box: box.toString("base64url") };
  await store.meta.set(rowKey(code), JSON.stringify(row));
  return code;
}

/** The session the code stands for, once; null for an unknown, used, expired or wrongly verified code. The row is deleted in every case. */
export async function redeemCode(store: Store, code: unknown, verifier: unknown, now = Date.now()): Promise<string | null> {
  await sweepCodes(store, now);
  if (!isCode(code) || !isVerifier(verifier)) return null;
  const key = rowKey(code);
  const raw = await store.meta.get(key);
  if (raw == null) return null;
  await store.meta.delete(key); // single use: gone before anything is checked
  const r = parse(raw);
  if (!r || r.exp <= now) return null;
  const want = Buffer.from(r.challenge);
  const got = Buffer.from(challengeOf(verifier));
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", keyOf(code), Buffer.from(r.iv, "base64url"));
    d.setAuthTag(Buffer.from(r.tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(r.box, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
