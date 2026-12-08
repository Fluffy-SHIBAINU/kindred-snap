import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmFinding, deliverResponse, dismissFinding, editField, recordConfirmed } from "@/app/staff/cases/[id]/actions";
import { MemoryStore, type Store } from "@/lib/adapters/store";

/**
 * The staff case actions, called as Next calls them. Staff is the STAFF_BYPASS switch; the store is the in-memory one.
 * Known failures come back to the tab as a message, anything else surfaces as the error it is.
 */

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// never a real Supabase client: the tests do not touch the network
vi.mock("@/lib/server/supabaseAuth", () => ({ supabaseSession: async () => null, getViewer: async () => null }));

const ENV = ["STAFF_BYPASS", "DEMO_CONTROLS"] as const;
const saved: Record<string, string | undefined> = {};

/** What an action did: returned, the not-available page, or a redirect to a path. */
async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return "rendered";
  } catch (e) {
    const digest = String((e as { digest?: unknown }).digest ?? "");
    if (digest.endsWith(";404")) return "not-found";
    if (digest.startsWith("NEXT_REDIRECT;")) return "redirect:" + digest.split(";")[2];
    throw e;
  }
}

/** The path and query of a `redirect:<path>` outcome. */
const target = (result: string) => {
  expect(result.startsWith("redirect:")).toBe(true);
  return new URL(result.slice("redirect:".length), "http://x");
};

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

let store: Store;

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  const g = globalThis as typeof globalThis & { __snapSeeded?: Promise<void> };
  store = new MemoryStore();
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
});

describe("without the staff switch", () => {
  it.each([
    ["editField", editField],
    ["confirmFinding", confirmFinding],
    ["dismissFinding", dismissFinding],
    ["deliverResponse", deliverResponse],
    ["recordConfirmed", recordConfirmed],
  ])("%s is not found", async (_name, action) => {
    delete process.env.STAFF_BYPASS;
    expect(await outcome(() => action(form({ caseId: "c1" })))).toBe("not-found");
  });
});

describe("as staff", () => {
  beforeEach(() => {
    process.env.STAFF_BYPASS = "1";
  });

  it("recordConfirmed without a basis document comes back to the resolution tab with a message", async () => {
    const url = target(await outcome(() => recordConfirmed(form({ caseId: "c1", basisDocumentId: "", newBalance: "100.00" }))));
    expect(url.pathname).toBe("/staff/cases/c1");
    expect(url.searchParams.get("tab")).toBe("resolution");
    // the guard's own message: the empty store would give "No case c1" without it
    expect(url.searchParams.get("error")).toContain("Choose the basis document");
  });

  it("deliverResponse with demo controls off comes back to the actions tab and says so", async () => {
    delete process.env.DEMO_CONTROLS;
    const url = target(await outcome(() => deliverResponse(form({ caseId: "c1" }))));
    expect(url.pathname).toBe("/staff/cases/c1");
    expect(url.searchParams.get("tab")).toBe("actions");
    expect(url.searchParams.get("error")).toContain("Demo controls are off");
  });

  it("dismissFinding without a reason comes back to the findings tab with a message", async () => {
    const url = target(await outcome(() => dismissFinding(form({ caseId: "c1", findingId: "f1", reason: "" }))));
    expect(url.pathname).toBe("/staff/cases/c1");
    expect(url.searchParams.get("tab")).toBe("findings");
    // the guard's own message: the empty store would give "No finding f1 on case c1" without it
    expect(url.searchParams.get("error")).toContain("A reason is required");
  });

  it("an unknown store failure is thrown as it is, not turned into a redirect", async () => {
    const get = vi.spyOn(store.findings, "get").mockRejectedValue(new Error("boom"));
    const thrown = await confirmFinding(form({ caseId: "c1", findingId: "f1" })).then(
      () => null,
      (e: unknown) => e,
    );
    expect(get).toHaveBeenCalledWith("f1");
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe("boom");
    expect(String((thrown as { digest?: unknown }).digest ?? "")).not.toMatch(/^NEXT_REDIRECT;/);
  });
});
