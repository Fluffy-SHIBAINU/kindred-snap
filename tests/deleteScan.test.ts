import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as accountGet } from "@/app/api/v1/account/route";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/cases/[id]/[name]/route";
import { GET as photoGet } from "@/app/api/v1/cases/[id]/photo/route";
import { GET as profileGet } from "@/app/api/v1/profile/route";
import { GET as resumeGet } from "@/app/api/v1/resume/route";
import { FakeApple } from "@/lib/adapters/apple";
import { FakePayments } from "@/lib/adapters/payments";
import { MemoryStore, type Store } from "@/lib/adapters/store";
import { FakeWaive, syntheticSheet } from "@/lib/adapters/waive";
import { deleteCase } from "@/lib/caseFlow";
import { DELETE_SCAN_TEXT } from "@/lib/deleteScanText";
import { recordAppleTransaction } from "@/lib/server/applePay";
import { keepPhoto } from "@/lib/server/billPhoto";
import { runScan, startScan, type ScanAnswers } from "@/lib/server/scan";
import type { Case, Purchase } from "@/lib/types";

/**
 * "Delete this scan" (Fast Scan): the one deletion path (deleteCase) through the case API's `delete`, with PRACTICE_CASES
 * unset as on live. A made-up bill photo (fixtures/documents, its GPS block cut), a fictional hospital, FakeWaive,
 * FakePayments and FakeApple: nothing leaves the process.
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
// The cleared list ships empty; the code here reads this test's list. sheetGate itself is not changed.
const cleared = vi.hoisted(() => ({ list: [] as Array<{ ccn: string; version: number }> }));
vi.mock("@/lib/cleared", async (original) => {
  const real = await original<typeof import("@/lib/cleared")>();
  return { ...real, get CLEARED() { return cleared.list; } };
});
// A fictional hospital for the synthetic sheet, so no invented policy sits beside a real hospital's name or number.
vi.mock("@/lib/hospitals", async (original) => {
  const real = await original<typeof import("@/lib/hospitals")>();
  const fictional = { ccn: "990001", name: "Synthetic Test Hospital", city: "Testville", state: "WA" };
  return { ...real, hospitalByCcn: (ccn: string) => (ccn === "990001" ? fictional : real.hospitalByCcn(ccn)) };
});


const OWNER = "kindred:deleter-a";
const OTHER = "kindred:deleter-b";
const WA = "990001";
const BASE = "http://localhost:3000";
const T0 = "2026-12-12T00:00:00.000Z";
const PAY_TEST = { PAYMENTS_SCAN: "test", STRIPE_SECRET_KEY: "sk_test_not_a_real_key", STRIPE_WEBHOOK_SECRET: "whsec_fake_for_tests", STRIPE_PRICE_FAST_SCAN: "price_fake_scan" };
const KEYS = ["FAST_SCAN", "PRACTICE_CASES", "STAFF_BYPASS", "DEMO_CONTROLS", "VERCEL_ENV", "APPLE_APP_APPLE_ID", ...Object.keys(PAY_TEST)];
const EXIF = readFileSync("fixtures/documents/bill-main-exif.jpg");
const CLEAN = new Uint8Array(Buffer.concat([EXIF.subarray(0, 2), EXIF.subarray(4 + EXIF.readUInt16BE(4))]));

let store: MemoryStore;
let waive: FakeWaive;
let apple: FakeApple;
const as = (id: string | null) => {
  jar.clear();
  session.viewer = id ? { id, role: "helper" } : null;
};
const answers = (over: Partial<ScanAnswers> = {}): ScanAnswers => ({ householdSize: 1, annualCents: 4_800_000, homeState: "WA", insurance: "yes", programs: [], balanceCents: 46_600, ...over });
const form = (fields: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const bodyOf = async (r: Response) => ({ status: r.status, body: await r.json() });
const ctx = (id: string, name: string) => ({ params: Promise.resolve({ id, name }) });
const del = async (id: string) => bodyOf(await casePost(new NextRequest(`${BASE}/api/v1/cases/${id}/delete`, { method: "POST", body: form() }), ctx(id, "delete")));
const screen = async (id: string, name: string) => bodyOf(await caseGet(new NextRequest(`${BASE}/api/v1/cases/${id}/${name}`), ctx(id, name)));
const scans = async () => (await store.purchases.forAccount(OWNER)).filter((p) => p.kind === "fast_scan");

async function newScanCase(): Promise<Case> {
  const r = await startScan(store, OWNER, WA, { waive, cleared: cleared.list, now: () => T0 });
  if (!r.ok) throw new Error(r.reason);
  return (await store.cases.get(r.caseId))!;
}
/** A case started from a photo: the photo kept with it, the amount and statement date confirmed. */
async function photoCase(): Promise<Case> {
  const c = await newScanCase();
  await keepPhoto(store, c.id, OWNER, CLEAN, { balanceCents: 46_600, statementDate: "2026-11-30" }, T0);
  return (await store.cases.get(c.id))!;
}

