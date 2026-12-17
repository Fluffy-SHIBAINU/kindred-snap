import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/cases/[id]/[name]/route";
import { GET as hospitalsGet } from "@/app/api/v1/hospitals/route";
import { POST as resumePost } from "@/app/api/v1/resume/route";
import { POST as scanPost } from "@/app/api/v1/scan/route";
import { MemoryStore, seedDemo, type Store } from "@/lib/adapters/store";
import { FakeWaive, syntheticSheet, type FakeAnswer } from "@/lib/adapters/waive";
import { investigationAllowed, InvestigationLocked, runInvestigation } from "@/lib/pipeline";
import { SyntheticBlueButton } from "@/lib/adapters/claims/synthetic";
import { fastScanPagesOn, readAnswers, runScan, startScan, type ScanAnswers } from "@/lib/server/scan";
import { saveAnswers } from "@/app/(caregiver)/scan/actions";
import { ownCases } from "@/lib/server/access";
import { caseTile, pickerScreen } from "@/lib/server/screens";
import type { Case } from "@/lib/types";

/**
 * Fast Scan on the server (PR 3a): the switch, the case from the picker, the scan through the cleared list and Waive,
 * the stored answer, the `open` row and the outcome record; the API routes behind the switch and sign-in; and the
 * investigation lock. Synthetic sheets only (FakeWaive); the hospital numbers come from the public hospital file.
 */

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ host: "snap.kindred-ai.dev" }),
}));
const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null }));
vi.mock("@/lib/server/supabaseAuth", async (original) => ({ ...(await original<object>()), getViewer: async () => session.viewer }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), refresh: () => {} }));
// The real cleared list is not used; the routes here read this test's list. sheetGate itself is not changed.
const cleared = vi.hoisted(() => ({ list: [] as Array<{ ccn: string; version: number; insuredQuoteChecked?: true }> }));
vi.mock("@/lib/cleared", async (original) => {
  const real = await original<typeof import("@/lib/cleared")>();
  return { ...real, get CLEARED() { return cleared.list; } };
});

// Fictional hospitals for the synthetic sheets, so no invented policy sits beside a real hospital's name or number. The
// picker's search still reads the real file.
const FICTIONAL = vi.hoisted(() => ({
  "990001": { ccn: "990001", name: "Synthetic Test Hospital", city: "Testville", state: "WA" },
  "990002": { ccn: "990002", name: "Second Synthetic Hospital", city: "Testville", state: "WA" },
}) as Record<string, { ccn: string; name: string; city: string; state: string }>);
vi.mock("@/lib/hospitals", async (original) => {
  const real = await original<typeof import("@/lib/hospitals")>();
  return { ...real, hospitalByCcn: (ccn: string) => FICTIONAL[ccn] ?? real.hospitalByCcn(ccn) };
});

const OWNER = "kindred:user-a";
const OTHER = "kindred:user-b";
const WA = "990001";
const WA2 = "990002";
const BASE = "http://localhost:3000";
const T0 = "2026-12-12T00:00:00.000Z";

let store: Store;
let waive: FakeWaive;
const as = (id: string | null) => {
  jar.clear();
  session.viewer = id ? { id, role: "helper" } : null;
};

/** A synthetic sheet: free care to 200%, a 50% band 200-400%; `extra` adds to the eligibility section. */
function sheet(version: number, extra: Record<string, unknown> = {}, programs?: unknown): FakeAnswer {
  const body = syntheticSheet(WA, version, "WA") as Record<string, unknown> & { eligibility: Record<string, unknown> };
  body.eligibility = {
    free_care_max_fpl: { value: "200", quote: "Free care up to 200%." },
    discount_tiers: { value: [{ min_fpl_exclusive: "200", max_fpl_inclusive: "400", discount_percent: 50 }], quote: "50% from 201% to 400%." },
    ...extra,
  };
  if (programs !== undefined) body.programs = programs;
  return { body };
}

function useWaive(answers: Record<string, FakeAnswer>) {
  waive = new FakeWaive(answers);
  (globalThis as { __snapWaive?: unknown }).__snapWaive = waive;
}

const answers = (over: Partial<ScanAnswers> = {}): ScanAnswers => ({ householdSize: 1, annualCents: 4_800_000, homeState: "WA", insurance: "yes", programs: [], balanceCents: null, ...over });
const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const QUESTIONS = { income: "48,000", household: "1", state: "WA", insurance: "yes", program: "none" };
/** PAYMENTS_SCAN=test with everything it needs to take a payment (fake values; no Stripe call is made in this file). */
const PAY_TEST = { PAYMENTS_SCAN: "test", STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: "whsec_fake_for_tests", STRIPE_PRICE_FAST_SCAN: "price_fake_scan" };
const post = (path: string, body?: FormData) => new NextRequest(BASE + path, { method: "POST", body });
const get = (path: string) => new NextRequest(BASE + path);
const ctx = (id: string, name: string) => ({ params: Promise.resolve({ id, name }) });
const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });

