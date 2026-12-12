import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ResultPage from "@/app/(caregiver)/case/[id]/result/page";
import { SyntheticBlueButton } from "@/lib/adapters/claims/synthetic";
import { MemoryStore, type Store } from "@/lib/adapters/store";
import { TRANSITIONS, type CaseState } from "@/lib/case/state";
import { loadCaseFixture } from "@/lib/fixtures";
import { riverbendPolicy, runInvestigation } from "@/lib/pipeline";
import { caseTile, resultScreen, tileStatus } from "@/lib/server/screens";
import type { Case } from "@/lib/types";

/**
 * What the case screens say (the twelve spots approved 2026-12-11): the matched bill's help-program line (spot 2), the
 * estimate note (spot 3) and the status line on a case tile (spot 6).
 */

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ host: "snap.kindred-ai.dev" }),
}));
// the page's client parts (FreshOnReturn) ask for the router; a static render has none
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
const OWNER = "kindred:user-a";
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => ({ id: OWNER, role: "helper" }) }));

const T0 = "2026-11-09T05:00:00.000Z";
let store: Store;

/** A copy of a fixture case for OWNER, run to `ready_to_send` at a yearly income for one person. */
async function readyCase(fixture: string, id: string, annualCents: number) {
  const fx = loadCaseFixture(fixture);
  await store.cases.put({
    ...fx.case, id, code: `SNAP-${id.slice(-6).toUpperCase()}`, ownerId: OWNER, steps: [],
    consent: { caseId: id, grantedAt: T0, grantedBy: OWNER, role: "helper", scope: "investigate_and_prepare" },
    income: { annualCents, householdSize: 1, source: "typed" },
  });
  for (const d of fx.documents) await store.documents.put({ ...d, id: `${id}-${d.kind}`, caseId: id });
  await runInvestigation(store, id, { claims: new SyntheticBlueButton(), policyFor: async () => riverbendPolicy(), now: () => T0 });
  expect((await store.cases.get(id))!.state).toBe("ready_to_send");
}

const html = async (id: string) => renderToStaticMarkup(await ResultPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
const STILL_QUALIFY = "You may still qualify for";

beforeEach(() => {
  process.env.STAFF_BYPASS = "0";
  store = new MemoryStore();
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
});

describe("a bill that matches Medicare (spot 2)", () => {
  it("with a help-program letter: says the person may still qualify, without the due date in front", async () => {
    await readyCase("edge-no-discrepancy", "match-letter", 2200000);
    const r = await resultScreen("match-letter", {});
    expect(r.discrepancy).toBeNull();
    expect(r.helpProgramLetter).toBe(true);
    const page = await html("match-letter");
    expect(page).toContain(`${STILL_QUALIFY} ${r.hospitalName}`);
    expect(page).not.toMatch(/Due [A-Z][a-z]{2} \d+\. You may still qualify/);
    expect(page).not.toContain("does not apply at this income");
  });

  it("without a letter: no help-program line, and nothing about eligibility", async () => {
    await readyCase("edge-no-discrepancy", "match-none", 10000000);
    const r = await resultScreen("match-none", {});
    expect(r.letters).toEqual([]);
    expect(r.helpProgramLetter).toBe(false);
    const page = await html("match-none");
    expect(page).not.toContain(STILL_QUALIFY);
    expect(page).toContain("Nothing to send. The bill agrees with the notice.</p>");
    expect(page).not.toContain("does not apply at this income");
  });
});

describe("the estimate note (spot 3)", () => {
  it("a discount of the whole balance drops ' off {balance}'", async () => {
    await readyCase("main", "main-free", 1000000);
    expect((await resultScreen("main-free", {})).estimate!.note).toMatch(/ decides\. \$240\.00 removed \+ \$226\.00 off\.$/);
    await readyCase("edge-no-discrepancy", "match-free", 2200000);
    expect((await resultScreen("match-free", {})).estimate!.note).toMatch(/ decides\. \$76\.00 off\.$/);
  });

  it("a partial discount keeps what it is off", async () => {
    await readyCase("main", "main-part", 3756000);
    expect((await resultScreen("main-part", {})).estimate!.note).toMatch(/ decides\. \$240\.00 removed \+ \$169\.50 off \$226\.00\.$/);
  });
});

describe("the status line on a case tile (spot 6)", () => {
  const expected: Record<CaseState, string | null> = {
    created: null,
    reading: "We’re on it",
    comparing: "We’re on it",
    checking_assistance: "We’re on it",
    drafting: "We’re on it",
    unreadable: "We couldn’t read that photo",
    needs_notice: "We need Medicare’s notice",
    connector_unavailable: "Medicare isn’t responding right now",
    needs_review: "Waiting for a billing specialist",
    ready_to_send: "Ready for you",
    sent: "You will hear back in 2 to 4 weeks",
    responded: "Riverbend Community Hospital answered",
    resolved: "Case closed",
    closed: "Case closed",
    scanned: null,
    review_ready: null,
  };

  it("maps every case state to its approved line", () => {
    const states = Object.keys(TRANSITIONS) as CaseState[];
    expect(states.sort()).toEqual((Object.keys(expected) as CaseState[]).sort());
    for (const state of states) expect(tileStatus({ state, hospitalName: "Riverbend Community Hospital" })).toBe(expected[state]);
  });

  it("travels on the tile the server sends both apps", () => {
    const c = { ...loadCaseFixture("main").case, state: "needs_notice" } as Case;
    expect(caseTile(c).status).toBe("We need Medicare’s notice");
  });
});