beforeEach(() => {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { FAST_SCAN: "on", STAFF_BYPASS: "0", DEMO_CONTROLS: "0" }, PAY_TEST);
  store = new MemoryStore();
  const g = globalThis as typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
  globalThis.__snapPayments = new FakePayments();
  apple = new FakeApple();
  globalThis.__snapApple = apple;
  cleared.list = [{ ccn: WA, version: 3 }];
  const body = syntheticSheet(WA, 3, "WA") as Record<string, unknown>;
  body.eligibility = { free_care_max_fpl: { value: "200", quote: "Free care up to 200%." } };
  waive = new FakeWaive({ [WA]: { body } });
  (globalThis as { __snapWaive?: unknown }).__snapWaive = waive;
  as(OWNER);
});
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  globalThis.__snapPayments = undefined;
  globalThis.__snapApple = undefined;
  delete (globalThis as { __snapWaive?: unknown }).__snapWaive;
  vi.restoreAllMocks();
});

describe("Delete this scan, with PRACTICE_CASES unset (as on live)", () => {
  it("a case with a photo: the photo, its row, the answers and the amount go; the tombstone keeps the hospital, the code and the dates; Account says so", async () => {
    const c = await photoCase();
    const run = await runScan(store, c, answers());
    expect(run.ok).toBe(true);
    expect((await screen(c.id, "scan")).body).toMatchObject({ photo: true });
    expect(store.files.paths()).toHaveLength(1);

    expect(await del(c.id)).toEqual({ status: 200, body: { next: "/account?profile=scan_deleted" } });
    expect(store.files.paths()).toEqual([]);
    expect(await store.documentsFor(c.id)).toEqual([]);
    const t = (await store.cases.get(c.id))!;
    // every field the tombstone keeps: nothing typed, read or answered
    expect(Object.keys(t).filter((k) => (t as Record<string, unknown>)[k] !== undefined).sort()).toEqual(
      ["code", "consent", "createdAt", "deletedAt", "hospitalCcn", "hospitalName", "id", "income", "ownerId", "patientName", "state", "steps", "updatedAt"].sort(),
    );
    expect(t).toMatchObject({ state: "closed", patientName: "", income: null, consent: null, steps: [], hospitalName: "Synthetic Test Hospital", hospitalCcn: WA });
    expect(t.balanceCents).toBeUndefined();
    expect(t.eligibility).toBeUndefined();
    // the log: who and what; the scan's answer key and its reason stay in `scan.answered` (reported in the PR)
    const log = await store.audit(c.id);
    expect(log.at(-1)).toMatchObject({ action: "case.deleted", actor: OWNER });
    expect(JSON.stringify(log)).not.toMatch(/48000|4800000|46600|466|2026-11-30/);
    expect((await bodyOf(await profileGet(new NextRequest(`${BASE}/api/v1/profile?profile=scan_deleted`)))).body.message).toBe(DELETE_SCAN_TEXT.deleted);
  });

  it("a case with no photo: the questions, 4a and the answer offer it (photo false), and it deletes the same way", async () => {
    const c = await newScanCase();
    expect((await screen(c.id, "questions")).body).toMatchObject({ screen: "questions", photo: false });
    await runScan(store, c, answers());
    expect((await screen(c.id, "scan")).body).toMatchObject({ screen: "scan", photo: false });
    expect((await del(c.id)).body).toEqual({ next: "/account?profile=scan_deleted" });
    expect((await store.cases.get(c.id))!.deletedAt).toBeTruthy();
  });

  it("only the owner: someone else's case answers exactly as it does today, deleted or not", async () => {
    const c = await photoCase();
    as(OTHER);
    const today = await screen(c.id, "questions");
    expect(await del(c.id)).toEqual(today);
    expect(today).toEqual({ status: 404, body: { error: "not_found" } });
    expect(store.files.paths()).toHaveLength(1);
    as(OWNER);
    await del(c.id);
    as(OTHER);
    expect(await del(c.id)).toEqual(today);
  });

  it("a photo that cannot be removed: nothing is reported deleted, everything stays, and the next try finishes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const c = await photoCase();
    store.files.failRemove = true;
    expect(await del(c.id)).toEqual({ status: 500, body: { error: "delete_failed" } });
    expect((await store.cases.get(c.id))!.deletedAt).toBeUndefined();
    expect(await store.documentsFor(c.id)).toHaveLength(1);
    expect((await store.audit(c.id)).some((e) => e.action === "case.deleted")).toBe(false);
    // the case still works: a scan run after the failed try is kept, not emptied as a deleted case's would be
    expect((await runScan(store, (await store.cases.get(c.id))!, answers())).ok).toBe(true);
    expect((await store.cases.get(c.id))!.eligibility).toBeTruthy();
    store.files.failRemove = false;
    expect((await del(c.id)).body).toEqual({ next: "/account?profile=scan_deleted" });
    expect(store.files.paths()).toEqual([]);
  });

  it("a delete stopped after its tombstone: reported not deleted, and the next try writes the audit row once and gives the held scan back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const c = await newScanCase();
    const row: Purchase = { id: crypto.randomUUID(), accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "paid", intendedCaseId: c.id, amountCents: 99, createdAt: T0, paidAt: T0 };
    await store.purchases.insertOnce(row);
    expect(await store.purchases.holdScan(row.id, c.id)).toBe(true);
    const append = store.appendAudit.bind(store);
    const spy = vi.spyOn(store, "appendAudit").mockImplementationOnce(async () => {
      throw new Error("audit write failed");
    });
    expect(await del(c.id)).toEqual({ status: 500, body: { error: "delete_failed" } });
    expect((await store.cases.get(c.id))!.deletedAt).toBeTruthy();
    spy.mockImplementation(append);
    expect((await del(c.id)).body).toEqual({ next: "/account?profile=scan_deleted" });
    expect((await store.audit(c.id)).filter((e) => e.action === "case.deleted")).toHaveLength(1);
    expect((await store.purchases.get(row.id))!.caseId).toBeUndefined();
  });

  it("the delete opened for Fast Scan opens nothing of the practice flow: a practice case answers not found and stays", async () => {
    const scan = await newScanCase();
    const practice: Case = { ...scan, id: "practice-own", code: "SNAP-PRACTI", eligibility: undefined, fixtureKey: "main" };
    await store.cases.put(practice);
    expect(await del(practice.id)).toEqual({ status: 404, body: { error: "not_found" } });
    expect((await store.cases.get(practice.id))!.deletedAt).toBeUndefined();
  });

  it("a second tap, and an old link: the second lands where the first did; the screens and the photo are gone", async () => {
    const c = await photoCase();
    await del(c.id);
    expect(await del(c.id)).toEqual({ status: 200, body: { next: "/account?profile=scan_deleted" } });
    expect((await store.audit(c.id)).filter((e) => e.action === "case.deleted")).toHaveLength(1);
    for (const name of ["questions", "scan", "pay"]) expect((await screen(c.id, name)).status).toBe(404);
    expect((await photoGet(new Request(`${BASE}/api/v1/cases/${c.id}/photo`), { params: Promise.resolve({ id: c.id }) })).status).toBe(404);
  });

  it("Find Your Case and Account no longer list it", async () => {
    const keep = await newScanCase();
    const c = await photoCase();
    await del(c.id);
    const resume = (await bodyOf(await resumeGet(new NextRequest(`${BASE}/api/v1/resume`)))).body;
    expect(resume.cases.map((x: { code: string }) => x.code)).toEqual([keep.code]);
    const account = (await bodyOf(await accountGet())).body;
    expect(account.latest.code).toBe(keep.code);
    expect(JSON.stringify(account)).not.toContain(c.code);
  });
});