async function newScanCase(ccn = WA): Promise<Case> {
  const r = await startScan(store, OWNER, ccn, { waive, cleared: cleared.list, now: () => T0 });
  if (!r.ok) throw new Error(r.reason);
  return (await store.cases.get(r.caseId))!;
}

beforeEach(async () => {
  for (const k of ["FAST_SCAN", "PAYMENTS_SCAN", "STAFF_BYPASS", "DEMO_CONTROLS", "KINDRED_AUTH_BYPASS", ...Object.keys(PAY_TEST)]) delete process.env[k];
  process.env.FAST_SCAN = "on";
  store = new MemoryStore();
  await seedDemo(store);
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  cleared.list = [{ ccn: WA, version: 3 }];
  useWaive({ [WA]: sheet(3) });
  as(OWNER);
});
afterEach(() => {
  for (const k of ["FAST_SCAN", ...Object.keys(PAY_TEST)]) delete process.env[k];
  delete (globalThis as { __snapWaive?: unknown }).__snapWaive;
});

describe("starting a case from the picker", () => {
  it("a cleared hospital Waive serves at the cleared version: a new case in created, owned, with no name", async () => {
    const c = await newScanCase();
    expect(c).toMatchObject({ state: "created", ownerId: OWNER, patientName: "", hospitalName: "Synthetic Test Hospital", hospitalCcn: WA, income: null });
    expect(c.eligibility).toMatchObject({ basis: "waive", hospitalCcn: WA, status: "unknown" });
    expect(c.eligibility?.scan).toBeUndefined();
  });

  it("a hospital Snap may not answer from gets 6f at once: no case, no row (plan 1.3)", async () => {
    const before = (await store.cases.list()).length;
    const notCleared = await startScan(store, OWNER, WA2, { waive, cleared: cleared.list });
    expect(notCleared).toMatchObject({ ok: false, reason: "not_cleared", answer: { key: "cant", bodyKey: "cant.body", footKey: "cant.nothingCharged" } });
    expect(waive.asked).toEqual([]); // off the list: Waive is not even asked
    useWaive({ [WA]: "unreachable" });
    expect(await startScan(store, OWNER, WA, { waive, cleared: cleared.list })).toMatchObject({ ok: false, reason: "waive_unreachable", answer: { key: "unreachable", titleKey: "unreachable.title" } });
    useWaive({ [WA]: sheet(4) });
    expect(await startScan(store, OWNER, WA, { waive, cleared: cleared.list })).toMatchObject({ ok: false, reason: "version_mismatch", answer: { key: "cant" } });
    expect(await startScan(store, OWNER, "ZZZZZZ", { waive, cleared: cleared.list })).toMatchObject({ ok: false, hospital: null, reason: "unknown_hospital" });
    useWaive({ [WA]: sheet(3, { discount_tiers: { value: "not a list" } }) });
    expect(await startScan(store, OWNER, WA, { waive, cleared: cleared.list })).toMatchObject({ ok: false, reason: "sheet_unreadable", answer: { key: "unreachable" } });
    expect((await store.cases.list()).length).toBe(before);
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);
  });
});

