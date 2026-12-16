import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { afterCheckout, askCheckout, carryNotOpened, checkoutOutcome, takeNotOpened } from "@/lib/fastScan/checkout";

/**
 * Fast Scan PR 6d: what a checkout's answer leads to on the web (PayAgain), held to the table the iPhone app's
 * NavigationTests.swift also reads (FastScanLines.json "checkoutAnswers"), so the two cannot drift. 4b ("show") says the
 * page did not open and stays; 5b ("carry") goes back to the case with a one-time note; Case review (no mode) as before.
 */
type Row = { name: string; status: number | null; body: string | null; outcome: "open" | "not_opened" | "reread" };
const rows = (JSON.parse(readFileSync(join(process.cwd(), "ios/KindredSnap/KindredSnapTests/FastScanLines.json"), "utf8")) as { checkoutAnswers: Row[] }).checkoutAnswers;
const FALLBACK = "/case/c9/ready";

/** A fetch that answers the row, or fails as an offline call does. */
const fetcherFor = (row: Row) =>
  vi.fn(async () => {
    if (row.status == null) throw new TypeError("Failed to fetch");
    return new Response(row.body || null, { status: row.status });
  }) as unknown as typeof fetch;

describe("a checkout's answer (shared table)", () => {
  it("covers every answer the task names", () => {
    expect(rows.filter((r) => r.outcome === "not_opened").map((r) => r.status)).toEqual(expect.arrayContaining([null, 400, 409, 429, 502, 500, 200]));
    expect(rows.filter((r) => r.outcome === "reread").map((r) => r.status)).toEqual(expect.arrayContaining([401, 403, 404, 409]));
  });

  for (const row of rows) {
    it(`${row.name}: ${row.outcome}`, async () => {
      const fetcher = fetcherFor(row);
      const out = await askCheckout(fetcher, "fast_scan", "c9");
      expect(out.to).toBe(row.outcome);
      const show = afterCheckout(out, "show", FALLBACK);
      const carry = afterCheckout(out, "carry", FALLBACK);
      const plain = afterCheckout(out, undefined, FALLBACK);
      if (row.outcome === "open") {
        const url = (JSON.parse(row.body!) as { url: string }).url;
        for (const a of [show, carry, plain]) expect(a).toEqual({ go: url });
      } else if (row.outcome === "not_opened") {
        // 4b: the lines, and no navigation; 5b: back to the case with the note; Case review: back to the case, as before
        expect(show).toEqual({ lines: true });
        expect(carry).toEqual({ go: FALLBACK, carry: true });
        expect(plain).toEqual({ go: FALLBACK });
      } else {
        // the case or the session changed: read again from the server, no line
        for (const a of [show, carry, plain]) expect(a).toEqual({ go: FALLBACK });
      }
    });
  }

  it("asks with kind and caseId only", async () => {
    const fetcher = fetcherFor(rows[0]);
    await askCheckout(fetcher, "fast_scan", "c9");
    const [path, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/v1/checkout");
    expect([...(init.body as FormData).entries()]).toEqual([["kind", "fast_scan"], ["caseId", "c9"]]);
  });

  it("the same reading without fetch: status and parsed body", () => {
    expect(checkoutOutcome(200, { url: "https://checkout.stripe.com/x" })).toEqual({ to: "open", url: "https://checkout.stripe.com/x" });
    expect(checkoutOutcome(504, { error: "x" })).toEqual({ to: "not_opened" });
    expect(checkoutOutcome(418, null)).toEqual({ to: "reread" });
  });
});

describe("5b's note to 4b (sessionStorage)", () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };

  it("4b shows the lines once: a reload (a second read) does not", () => {
    const s = store();
    carryNotOpened(s, "c9", 1_000);
    expect(takeNotOpened(s, "c9", 2_000)).toBe(true);
    expect(takeNotOpened(s, "c9", 2_100)).toBe(false);
    expect(s.m.size).toBe(0);
  });

  it("another case's 4b, or a late visit, shows nothing, and the note is gone either way", () => {
    const s = store();
    carryNotOpened(s, "c9", 1_000);
    expect(takeNotOpened(s, "c8", 2_000)).toBe(false);
    expect(takeNotOpened(s, "c9", 2_000)).toBe(false);
    carryNotOpened(s, "c9", 1_000);
    expect(takeNotOpened(s, "c9", 31_000)).toBe(false);
    expect(s.m.size).toBe(0);
  });

  it("a storage that refuses: no lines, no throw", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} };
    expect(() => carryNotOpened(broken, "c9", 1)).not.toThrow();
    expect(takeNotOpened(broken, "c9", 2)).toBe(false);
  });
});

describe("the button (PayAgain)", () => {
  const src = readFileSync("src/components/snap/PayAgain.tsx", "utf8");
  it("clears the lines before a new try, keeps focus (aria-disabled, never disabled), and holds the lines in one status region", () => {
    expect(src.indexOf("setFailed(false)")).toBeGreaterThan(src.indexOf("async function go()"));
    expect(src.indexOf("setFailed(false)")).toBeLessThan(src.indexOf("await askCheckout"));
    expect(src).not.toMatch(/[^-]disabled=\{/);
    expect(src.match(/role="status"/g)).toHaveLength(1);
  });
  it("4b shows, 5b carries, Case review neither", () => {
    expect(readFileSync("src/components/snap/PayForScan.tsx", "utf8")).toContain('notOpened="show"');
    expect(readFileSync("src/app/(caregiver)/case/[id]/pay/page.tsx", "utf8")).toContain('notOpened="carry"');
    expect(readFileSync("src/app/(caregiver)/pay/return/page.tsx", "utf8")).not.toContain("notOpened");
  });
});