describe("the scans: a used one stays used, a held one goes back, a pending payment is not lost", () => {
  it("a free scan already used stays used, on the deleted case", async () => {
    const c = await newScanCase();
    expect((await runScan(store, c, answers())).ok).toBe(true);
    const [free] = await scans();
    expect(free).toMatchObject({ source: "free", caseId: c.id });
    expect(free!.usedAt).toBeTruthy();
    await del(c.id);
    expect(await store.purchases.get(free!.id)).toMatchObject({ caseId: c.id, usedAt: free!.usedAt });
  });

  it("a paid scan held and not used goes back to the account, for the next case", async () => {
    const c = await newScanCase();
    const row: Purchase = { id: crypto.randomUUID(), accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "paid", intendedCaseId: c.id, amountCents: 99, createdAt: T0, paidAt: T0 };
    await store.purchases.insertOnce(row);
    expect(await store.purchases.holdScan(row.id, c.id)).toBe(true);
    await del(c.id);
    const back = (await store.purchases.get(row.id))!;
    expect(back.caseId).toBeUndefined();
    expect(back.usedAt).toBeUndefined();
  });

  it("a web payment still pending: paid after the delete, it is one unused scan on the account, held by no case", async () => {
    const c = await newScanCase();
    const row: Purchase = { id: crypto.randomUUID(), accountId: OWNER, kind: "fast_scan", source: "stripe", livemode: false, status: "pending", intendedCaseId: c.id, createdAt: T0 };
    await store.purchases.insertOnce(row);
    await del(c.id);
    await store.purchases.move(row.id, "paid", { at: T0, amountCents: 99 });
    const paid = (await scans()).filter((p) => p.source === "stripe");
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({ status: "paid" });
    expect(paid[0]!.caseId).toBeUndefined();
    expect(paid[0]!.usedAt).toBeUndefined();
  });

  it("an Apple (Sandbox) payment still pending: recorded after the delete, it stays on the account instead of being held by the deleted case", async () => {
    const c = await newScanCase();
    const row: Purchase = { id: crypto.randomUUID(), accountId: OWNER, kind: "fast_scan", source: "apple", livemode: false, status: "pending", intendedCaseId: c.id, createdAt: T0 };
    await store.purchases.insertOnce(row);
    await del(c.id);
    const r = await recordAppleTransaction(form({ signedTransaction: apple.sign({ appAccountToken: row.id, environment: "Sandbox" }) }), { env: process.env, now: () => Date.parse(T0), store });
    expect(r.status).toBe(200);
    const after = (await store.purchases.get(row.id))!;
    expect(after.status).toBe("paid");
    expect(after.caseId).toBeUndefined();
    expect(after.usedAt).toBeUndefined();
  });
});