describe("the scan", () => {
  it("stores a 6a answer, moves the case to scanned and writes one used open row, free (A14)", async () => {
    const c = await newScanCase();
    const r = await runScan(store, c, answers({ annualCents: 4_800_000 }), { waive, cleared: cleared.list, now: () => T0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.c.state).toBe("scanned");
    expect(r.stored).toMatchObject({ answer: { key: "likely", screen: "6a", bodyKey: "likely.body", usesScan: true }, reason: "discount", ccn: WA, sheetVersion: 3 });
    expect(r.c.eligibility).toMatchObject({ basis: "waive", status: "discount", discountPercent: 50, quote: "50% from 201% to 400%." });
    expect(r.c.income).toMatchObject({ annualCents: 4_800_000, householdSize: 1, homeState: "WA", insurance: "yes", programs: [] });
    const rows = await store.purchases.forAccount(OWNER);
    expect(rows).toEqual([expect.objectContaining({ kind: "fast_scan", source: "open", status: "paid", amountCents: 0, livemode: false, caseId: c.id, usedAt: T0, hospitalCcn: WA, sheetVersion: "3" })]);
    // nothing for a later claim to take
    expect(await store.purchases.claimScan(OWNER, "another-case", false)).toBeNull();
  });

  it("records every outcome with its reason, the hospital and the sheet version, and no income or name (A15)", async () => {
    const c = await newScanCase();
    await runScan(store, c, answers(), { waive, cleared: cleared.list, now: () => T0 });
    const events = (await store.audit(c.id)).filter((e) => e.action === "scan.answered");
    expect(events.map((e) => e.details)).toEqual([{ answer: "likely", reason: "discount", ccn: WA, sheetVersion: 3 }]);
  });

  it("a re-run stores the new answer and writes no second row", async () => {
    const c = await newScanCase();
    const first = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    if (!first.ok) throw new Error(first.error);
    const again = await runScan(store, first.c, answers({ annualCents: 2_000_000 }), { waive, cleared: cleared.list });
    if (!again.ok) throw new Error(again.error);
    expect(again.c.state).toBe("scanned");
    expect(again.stored.answer.bodyKey).toBe("likely.body.freeCare");
    expect(await store.purchases.forAccount(OWNER)).toHaveLength(1);
  });

  it("an answer that uses nothing writes no row (A5)", async () => {
    useWaive({ [WA]: sheet(3, { discount_tiers: { value: [{ min_fpl_exclusive: "250", max_fpl_inclusive: "400", discount_percent: 50 }] } }) });
    const c = await newScanCase();
    const r = await runScan(store, c, answers({ annualCents: 3_600_000 }), { waive, cleared: cleared.list });
    expect(r.ok && r.stored.answer).toMatchObject({ key: "silent", bodyKey: "silent.body.gap.between", usesScan: false });
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);
  });

  it("Medicaid or QMB answers 6g before any sheet is read, row written or pay step, and uses no scan (A8)", async () => {
    process.env.PAYMENTS_SCAN = "test";
    for (const [program, titleKey, bodyKey] of [["qmb", "qmb.title", "qmb.body"], ["medicaid", "qmb.title.medicaid", "qmb.body.medicaid"]] as const) {
      const c = await newScanCase();
      waive.asked.length = 0;
      const r = await runScan(store, c, answers({ programs: [program, "snap"] }), { waive, cleared: cleared.list });
      if (!r.ok) throw new Error(r.error);
      expect(r.stored).toMatchObject({ answer: { key: "qmb", screen: "6g", titleKey, bodyKey, usesScan: false, caseReview: false }, sheetVersion: null });
      expect(waive.asked).toEqual([]);
    }
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);
  });

  it("with PAYMENTS_SCAN on but no way to take a payment (no price, key or webhook secret): no free scan either, nothing runs and nothing changes", async () => {
    process.env.PAYMENTS_SCAN = "test";
    const c = await newScanCase();
    waive.asked.length = 0;
    expect(await runScan(store, c, answers(), { waive, cleared: cleared.list })).toEqual({ ok: false, error: "payment_needed" });
    expect(waive.asked).toEqual([]);
    expect((await store.cases.get(c.id))!.state).toBe("created");
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);
  });

  it("A14: with PAYMENTS_SCAN off (or unset), every scan is free: each case writes its own used open row, and no free row is written", async () => {
    for (const env of [{ ...PAY_TEST, PAYMENTS_SCAN: "off" }, { ...PAY_TEST, PAYMENTS_SCAN: undefined }]) {
      store = new MemoryStore();
      for (let i = 0; i < 2; i++) {
        const c = await newScanCase();
        const r = await runScan(store, c, answers(), { waive, cleared: cleared.list, env, now: () => T0 });
        expect(r.ok && r.stored.answer.key).toBe("likely");
      }
      const rows = await store.purchases.forAccount(OWNER);
      expect(rows.map((p) => [p.source, p.livemode, p.status, p.amountCents, Boolean(p.caseId), p.usedAt])).toEqual([["open", false, "paid", 0, true, T0], ["open", false, "paid", 0, true, T0]]);
    }
  });

  it("A1 on the scan path: with PAYMENTS_SCAN on, the first case's 6a uses the free scan; the next case is payment_needed and nothing runs", async () => {
    const c1 = await newScanCase();
    const r = await runScan(store, c1, answers(), { waive, cleared: cleared.list, env: PAY_TEST, now: () => T0 });
    expect(r.ok && r.stored.answer.key).toBe("likely");
    expect(await store.purchases.forAccount(OWNER)).toEqual([expect.objectContaining({ source: "free", livemode: false, status: "paid", amountCents: 0, caseId: c1.id, usedAt: T0 })]);
    // a re-run on the same case keeps its scan and writes nothing more
    expect((await runScan(store, r.ok ? r.c : c1, answers({ annualCents: 2_000_000 }), { waive, cleared: cleared.list, env: PAY_TEST })).ok).toBe(true);
    const c2 = await newScanCase();
    waive.asked.length = 0;
    expect(await runScan(store, c2, answers(), { waive, cleared: cleared.list, env: PAY_TEST })).toEqual({ ok: false, error: "payment_needed" });
    expect(waive.asked).toEqual([]);
    expect((await store.cases.get(c2.id))!.state).toBe("created");
    expect(await store.purchases.forAccount(OWNER)).toHaveLength(1);
  });

  it("A5: can't check, unreachable and the policy doesn't say use nothing; the scan claimed for them goes back to the account", async () => {
    const silentSheet = sheet(3, { discount_tiers: { value: [{ min_fpl_exclusive: "250", max_fpl_inclusive: "400", discount_percent: 50 }] } });
    const cases: Array<[FakeAnswer | "unreachable", string, readonly { ccn: string; version: number }[]]> = [
      [silentSheet, "silent", cleared.list],
      ["unreachable", "unreachable", cleared.list],
      [sheet(4), "cant", cleared.list],
    ];
    const serve = useWaive; // not a React hook: the name only starts with "use"
    for (const [served, key, list] of cases) {
      serve({ [WA]: sheet(3) });
      const c = await newScanCase();
      serve({ [WA]: served });
      const r = await runScan(store, c, answers({ annualCents: 3_600_000 }), { waive, cleared: list, env: PAY_TEST, now: () => T0 });
      expect(r.ok && [r.stored.answer.key, r.stored.answer.usesScan]).toEqual([key, false]);
      const [free] = await store.purchases.forAccount(OWNER);
      expect(free).toMatchObject({ source: "free", status: "paid" });
      expect(free.caseId).toBeUndefined();
      expect(free.usedAt).toBeUndefined();
    }
    // the free scan is still the account's: the next real answer uses it
    useWaive({ [WA]: sheet(3) });
    const c = await newScanCase();
    expect((await runScan(store, c, answers(), { waive, cleared: cleared.list, env: PAY_TEST, now: () => T0 })).ok).toBe(true);
    expect(await store.purchases.forAccount(OWNER)).toEqual([expect.objectContaining({ source: "free", caseId: c.id, usedAt: T0 })]);
  });

  it("A8 with payments on: Medicaid or QMB claims nothing and writes no row", async () => {
    const c = await newScanCase();
    const r = await runScan(store, c, answers({ programs: ["qmb"] }), { waive, cleared: cleared.list, env: PAY_TEST });
    expect(r.ok && r.stored.answer.key).toBe("qmb");
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);
  });

  it("A13: deleting a case gives back its claimed, unused scan; a used one stays used", async () => {
    const { deleteCase } = await import("@/lib/caseFlow");
    const helper = { id: OWNER, role: "helper" as const };
    const c = await newScanCase();
    const claimed = await import("@/lib/server/scanEntitlement").then((m) => m.claimScanFor(store.purchases, OWNER, c.id, false, T0));
    if (!claimed.ok) throw new Error("no scan");
    await deleteCase(store, c.id, helper, T0);
    expect((await store.purchases.get(claimed.scan.id))?.caseId).toBeUndefined();
    const done = await newScanCase();
    const r = await runScan(store, done, answers(), { waive, cleared: cleared.list, env: PAY_TEST, now: () => T0 });
    expect(r.ok).toBe(true);
    await deleteCase(store, done.id, helper, T0);
    expect(await store.purchases.get(claimed.scan.id)).toMatchObject({ caseId: done.id, usedAt: T0 });
  });

  it("the sheet's programs reach the rules: SNAP on a presumptive list gives W3", async () => {
    useWaive({ [WA]: sheet(3, {}, { presumptive: { value: ["SNAP"], quote: "People on SNAP qualify." } }) });
    const c = await newScanCase();
    const r = await runScan(store, c, answers({ annualCents: 9_000_000, programs: ["snap"] }), { waive, cleared: cleared.list });
    expect(r.ok && r.stored).toMatchObject({ answer: { key: "likely", bodyKey: "likely.body.program" }, reason: "free_care", evidence: [{ path: "programs.presumptive", quote: "People on SNAP qualify." }] });
  });

  it("the insured exclusion lowers likely only when the cleared entry says its quote was checked", async () => {
    useWaive({ [WA]: sheet(3, { insured_patients_covered: { value: false, quote: "Insured patients are not covered." } }) });
    const c = await newScanCase();
    const unchecked = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    expect(unchecked.ok && unchecked.stored.answer).toMatchObject({ key: "likely", reasons: [] });
    const checked = await runScan(store, c, answers(), { waive, cleared: [{ ccn: WA, version: 3, insuredQuoteChecked: true }] });
    expect(checked.ok && checked.stored.answer).toMatchObject({ key: "possible", reasons: ["possible.body.insuredExcluded"] });
  });

  it("insurance No with a full-charges band: 6a; Not sure: 6b with W6", async () => {
    useWaive({ [WA]: sheet(3, { discount_tiers: { value: [{ min_fpl_exclusive: "200", max_fpl_inclusive: "400", discount_percent: 50, applies_to: "gross_charges" }] } }) });
    const c = await newScanCase();
    const no = await runScan(store, c, answers({ insurance: "no" }), { waive, cleared: cleared.list });
    expect(no.ok && no.stored.answer).toMatchObject({ key: "likely", reasons: [] });
    const notSure = await runScan(store, c, answers({ insurance: "not_sure" }), { waive, cleared: cleared.list });
    expect(notSure.ok && notSure.stored.answer).toMatchObject({ key: "possible", reasons: ["possible.body.bandLimit.fullCharges"] });
    const yes = await runScan(store, c, answers({ insurance: "yes" }), { waive, cleared: cleared.list });
    expect(yes.ok && yes.stored.answer).toMatchObject({ key: "possible", reasons: ["possible.body.insuredShare"] });
  });

  it("names residency states in full (W15), and stores the facts the lines name", async () => {
    useWaive({ [WA]: sheet(3, { residency: { value: ["WA", "OR"] }, uninsured_discount: { value: [{ discount_percent: 40, care: "inpatient" }] } }) });
    const c = await newScanCase();
    const r = await runScan(store, c, answers({ homeState: "ID" }), { waive, cleared: cleared.list });
    expect(r.ok && r.stored).toMatchObject({ answer: { key: "none", bodyKey: "none.body.residency" }, facts: { residencyStates: ["Washington", "Oregon"], uninsured: [{ discountPercent: 40, care: "inpatient" }] } });
  });

  it("a sheet that changed, or that Waive cannot serve, between the pick and the scan: 6f, nothing used", async () => {
    const c = await newScanCase();
    useWaive({ [WA]: sheet(4) });
    const changed = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    expect(changed.ok && changed.stored).toMatchObject({ answer: { key: "cant" }, reason: "version_mismatch", sheetVersion: null });
    useWaive({ [WA]: "error" });
    const broken = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    expect(broken.ok && broken.stored).toMatchObject({ answer: { key: "unreachable", bodyKey: "unreachable.body" }, reason: "waive_error" });
    useWaive({ [WA]: sheet(3, { discount_tiers: { value: "not a list" } }) });
    const unreadable = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    expect(unreadable.ok && unreadable.stored).toMatchObject({ answer: { key: "unreachable" }, reason: "sheet_unreadable" });
    expect(await store.purchases.forAccount(OWNER)).toEqual([]);
  });

  it("a cleared sheet with no income rules: W18 at the picker, with no case; after the questions if it changed since", async () => {
    const body = syntheticSheet(WA, 3, "WA") as Record<string, unknown>;
    body.eligibility = { asset_test: { value: true } };
    const before = (await store.cases.list()).length;
    useWaive({ [WA]: { body } });
    expect(await startScan(store, OWNER, WA, { waive, cleared: cleared.list })).toMatchObject({ ok: false, reason: "no_income_rules", answer: { key: "cant", bodyKey: "cant.body.noIncomeRules" } });
    expect((await store.cases.list()).length).toBe(before);
    useWaive({ [WA]: sheet(3) });
    const c = await newScanCase();
    useWaive({ [WA]: { body } });
    const r = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    expect(r.ok && r.stored.answer).toMatchObject({ key: "cant", bodyKey: "cant.body.noIncomeRules", usesScan: false });
  });

  it("a sheet with programs only still asks the questions: a SNAP answer decides it", async () => {
    const body = syntheticSheet(WA, 3, "WA") as Record<string, unknown>;
    body.eligibility = {};
    body.programs = { presumptive: { value: ["SNAP"] } };
    useWaive({ [WA]: { body } });
    const c = await newScanCase();
    expect((await runScan(store, c, answers({ programs: ["snap"] }), { waive, cleared: cleared.list })).ok && (await store.cases.get(c.id))!.eligibility?.scan?.answer.key).toBe("likely");
    const none = await runScan(store, c, answers(), { waive, cleared: cleared.list });
    expect(none.ok && none.stored.answer.bodyKey).toBe("cant.body.noIncomeRules");
  });

  it("refuses a case that did not start from the picker", async () => {
    const demo = (await store.cases.get("demo"))!;
    expect(await runScan(store, demo, answers(), { waive, cleared: cleared.list })).toEqual({ ok: false, error: "not_a_scan_case" });
  });
});

