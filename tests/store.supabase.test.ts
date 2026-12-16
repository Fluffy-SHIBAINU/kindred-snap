import { describe, expect, it, vi } from "vitest";
import { SupabaseStore, type SupabaseLike } from "@/lib/adapters/store/supabase";
import type { Case, Document, Finding } from "@/lib/types";
import { billLines, billTotals } from "./helpers/synthetic";

type Row = Record<string, unknown>;
type Res = { data: unknown; error: { message: string } | null };
const PK: Record<string, string> = { consents: "case_id", resolutions: "case_id", meta: "key" };

/** Minimal PostgREST stand-in: bigint columns come back as strings and timestamps as "+00:00", like the real API. */
function fakeClient() {
  const tables: Record<string, Row[]> = {};
  const calls: string[] = [];
  const files = new Map<string, Uint8Array>();
  const storage = { failRemove: false };
  let serial = 0;
  const wire = (r: Row): Row => Object.fromEntries(Object.entries(r).map(([k, v]) => [k,
    (k.endsWith("_cents") || k === "id") && typeof v === "number" ? String(v)
      : (k.endsWith("_at") || k === "at") && typeof v === "string" ? v.replace(".000Z", "+00:00") : v]));
  function query(table: string, rows: () => Row[], onRun?: (matched: Row[]) => void) {
    const filters: [string, unknown][] = [];
    const likes: [string, string][] = [];
    let orderBy: string | undefined;
    let ascending = true;
    let window: [number, number] | undefined;
    const q = {
      eq(c: string, v: unknown) { filters.push([c, v]); return q; },
      like(c: string, pattern: string) { likes.push([c, pattern]); return q; },
      order(c: string, opts?: { ascending?: boolean }) { orderBy = c; ascending = opts?.ascending ?? true; return q; },
      range(from: number, to: number) { window = [from, to]; return q; },
      then<A = Res, B = never>(ok?: ((r: Res) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
        let out = rows().filter((r) => filters.every(([c, v]) => r[c] === v) && likes.every(([c, p]) => String(r[c]).startsWith(p.replace(/%$/, ""))));
        const key = (r: Row) => (typeof r[orderBy!] === "number" ? (r[orderBy!] as number) : String(r[orderBy!]));
        if (orderBy) out = [...out].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * (ascending ? 1 : -1));
        if (window) out = out.slice(window[0], window[1] + 1);
        onRun?.(out);
        return Promise.resolve<Res>({ data: out.map(wire), error: null }).then(ok, fail);
      },
    };
    return q;
  }
  const client: SupabaseLike = {
    from(table) {
      const t = (tables[table] ??= []);
      return {
        select: (_columns?: string, opts?: { count: "exact"; head: true }) => {
          calls.push(`${table}.select`);
          // a head count answers { count } and no rows, as PostgREST does
          if (opts?.head) return { then: (ok: (r: { count: number; error: null }) => unknown) => Promise.resolve({ count: t.length, error: null }).then(ok) } as unknown as ReturnType<typeof query>;
          return query(table, () => t);
        },
        insert: (row) => {
          calls.push(`${table}.insert`);
          const stored = { ...row, id: ++serial } as Row;
          t.push(stored);
          return { select: () => query(table, () => [stored]) };
        },
        upsert: (row) => {
          calls.push(`${table}.upsert`);
          const pk = PK[table] ?? "id";
          const i = t.findIndex((r) => r[pk] === (row as Row)[pk]);
          if (i >= 0) t[i] = { ...t[i], ...row }; else t.push({ ...row });
          return Promise.resolve({ data: null, error: null });
        },
        delete: () => {
          calls.push(`${table}.delete`);
          return { eq: (c, v) => query(table, () => t.filter((r) => r[c] === v), (m) => { tables[table] = t.filter((r) => !m.includes(r)); }) };
        },
        // the ledger (update, rpc) is covered against a real database in tests/purchases.contract.test.ts
        update: () => { throw new Error("not used by these tests"); },
      };
    },
    rpc: () => { throw new Error("not used by these tests"); },
    // the private bucket: `failRemove` answers every removal with an error, as a storage outage would
    storage: {
      from: () => ({
        upload: (path: string, body: Uint8Array) => (files.set(path, body), Promise.resolve({ error: null })),
        download: (path: string) => Promise.resolve(files.has(path) ? { data: new Blob([files.get(path)! as BlobPart]), error: null } : { data: null, error: { message: "Object not found" } }),
        remove: (paths: string[]) => {
          if (storage.failRemove) return Promise.resolve({ error: { message: "storage down" } });
          for (const p of paths) files.delete(p);
          return Promise.resolve({ error: null });
        },
      }),
    },
  };
  return { client, tables, calls, files, storage };
}