describe("a delete while the answer is being worked out: the late answer brings nothing back", () => {
  const empty = async (id: string) => {
    const t = (await store.cases.get(id))!;
    expect(t.deletedAt).toBeTruthy();
    expect(t.income).toBeNull();
    expect(t.eligibility).toBeUndefined();
    expect(t.balanceCents).toBeUndefined();
  };
  it("deleted before the answer is written: nothing is written, and the scan it claimed goes back", async () => {
    const c = await newScanCase();
    await deleteCase(store, c.id, { id: OWNER, role: "helper" }, T0);
    expect(await runScan(store, c, answers())).toEqual({ ok: false, error: "not_a_scan_case" });
    await empty(c.id);
    expect((await scans()).filter((p) => p.caseId === c.id && !p.usedAt)).toEqual([]);
  });
  it("the delete finishes between the run's check and its write: the case is emptied again", async () => {
    const c = await newScanCase();
    const put = store.cases.put.bind(store.cases);
    let once = true;
    vi.spyOn(store.cases, "put").mockImplementation(async (next: Case) => {
      if (once && next.state === "scanned") {
        once = false;
        await deleteCase(store, c.id, { id: OWNER, role: "helper" }, T0);
      }
      return put(next);
    });
    expect(await runScan(store, c, answers())).toEqual({ ok: false, error: "not_a_scan_case" });
    await empty(c.id);
  });
  it("the answer is written between the delete's emptying and its log row: the delete empties it again", async () => {
    const c = await newScanCase();
    const append = store.appendAudit.bind(store);
    vi.spyOn(store, "appendAudit").mockImplementation(async (id, e) => {
      if (e.action === "case.deleted") await store.cases.put({ ...c, income: { annualCents: 4_800_000, householdSize: 1, source: "typed" }, balanceCents: 46_600, state: "scanned" });
      return append(id, e);
    });
    await deleteCase(store, c.id, { id: OWNER, role: "helper" }, T0);
    await empty(c.id);
  });
});