describe("the questions form", () => {
  it("reads every answer, the programs as a list and the balance as optional", () => {
    expect(readAnswers(form({ ...QUESTIONS, program: ["snap", "qmb"], balance: "1,240.50" }))).toEqual({
      ok: true, answers: { householdSize: 1, annualCents: 4_800_000, homeState: "WA", insurance: "yes", programs: ["snap", "qmb"], balanceCents: 124_050 },
    });
    expect(readAnswers(form(QUESTIONS))).toMatchObject({ ok: true, answers: { programs: [], balanceCents: null } });
  });

  it.each([
    [{ income: "" }, "income"],
    [{ household: "0" }, "household"],
    [{ household: "21" }, "household"],
    [{ state: "PR" }, "state"],
    [{ state: "" }, "state"],
    [{ insurance: "maybe" }, "insurance"],
    [{ insurance: "" }, "insurance"],
    [{ program: "wic" }, "answers"],
    [{ balance: "lots" }, "balance"],
  ])("refuses %j", (over, error) => {
    expect(readAnswers(form({ ...QUESTIONS, ...over }))).toEqual({ ok: false, error });
  });
});

describe("the API, switch on", () => {
  it("picks, asks, scans and shows the answer, by key, for the owner", async () => {
    // the picker searches the real hospital file
    const hospitals = await bodyOf(await hospitalsGet(get("/api/v1/hospitals?q=arbor%20morton")));
    expect(hospitals).toMatchObject({ status: 200, body: { screen: "picker", hospitals: [{ ccn: "501319", city: "MORTON", state: "WA" }] } });

    const started = await bodyOf(await scanPost(post("/api/v1/scan", form({ ccn: WA }))));
    expect(started.status).toBe(200);
    const id = /^\/case\/([^/]+)\/questions$/.exec(started.body.next)![1];

    expect(await bodyOf(await caseGet(get(`/api/v1/cases/${id}/case`), ctx(id, "case")))).toEqual({ status: 200, body: { next: `/case/${id}/questions` } });
    const q = await bodyOf(await caseGet(get(`/api/v1/cases/${id}/questions?error=income`), ctx(id, "questions")));
    expect(q.body).toMatchObject({ screen: "questions", hospitalName: "Synthetic Test Hospital", error: "Enter the yearly income as a number, like 37,560." });
    // one key and one approved line per question (W32 to W35); an unknown key reads as W35
    for (const [key, line] of [
      ["state", "Choose the patient’s home state."],
      ["insurance", "Choose one answer."],
      ["balance", "Enter the balance as a number, like 1,250, or leave it empty."],
      ["answers", "Check your answers and try again."],
    ]) {
      const got = await bodyOf(await caseGet(get(`/api/v1/cases/${id}/questions?error=${key}`), ctx(id, "questions")));
      expect(got.body).toMatchObject({ errorKey: key, error: line });
    }
    const unknown = await bodyOf(await caseGet(get(`/api/v1/cases/${id}/questions?error=zzz`), ctx(id, "questions")));
    expect(unknown.body).toMatchObject({ errorKey: "answers", error: "Check your answers and try again." });
    // a bad answer sends the API to the questions with that question's key
    for (const [over, key] of [[{ state: "ZZ" }, "state"], [{ insurance: "maybe" }, "insurance"], [{ balance: "lots" }, "balance"], [{ program: "wic" }, "answers"]] as const) {
      expect(await bodyOf(await casePost(post(`/api/v1/cases/${id}/scan`, form({ ...QUESTIONS, ...over })), ctx(id, "scan")))).toEqual({ status: 200, body: { next: `/case/${id}/questions?error=${key}` } });
    }
    // the bill flow's income screen and income steps never take a Fast Scan case
    expect((await bodyOf(await caseGet(get(`/api/v1/cases/${id}/income`), ctx(id, "income")))).body).toEqual({ next: `/case/${id}/questions` });
    expect((await bodyOf(await casePost(post(`/api/v1/cases/${id}/income`, form({ income: "37,560", household: "1" })), ctx(id, "income")))).body).toEqual({ next: `/case/${id}/questions` });
    expect((await store.cases.get(id))!.consent).toBeNull();

    expect(await bodyOf(await casePost(post(`/api/v1/cases/${id}/scan`, form({ ...QUESTIONS, income: "x" })), ctx(id, "scan")))).toEqual({ status: 200, body: { next: `/case/${id}/questions?error=income` } });
    expect(await bodyOf(await casePost(post(`/api/v1/cases/${id}/scan`, form(QUESTIONS)), ctx(id, "scan")))).toEqual({ status: 200, body: { next: `/case/${id}/scan` } });

    const shown = await bodyOf(await caseGet(get(`/api/v1/cases/${id}/scan`), ctx(id, "scan")));
    expect(shown.body).toMatchObject({ screen: "scan", answer: { key: "likely", screen: "6a", bodyKey: "likely.body" }, blanks: { incomeCents: 4_800_000, people: 1, homeState: "Washington", pct: expect.any(Number), discountPercent: 50 }, sheetVersion: 3 });
    // no rendered sentence travels: the screen holds the approved lines
    expect(JSON.stringify(shown.body.answer)).not.toMatch(/ the /);
  });

  it("a hospital Snap may not answer from: 6f's answer and no case", async () => {
    expect(await bodyOf(await scanPost(post("/api/v1/scan", form({ ccn: WA2 }))))).toMatchObject({ status: 200, body: { screen: "scan", answer: { key: "cant", screen: "6f" } } });
    expect(await bodyOf(await scanPost(post("/api/v1/scan", form({ ccn: "nope" }))))).toEqual({ status: 404, body: { error: "not_found" } });
  });

  it("with PAYMENTS_SCAN on, the first case's scan is free and the next case's answers 409 with nothing changed", async () => {
    Object.assign(process.env, PAY_TEST);
    const c1 = await newScanCase();
    expect(await bodyOf(await casePost(post(`/api/v1/cases/${c1.id}/scan`, form(QUESTIONS)), ctx(c1.id, "scan")))).toEqual({ status: 200, body: { next: `/case/${c1.id}/scan` } });
    const c = await newScanCase();
    expect(await bodyOf(await casePost(post(`/api/v1/cases/${c.id}/scan`, form(QUESTIONS)), ctx(c.id, "scan")))).toEqual({ status: 409, body: { error: "payment_needed" } });
    expect((await store.cases.get(c.id))!.state).toBe("created");
  });

  it("signed out: 401 everywhere", async () => {
    const c = await newScanCase();
    as(null);
    expect((await hospitalsGet(get("/api/v1/hospitals?q=arbor"))).status).toBe(401);
    expect((await scanPost(post("/api/v1/scan", form({ ccn: WA })))).status).toBe(401);
    for (const name of ["questions", "scan"]) expect((await caseGet(get(`/api/v1/cases/${c.id}/${name}`), ctx(c.id, name))).status).toBe(401);
    expect((await casePost(post(`/api/v1/cases/${c.id}/scan`, form(QUESTIONS)), ctx(c.id, "scan"))).status).toBe(401);
  });

  it("another account: 404, and its case code opens nothing", async () => {
    const c = await newScanCase();
    as(OTHER);
    for (const name of ["case", "questions", "scan"]) expect((await caseGet(get(`/api/v1/cases/${c.id}/${name}`), ctx(c.id, name))).status).toBe(404);
    expect((await casePost(post(`/api/v1/cases/${c.id}/scan`, form(QUESTIONS)), ctx(c.id, "scan"))).status).toBe(404);
    expect((await store.cases.get(c.id))!.state).toBe("created");
    expect(await ownCases(store, { id: OTHER, role: "helper" })).toEqual([]);
  });

  it("a bill case has no Fast Scan screens", async () => {
    for (const name of ["questions", "scan"]) expect((await caseGet(get(`/api/v1/cases/demo/${name}`), ctx("demo", name))).status).toBe(404);
  });
});

