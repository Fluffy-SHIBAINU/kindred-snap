/**
 * A Fast Scan checkout's answer, read the same way on the web (PayAgain) and in the iPhone app (CheckoutRunner); both
 * are held to the table in ios/KindredSnap/KindredSnapTests/FastScanLines.json ("checkoutAnswers"), so they cannot drift.
 * - "open": Stripe's page, at the address answered;
 * - "not_opened": the page could not open and the case did not change (a failed call, 400, 409 try_again, 429, any 5xx,
 *   a 2xx with no usable address, a body that is not JSON): 4b says so ("The payment page did not open.");
 * - "reread": the case or the session changed (401, 403, 404, any other 409, anything else): the screen is read again.
 */
export type CheckoutOutcome = { to: "open"; url: string } | { to: "not_opened" } | { to: "reread" };

const NOT_OPENED = { to: "not_opened" } as const;
const REREAD = { to: "reread" } as const;

/** `status` null: the call failed (offline). `body`: the parsed JSON, or null when it was not JSON. */
export function checkoutOutcome(status: number | null, body: unknown): CheckoutOutcome {
  if (status == null) return NOT_OPENED;
  const b = (body && typeof body === "object" ? body : {}) as { url?: unknown; error?: unknown };
  if (status >= 200 && status < 300) return typeof b.url === "string" && /^https?:\/\/[^/]/i.test(b.url) ? { to: "open", url: b.url } : NOT_OPENED;
  if (status === 409) return b.error === "try_again" ? NOT_OPENED : REREAD;
  if (status === 400 || status === 429 || status >= 500) return NOT_OPENED;
  return REREAD;
}

/** POST /api/v1/checkout, read into its outcome. Never throws. */
export async function askCheckout(fetcher: typeof fetch, kind: string, caseId: string): Promise<CheckoutOutcome> {
  const form = new FormData();
  form.set("kind", kind);
  form.set("caseId", caseId);
  let r: Response;
  try {
    r = await fetcher("/api/v1/checkout", { method: "POST", body: form });
  } catch {
    return checkoutOutcome(null, null);
  }
  const body = await r.json().catch(() => null);
  return checkoutOutcome(r.status, body);
}

/**
 * What the button does with the outcome. "show" (4b): the lines under the button, and the person stays. "carry" (5b's
 * "Try again"): back to the case, with a note that 4b shows the lines once. Without either (Case review's "Try again"),
 * every answer but the page goes back to the case, as before.
 */
export type NotOpenedMode = "show" | "carry";
export type AfterCheckout = { go: string; carry?: true } | { lines: true };

export function afterCheckout(out: CheckoutOutcome, mode: NotOpenedMode | undefined, fallback: string): AfterCheckout {
  if (out.to === "open") return { go: out.url };
  if (out.to === "not_opened" && mode === "show") return { lines: true };
  if (out.to === "not_opened" && mode === "carry") return { go: fallback, carry: true };
  return { go: fallback };
}

/**
 * The note from 5b to 4b: one per tab (sessionStorage), for one case, read once and removed, and only within a short
 * time, so a reload, a Back from Stripe's page or a later visit never shows the lines again. Only 4b reads it, so it
 * shows only when 4b is what the server draws.
 */
const NOTE = "snap.payNotOpened";
const NOTE_MS = 30_000;
type NoteStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function carryNotOpened(store: NoteStore, caseId: string, now: number): void {
  try {
    store.setItem(NOTE, JSON.stringify({ caseId, at: now }));
  } catch {
    // storage refused (private mode, full): 4b shows no lines, as before this note existed
  }
}

export function takeNotOpened(store: NoteStore, caseId: string, now: number): boolean {
  try {
    const raw = store.getItem(NOTE);
    if (raw == null) return false;
    store.removeItem(NOTE);
    const note = JSON.parse(raw) as { caseId?: unknown; at?: unknown };
    return note.caseId === caseId && typeof note.at === "number" && now - note.at >= 0 && now - note.at < NOTE_MS;
  } catch {
    return false;
  }
}
