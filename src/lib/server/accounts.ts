import { after } from "next/server";

/** A signed-in account's row is refreshed at most once an hour per server instance. */
export const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

type Globals = typeof globalThis & { __snapAccountTouched?: Map<string, number> };

/**
 * Records the account behind a verified session (getViewer): its row on first sight, then a fresh email and last-seen
 * time. It runs after the response (`after`), and a failure, including a database without the `accounts` table yet, is
 * logged without the email and changes nothing for the request. The hour is counted from the attempt, so a failing
 * write is not retried on every request.
 * shortcut: the hour is per instance and the map is never pruned; move it to the row's own last_seen_at if instances live long or accounts grow large.
 */
// `now` is performance.now(), a monotonic clock: Date.now() in a render is refused by cacheComponents (prerender)
export function noteAccount(id: string, email: string, now: number = performance.now()): void {
  const touched = ((globalThis as Globals).__snapAccountTouched ??= new Map());
  const last = touched.get(id);
  if (last != null && now - last < TOUCH_INTERVAL_MS) return;
  touched.set(id, now);
  const write = async () => {
    try {
      // imported here so the proxy, which shares supabaseAuth.ts, does not bundle the store
      const { getServerStore } = await import("./store");
      await (await getServerStore()).accounts.touch(id, email, new Date().toISOString());
    } catch {
      // fixed text: a database error can quote the row, and the row holds the email
      console.error("account record skipped: the accounts write failed");
    }
  };
  try {
    after(write);
  } catch {
    // outside a request (scripts, tests): run it without waiting
    void write();
  }
}

/** Forgets every recorded hour, so the next session of each account writes again. Tests only. */
export function resetAccountTouches(): void {
  (globalThis as Globals).__snapAccountTouched = undefined;
}

/** The longest name, counted in characters as a person sees them (code points). */
export const NAME_MAX = 80;

/**
 * The name as stored: control characters and line breaks removed, then trimmed; empty is null. Longer than NAME_MAX is
 * refused, never cut.
 */
export function cleanName(raw: unknown): { ok: true; name: string | null } | { ok: false; error: "too_long" } {
  const name = String(raw ?? "").replace(/[\p{Cc}\u2028\u2029]/gu, "").trim();
  if ([...name].length > NAME_MAX) return { ok: false, error: "too_long" };
  return { ok: true, name: name || null };
}