describe("the switch off: Fast Scan answers as if it did not exist", () => {
  const OFF = [undefined, "", "off", "On", "ON", "true", "1", " on"];

  it.each(OFF)("FAST_SCAN=%j: every Fast Scan route is 404, signed in or not", async (value) => {
    const c = await newScanCase();
    if (value === undefined) delete process.env.FAST_SCAN;
    else process.env.FAST_SCAN = value;
    for (const who of [OWNER, null]) {
      as(who);
      expect(await bodyOf(await hospitalsGet(get("/api/v1/hospitals?q=arbor")))).toEqual({ status: 404, body: { error: "not_found" } });
      expect(await bodyOf(await scanPost(post("/api/v1/scan", form({ ccn: WA }))))).toEqual({ status: 404, body: { error: "not_found" } });
    }
    as(OWNER);
    for (const name of ["case", "questions", "scan"]) expect((await caseGet(get(`/api/v1/cases/${c.id}/${name}`), ctx(c.id, name))).status).toBe(404);
    expect((await casePost(post(`/api/v1/cases/${c.id}/scan`, form(QUESTIONS)), ctx(c.id, "scan"))).status).toBe(404);
    expect((await store.cases.get(c.id))!.state).toBe("created");
    // its tile is not listed either, and its code finds nothing
    const own = await ownCases(store, { id: OWNER, role: "helper" });
    expect(own.map((x) => x.id)).not.toContain(c.id);
    expect((await bodyOf(await resumePost(post("/api/v1/resume", form({ code: c.code })))))).toEqual({ status: 200, body: { next: "/resume?notfound=1" } });
  });

  it("existing cases keep today's screens", async () => {
    delete process.env.FAST_SCAN;
    expect((await bodyOf(await caseGet(get("/api/v1/cases/demo/case"), ctx("demo", "case")))).body).toEqual({ next: "/case/demo/income" });
  });

  it("the investigation is not locked", async () => {
    delete process.env.FAST_SCAN;
    expect(investigationAllowed({ id: "real", fixtureKey: undefined })).toBe(true);
  });
});