const now = "2026-11-09T04:00:00.000Z";
const mainCase: Case = {
  id: "case-main", code: "SNAP-7K2M9P", state: "ready_to_send", patientName: "Dorothy M. Hale (synthetic)", helperName: "Jenna Hale (synthetic)",
  hospitalName: "Riverbend Community Hospital", ownerId: "u-jenna", fixtureKey: "main",
  consent: { caseId: "case-main", grantedAt: now, grantedBy: "u-jenna", role: "helper", scope: "investigate_and_prepare" },
  income: { annualCents: 3756000, householdSize: 1, source: "typed" }, dueDate: "2026-11-30", balanceCents: 46600, steps: [], createdAt: now, updatedAt: now,
};
const bill: Document = { id: "doc-bill", caseId: "case-main", kind: "bill", fileName: "bill-main.png", pages: 1, fields: [], billLines, billTotals, status: "readable", uploadedAt: now };
const finding: Finding = { id: "f1", caseId: "case-main", kind: "no_discrepancy", amountCents: null, confidence: "insufficient", explanation: "Nothing found.", evidence: [], requiresReview: false };

describe("supabase store (fake client)", () => {
  it("round-trips cases and documents through snake_case rows", async () => {
    const { client, tables } = fakeClient();
    const store = new SupabaseStore(client);
    await store.cases.put(mainCase);
    await store.documents.put(bill);
    await store.findings.put(finding);
    expect(tables.cases[0]).toMatchObject({ patient_name: mainCase.patientName, owner_id: "u-jenna", balance_cents: 46600, sent_at: null });
    expect(await store.cases.get("case-main")).toEqual(mainCase);
    expect(await store.documents.get("doc-bill")).toEqual(bill);
    expect(await store.findings.get("f1")).toEqual(finding);
    expect(await store.documentsFor("case-main")).toEqual([bill]);
    expect(await store.cases.get("nope")).toBeNull();
    expect(await store.ownerOf("case-main")).toBe("u-jenna");
  });

  it("turns bigint strings into numbers", async () => {
    const { client } = fakeClient();
    const store = new SupabaseStore(client);
    await store.cases.put(mainCase);
    await store.resolutions.put({ caseId: "case-main", estimatedOpportunityCents: 40950, confirmedAdjustmentCents: null, actualSavingsCents: null, basisDocumentId: null });
    expect((await store.cases.get("case-main"))!.balanceCents).toBe(46600);
    const r = (await store.resolutions.get("case-main"))!;
    expect(r.estimatedOpportunityCents).toBe(40950);
    expect(r.confirmedAdjustmentCents).toBeNull();
  });

  it("appends audit events in order and keeps meta", async () => {
    const { client } = fakeClient();
    const store = new SupabaseStore(client);
    const first = await store.appendAudit("case-main", { at: now, actor: "u-jenna", role: "helper", action: "case.created" });
    await store.appendAudit("other", { at: now, actor: "u-x", role: "helper", action: "case.created" });
    const third = await store.appendAudit("case-main", { at: now, actor: "u-jenna", role: "helper", action: "consent.granted", details: { scope: "x" } });
    expect(first).toEqual({ id: 1, caseId: "case-main", at: now, actor: "u-jenna", role: "helper", action: "case.created" });
    expect(third.id).toBe(3);
    expect((await store.audit("case-main")).map((e) => e.action)).toEqual(["case.created", "consent.granted"]);
    expect(await store.meta.get("demo_clock_offset_ms")).toBeUndefined();
    await store.meta.set("demo_clock_offset_ms", "1036800000");
    await store.meta.set("demo_clock_offset_ms", "5");
    expect(await store.meta.get("demo_clock_offset_ms")).toBe("5");
  });

  it("lists meta by literal prefix and deletes one key", async () => {
    const { client } = fakeClient();
    const store = new SupabaseStore(client);
    await store.meta.set("app_code_a", "1");
    await store.meta.set("app_code_b", "2");
    await store.meta.set("appXcode_c", "3"); // "_" is a LIKE wildcard: the literal prefix must still exclude this
    await store.meta.set("demo_clock_offset_ms", "5");
    expect((await store.meta.list("app_code_")).sort()).toEqual([["app_code_a", "1"], ["app_code_b", "2"]]);
    await store.meta.delete("app_code_a");
    expect(await store.meta.get("app_code_a")).toBeUndefined();
    expect(await store.meta.list("app_code_")).toEqual([["app_code_b", "2"]]);
    expect(await store.meta.get("demo_clock_offset_ms")).toBe("5");
  });

  it("deleteCaseData removes child rows, blanks the case and keeps the audit log", async () => {
    const { client, tables, calls } = fakeClient();
    const store = new SupabaseStore(client);
    await store.cases.put(mainCase);
    await store.documents.put(bill);
    await store.findings.put(finding);
    await store.consents.put(mainCase.consent!);
    await store.appendAudit("case-main", { at: now, actor: "u-jenna", role: "helper", action: "case.created" });
    const deletedAt = "2026-11-10T00:00:00.000Z";
    const tomb = await store.deleteCaseData("case-main", deletedAt);
    expect(tomb).toMatchObject({ id: "case-main", state: "closed", patientName: "deleted", consent: null, income: null, deletedAt });
    expect(tables.cases[0]).toMatchObject({ patient_name: "deleted", helper_name: null, income: null, consent: null, eligibility: null, balance_cents: null, deleted_at: deletedAt });
    expect(await store.cases.get("case-main")).toEqual(tomb);
    expect(await store.documentsFor("case-main")).toEqual([]);
    expect(await store.findingsFor("case-main")).toEqual([]);
    expect(await store.consents.get("case-main")).toBeNull();
    expect(calls).toEqual(expect.arrayContaining(["documents.delete", "findings.delete", "actions.delete", "consents.delete", "responses.delete"]));
    expect(calls).not.toContain("audit_events.delete");
    expect((await store.audit("case-main")).length).toBe(1);
    expect(await store.deleteCaseData("nope")).toBeNull();
  });

  it("deleteCaseData and purgeCase remove a document's stored file first; a storage failure throws and keeps the row", async () => {
    const { client, files, storage } = fakeClient();
    const store = new SupabaseStore(client);
    const photo: Document = { id: "doc-photo", caseId: "case-main", kind: "bill", fileName: "", pages: 1, fields: [], status: "pending", uploadedAt: now, storagePath: "cases/case-main/doc-photo.jpg" };
    await store.cases.put(mainCase);
    await store.files.put(photo.storagePath!, new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg");
    await store.documents.put(photo);
    expect(await store.documents.get("doc-photo")).toEqual(photo);
    storage.failRemove = true;
    await expect(store.deleteCaseData("case-main", now)).rejects.toThrow("storage documents: remove failed");
    await expect(store.purgeCase("case-main", "u-jenna")).rejects.toThrow();
    expect([...files.keys()]).toEqual([photo.storagePath]);
    expect(await store.documentsFor("case-main")).toEqual([photo]);
    storage.failRemove = false;
    await store.purgeCase("case-main", "u-jenna");
    expect(files.size).toBe(0);
    expect(await store.documentsFor("case-main")).toEqual([]);
    expect(await store.cases.get("case-main")).toBeNull();
  });

  it("create() refuses to start without the service-role key", () => {
    expect(() => SupabaseStore.create({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(SupabaseStore.create({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test" })).toBeInstanceOf(SupabaseStore);
  });

  it("a stalled Supabase request is aborted by the client timeout, once and without a retry", async () => {
    vi.useFakeTimers();
    // never answers; rejects only when its signal aborts, like a real fetch
    const stalled = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    }));
    vi.stubGlobal("fetch", stalled);
    try {
      const store = SupabaseStore.create({ NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.test", SUPABASE_SERVICE_ROLE_KEY: "test-key" });
      let outcome: unknown = "pending";
      void store.listCases().then(() => { outcome = "resolved"; }, (e: unknown) => { outcome = e; });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as Error).message).toMatch(/^supabase cases: .*abort/i);
      expect(stalled).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe("admin reads", () => {
  it("lists the newest accounts by last seen, capped, with the full total", async () => {
    const { client, tables } = fakeClient();
    const store = new SupabaseStore(client);
    // rows as the database holds them (first_seen_at comes from its default)
    tables.accounts = ["03", "01", "02"].map((day, i) => ({ id: `kindred:${i}`, email: `${i}@example.test`, name: null, first_seen_at: "2026-11-01T00:00:00+00:00", last_seen_at: `2026-12-${day}T00:00:00+00:00` }));
    const { rows, total } = await store.accounts.newest(2);
    expect(total).toBe(3);
    expect(rows.map((r) => r.id)).toEqual(["kindred:0", "kindred:2"]);
  });

  it("counts cases per owner across pages of 1000 rows", async () => {
    const { client, tables } = fakeClient();
    tables.cases = Array.from({ length: 1001 }, (_, i) => ({ id: `c${String(i).padStart(4, "0")}`, owner_id: i === 1000 ? "kindred:b" : "kindred:a" }));
    const counts = await new SupabaseStore(client).caseCountsByOwner();
    expect([...counts]).toEqual([["kindred:a", 1000], ["kindred:b", 1]]);
  });
});
