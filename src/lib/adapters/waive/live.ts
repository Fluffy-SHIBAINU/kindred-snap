import { CCN, readSheet, type SheetFetch, type WaiveSource } from "./types";

type Fetch = typeof fetch;

/**
 * Reads a sheet from Waive at the moment of the scan. Nothing is kept: no cache, no copy. A redirect is not followed,
 * so a sign-in wall in front of Waive reads as an error, never as a sheet.
 */
export class LiveWaive implements WaiveSource {
  constructor(
    private readonly base: string | undefined,
    private readonly fetchFn: Fetch = fetch,
    private readonly timeoutMs = 8_000,
  ) {}

  async fetchSheet(ccn: string): Promise<SheetFetch> {
    if (!CCN.test(ccn)) return { ok: false, reason: "error" };
    if (!this.base) return { ok: false, reason: "unreachable" };
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base.replace(/\/+$/, "")}/atlas/${ccn}.json`, {
        cache: "no-store",
        redirect: "manual",
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      return { ok: false, reason: "unreachable" };
    }
    if (res.status === 404) return { ok: false, reason: "missing" };
    if (res.status >= 500) return { ok: false, reason: "unreachable" };
    if (res.status !== 200) return { ok: false, reason: "error" };
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { ok: false, reason: "error" };
    }
    return readSheet(ccn, body);
  }
}