describe("the investigation lock (switch on)", () => {
  it("runs only for practice cases: the demo case and fixture bills (walk-throughs carry fixtureKey main)", () => {
    expect(investigationAllowed({ id: "demo", fixtureKey: undefined })).toBe(true);
    expect(investigationAllowed({ id: "walk-ABCDEF", fixtureKey: "main" })).toBe(true);
    expect(investigationAllowed({ id: "c1", fixtureKey: "main-part" })).toBe(true);
    expect(investigationAllowed({ id: "c1", fixtureKey: undefined })).toBe(false);
  });

  it("refuses a real case inside runInvestigation, so no caller can skip it, and writes nothing", async () => {
    const real: Case = { ...(await store.cases.get("demo"))!, id: "real-1", code: "SNAP-REAL11", ownerId: OWNER, fixtureKey: undefined, state: "created", income: { annualCents: 1, householdSize: 1, source: "typed" } };
    await store.cases.put(real);
    await expect(runInvestigation(store, "real-1", { claims: new SyntheticBlueButton(), policyFor: async () => null, now: () => T0 })).rejects.toBeInstanceOf(InvestigationLocked);
    expect((await store.cases.get("real-1"))!.state).toBe("created");
  });

  it("the income step sends a real case to the hospital picker (W36) with nothing written", async () => {
    const real: Case = { ...(await store.cases.get("demo"))!, id: "real-2", code: "SNAP-REAL22", ownerId: OWNER, fixtureKey: undefined, state: "created", income: null, consent: null };
    await store.cases.put(real);
    expect(await bodyOf(await casePost(post("/api/v1/cases/real-2/income", form({ income: "37,560", household: "1" })), ctx("real-2", "income")))).toEqual({ status: 200, body: { next: "/scan?from=bill" } });
    expect((await store.cases.get("real-2"))!).toMatchObject({ state: "created", income: null, consent: null });
  });

  it("while the pay step is asked for (PAYMENTS_SCAN not off) the picker does not exist, so the real case goes Home as before", async () => {
    process.env.PAYMENTS_SCAN = "test";
    const real: Case = { ...(await store.cases.get("demo"))!, id: "real-3", code: "SNAP-REAL33", ownerId: OWNER, fixtureKey: undefined, state: "created", income: null, consent: null };
    await store.cases.put(real);
    expect(await bodyOf(await casePost(post("/api/v1/cases/real-3/income", form({ income: "37,560", household: "1" })), ctx("real-3", "income")))).toEqual({ status: 200, body: { next: "/" } });
  });
});

