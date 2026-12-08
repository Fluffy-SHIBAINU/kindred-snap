import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), connection: async () => {} }));
// the request's cookies: a walk case is only built for a browser that already has its visitor id
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));

// redirect() throws in Next; here it throws the target so a test can read where the visitor was sent
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url }); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

import { setIncomeAndStart } from "@/app/(caregiver)/case/[id]/income/actions";
import { getServerStore } from "@/lib/server/store";
import { parseWalkHints } from "@/lib/server/walk";

const g = globalThis as typeof globalThis & { __snapStore?: unknown; __snapSeeded?: unknown };

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if ((e as { url?: string }).url) return (e as { url: string }).url;
    throw e;
  }
  throw new Error("expected a redirect");
}

/** The income form as the page posts it: the field names `caseId`, `income` and `household` are the contract. */
function form(id: string, income: string, household: string): FormData {
  const fd = new FormData();
  fd.set("caseId", id);
  fd.set("income", income);
  fd.set("household", household);
  return fd;
}

beforeEach(() => {
  jar.clear();
  g.__snapStore = undefined;
  g.__snapSeeded = undefined;
  jar.set("snap_visitor", "11111111-1111-4111-8111-111111111111");
});

// Every value here differs from the fallback (3756000 cents, household 1): a renamed or dropped field shows as the fallback and fails.
describe("the income form on a walk case", () => {
  it("carries the typed income and household into the redirect and the stored case", async () => {
    const id = "walk-TEST02";
    const url = new URL(await redirectOf(setIncomeAndStart(form(id, "20,000", "3"))), "http://x");

    expect(url.pathname).toBe(`/case/${id}/working`);
    expect(parseWalkHints(Object.fromEntries(url.searchParams))).toEqual({ incomeCents: 2000000, householdSize: 3 });

    const c = await (await getServerStore()).cases.get(id);
    expect(c?.income).toMatchObject({ annualCents: 2000000, householdSize: 3 });
    expect(c?.state).not.toBe("created");
  });

  it("falls back to a household of 1 when the number is out of range, keeping the typed income", async () => {
    const id = "walk-TEST03";
    const url = new URL(await redirectOf(setIncomeAndStart(form(id, "20,000", "99"))), "http://x");

    expect(parseWalkHints(Object.fromEntries(url.searchParams))).toEqual({ incomeCents: 2000000, householdSize: 1 });
  });
});