describe("tiles", () => {
  it("a Fast Scan case's tile has no status line and no name, and points at its questions", async () => {
    const c = await newScanCase();
    expect(caseTile(c)).toMatchObject({ status: null, firstName: null, href: `/case/${c.id}/questions` });
  });
});

describe("the web pages' switch (3b)", () => {
  it("is on only while FAST_SCAN is on and scans are free", () => {
    expect(fastScanPagesOn({ FAST_SCAN: "on" })).toBe(true);
    expect(fastScanPagesOn({ FAST_SCAN: "on", PAYMENTS_SCAN: "off" })).toBe(true);
    for (const env of [{}, { FAST_SCAN: "" }, { FAST_SCAN: "ON" }, { FAST_SCAN: "1" }, { FAST_SCAN: "on", PAYMENTS_SCAN: "test" }, { FAST_SCAN: "on", PAYMENTS_SCAN: "live" }])
      expect(fastScanPagesOn(env as NodeJS.ProcessEnv)).toBe(false);
  });
  it("signed out, the picker sends to sign-in and back to the picker (Home's W28 entry); off, it is 404 first", async () => {
    as(null);
    const digest = async () => String((await pickerScreen().then(() => null, (e: { digest?: string }) => e))?.digest ?? "");
    expect(await digest()).toContain("/sign-in?next=%2Fscan;");
    process.env.FAST_SCAN = "off";
    expect(await digest()).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});

describe("the questions page's Continue (3b)", () => {
  const target = async (p: Promise<unknown>) => {
    const e = await p.then(() => null, (err: { digest?: string }) => err);
    return String(e?.digest ?? "");
  };
  const answers = { household: "1", income: "37,560", state: "WA", insurance: "no", program: "none", balance: "1,250" };

  it("stores the answers and goes to 4a, with nothing run or used", async () => {
    const c = await newScanCase();
    expect(await target(saveAnswers(null, form({ caseId: c.id, ...answers })))).toContain(`/case/${c.id}/ready;`);
    const saved = (await store.cases.get(c.id))!;
    expect(saved).toMatchObject({ state: "created", balanceCents: 125000, income: { annualCents: 3756000, householdSize: 1, homeState: "WA", insurance: "no", programs: [] } });
    expect(saved.eligibility?.scan).toBeUndefined();
  });

  it("a wrong answer returns its line and what was typed, and the stored case is unchanged", async () => {
    const c = await newScanCase();
    const before = await store.cases.get(c.id);
    const r = await saveAnswers({ n: 1, errorKey: "income", error: "", values: { household: "", income: "", state: "", insurance: "", programs: [], balance: "" } }, form({ caseId: c.id, ...answers, state: "", program: ["snap", "qmb"] }));
    expect(r).toEqual({
      n: 2,
      errorKey: "state",
      error: "Choose the patient’s home state.",
      values: { household: "1", income: "37,560", state: "", insurance: "no", programs: ["snap", "qmb"], balance: "1,250" },
    });
    expect(await store.cases.get(c.id)).toEqual(before);
  });

  it("Medicaid answers 6g at Continue, with no 4a", async () => {
    const c = await newScanCase();
    expect(await target(saveAnswers(null, form({ caseId: c.id, ...answers, program: "medicaid" })))).toContain(`/case/${c.id}/scan;`);
    expect((await store.cases.get(c.id))!.state).toBe("scanned");
  });

  it("is 404 while the pay step is asked for, and for another account", async () => {
    const c = await newScanCase();
    process.env.PAYMENTS_SCAN = "test";
    expect(await target(saveAnswers(null, form({ caseId: c.id, ...answers })))).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/);
    delete process.env.PAYMENTS_SCAN;
    as("kindred:user-b");
    expect(await target(saveAnswers(null, form({ caseId: c.id, ...answers })))).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/);
    expect((await store.cases.get(c.id))!.income).toBeNull();
  });
});
