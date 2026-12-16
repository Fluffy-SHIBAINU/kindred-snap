import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "@/lib/adapters/store/memory";
import { SupabaseStore } from "@/lib/adapters/store/supabase";
import type { Store } from "@/lib/adapters/store/types";
import { deleteAccount, FORGET_SECRET_ENV, forgottenId } from "@/lib/server/deleteAccount";
import { claimScanFor, peekScan } from "@/lib/server/scanEntitlement";
import type { Case, Purchase } from "@/lib/types";

/**
 * Account deletion (src/lib/server/deleteAccount.ts) against both stores: the in-memory one here, and a local Supabase
 * in CI (job store-contract-supabase), where the real foreign keys, unique indexes and audit table answer. Synthetic
 * accounts and cases only.
 */

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
const url = process.env.SUPABASE_CONTRACT_URL;
const key = process.env.SUPABASE_CONTRACT_KEY;
if (url && !LOCAL.has(new URL(url).hostname)) throw new Error(`SUPABASE_CONTRACT_URL must be a local Supabase (127.0.0.1 or localhost), not ${new URL(url).hostname}`);
const supabaseReady = Boolean(url && key);
if (process.env.SUPABASE_CONTRACT_REQUIRED === "1" && !supabaseReady) throw new Error("SUPABASE_CONTRACT_REQUIRED=1 but SUPABASE_CONTRACT_URL or SUPABASE_CONTRACT_KEY is empty");

const AT = "2026-12-16T01:00:00.000Z";
const SECRET = "synthetic-test-secret";
const env = { [FORGET_SECRET_ENV]: SECRET };

let n = 0;
const purchase = (over: Partial<Purchase> & Pick<Purchase, "accountId">): Purchase => ({
  id: `p-${randomUUID()}`, kind: "fast_scan", source: "stripe", livemode: false, status: "paid", amountCents: 99,
  createdAt: new Date(Date.parse(AT) + ++n * 1000).toISOString(), ...over,
});

/** A synthetic account with one case and a row in every table that hangs off a case. */
async function person(store: Store, label: string) {
  const id = `kindred:del-${label}-${randomUUID()}`;
  const caseId = `case-${randomUUID()}`;
  await store.accounts.touch(id, `${label}@example.test`, AT);
  await store.accounts.saveName(id, `${label}@example.test`, "Synthetic Person", AT);
  const c: Case = {
    id: caseId, code: `SNAP-${randomUUID().slice(0, 6).toUpperCase()}`, state: "resolved", patientName: "Synthetic Patient", hospitalName: "Demo Partner Hospital",
    ownerId: id, consent: null, income: { annualCents: 2_000_000, householdSize: 2, source: "typed" }, steps: [], createdAt: AT, updatedAt: AT,
  };
  await store.cases.put(c);
  await store.documents.put({ id: `d-${randomUUID()}`, caseId, kind: "bill", fileName: "bill.png", pages: 1, fields: [], status: "readable", uploadedAt: AT });
  // a bill photo (BILL_PHOTO): a few made-up JPEG bytes in the private bucket, and its row
  const photoId = `d-${randomUUID()}`;
  const photo = `cases/${caseId}/${photoId}.jpg`;
  await store.files.put(photo, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg");
  await store.documents.put({ id: photoId, caseId, kind: "bill", fileName: "", pages: 1, fields: [], status: "pending", uploadedAt: AT, storagePath: photo });
  await store.findings.put({ id: `f-${randomUUID()}`, caseId, kind: "no_discrepancy", amountCents: null, confidence: "insufficient", explanation: "synthetic", evidence: [], requiresReview: false });
  await store.actions.put({ id: `a-${randomUUID()}`, caseId, kind: "correction_request", title: "Letter", draft: "synthetic", status: "drafted", validatedNumbers: [] } as never);
  await store.consents.put({ caseId, grantedAt: AT, grantedBy: id, role: "helper", scope: "synthetic" });
  await store.responses.put({ id: `r-${randomUUID()}`, caseId, text: "synthetic", quotedLine: "synthetic", tierApplied: null, newBalanceCents: 0, receivedAt: AT, simulated: true });
  await store.resolutions.put({ caseId, estimatedOpportunityCents: 100, confirmedAdjustmentCents: null, actualSavingsCents: null, basisDocumentId: null });
  await store.appendAudit(caseId, { at: AT, actor: id, role: "helper", action: "case.created" });
  const rows = {
    usedFree: purchase({ accountId: id, source: "free", amountCents: 0, caseId, usedAt: AT }),
    paidUnused: purchase({ accountId: id }),
    pending: purchase({ accountId: id, status: "pending", amountCents: undefined }),
    expired: purchase({ accountId: id, status: "expired", amountCents: undefined }),
  };
  for (const p of Object.values(rows)) expect(await store.purchases.insertOnce(p)).toBe("ok");
  return { id, caseId, rows, photo };
}

/** Everything the store still holds for one person's account and case. */
async function left(store: Store, p: { id: string; caseId: string }) {
  return {
    account: await store.accounts.get(p.id),
    cases: await store.cases.list({ ownerId: p.id }),
    documents: await store.documentsFor(p.caseId),
    findings: await store.findingsFor(p.caseId),
    actions: await store.actionsFor(p.caseId),
    consent: await store.consents.get(p.caseId),
    responses: await store.responses.list({ caseId: p.caseId }),
    resolution: await store.resolutions.get(p.caseId),
    audit: await store.audit(p.caseId),
    purchases: await store.purchases.forAccount(p.id),
  };
}
const nothing = { account: null, cases: [], documents: [], findings: [], actions: [], consent: null, responses: [], resolution: null, audit: [], purchases: [] };

function contract(name: string, make: () => Store) {
  describe(name, () => {
    beforeEach(() => void (process.env[FORGET_SECRET_ENV] = SECRET));
    afterEach(() => void delete process.env[FORGET_SECRET_ENV]);

    it("removes the account, its cases and every row that hangs off them; another account is not touched", async () => {
      const store = make();
      const [a, b] = [await person(store, "a"), await person(store, "b")];
      const before = await left(store, b);
      await deleteAccount(store, a.id, env);
      expect(await left(store, a)).toEqual(nothing);
      expect(await store.cases.get(a.caseId)).toBeNull();
      expect(await store.files.get(a.photo)).toBeNull();
      expect(await left(store, b)).toEqual(before);
      expect(await store.files.get(b.photo)).not.toBeNull();
    });

    it("counts bill photo reads per account and day under both limits, and forgets an account's counts", async () => {
      const store = make();
      const [a, b] = [`kindred:reads-a-${randomUUID()}`, `kindred:reads-b-${randomUUID()}`];
      // a day of its own, far in the past (the CI database is a fresh local stack each run)
      const day = "2001-01-01";
      expect(await store.photoReads.claim(a, day, 2, 3)).toBe("ok");
      expect(await store.photoReads.claim(a, day, 2, 3)).toBe("ok");
      expect(await store.photoReads.claim(a, day, 2, 3)).toBe("account");
      expect(await store.photoReads.claim(b, day, 2, 3)).toBe("ok");
      expect(await store.photoReads.claim(b, day, 2, 3)).toBe("total");
      await store.photoReads.forgetAccount(a);
      expect(await store.photoReads.claim(a, day, 2, 3)).toBe("ok");
    });

    it("keeps only the payment rows and the used free scan, under the one-way id", async () => {
      const store = make();
      const a = await person(store, "a");
      await deleteAccount(store, a.id, env);
      const was = forgottenId(a.id, env)!;
      expect(was).toMatch(/^forgotten:[0-9a-f]{64}$/);
      expect(was).not.toContain(a.id.slice("kindred:".length));
      const kept = await store.purchases.forAccount(was);
      expect(kept.map((p) => p.id).sort()).toEqual([a.rows.usedFree.id, a.rows.paidUnused.id, a.rows.pending.id].sort());
      expect(await store.purchases.get(a.rows.expired.id)).toBeNull();
      // a late webhook still finds the pending row by its id and can mark it paid
      expect(await store.purchases.move(a.rows.pending.id, "paid", { at: AT, amountCents: 99, currency: "usd" })).toBe("moved");
    });

    it("is safe to run twice, and a run stopped halfway is finished by the next", async () => {
      const store = make();
      const a = await person(store, "a");
      const second = `case-${randomUUID()}`;
      await store.cases.put({ ...(await store.cases.get(a.caseId))!, id: second, code: `SNAP-${randomUUID().slice(0, 6).toUpperCase()}` });
      const real = store.purgeCase.bind(store);
      let calls = 0;
      store.purgeCase = async (caseId, ownerId) => {
        if (++calls === 2) throw new Error("synthetic failure");
        return real(caseId, ownerId);
      };
      await expect(deleteAccount(store, a.id, env)).rejects.toThrow("synthetic failure");
      // halfway: the account row is still there, so the person is still signed in and can tap again
      expect(await store.accounts.get(a.id)).not.toBeNull();
      expect((await store.cases.list({ ownerId: a.id })).length).toBe(1);
      store.purgeCase = real;
      await deleteAccount(store, a.id, env);
      expect(await left(store, a)).toEqual(nothing);
      await deleteAccount(store, a.id, env);
      expect(await left(store, a)).toEqual(nothing);
      expect((await store.purchases.forAccount(forgottenId(a.id, env)!)).length).toBe(3);
    });

    it("a new sign-in of the same account after deletion gets no second free scan", async () => {
      const store = make();
      const a = await person(store, "a");
      await deleteAccount(store, a.id, env);
      const fresh = `case-${randomUUID()}`;
      expect(await peekScan(store.purchases, a.id, fresh, false)).toBe("pay");
      expect(await claimScanFor(store.purchases, a.id, fresh, false, AT)).toEqual({ ok: false, error: "payment_needed" });
      // the other mode's free scan was never used, so it is still there
      expect(await peekScan(store.purchases, a.id, fresh, true)).toBe("free_first");
      // deleting again after that keeps one free-scan record, not two
      await store.purchases.insertOnce(purchase({ accountId: a.id, source: "free", amountCents: 0, caseId: fresh, usedAt: AT }));
      await deleteAccount(store, a.id, env);
      expect((await store.purchases.forAccount(forgottenId(a.id, env)!)).filter((p) => p.source === "free").length).toBe(1);
    });

    it("an unused free scan goes with the account, so a new sign-in still has its free scan", async () => {
      const store = make();
      const id = `kindred:del-unused-${randomUUID()}`;
      const free = purchase({ accountId: id, source: "free", amountCents: 0 });
      await store.purchases.insertOnce(free);
      await deleteAccount(store, id, env);
      expect(await store.purchases.get(free.id)).toBeNull();
      expect(await peekScan(store.purchases, id, `case-${randomUUID()}`, false)).toBe("free_first");
    });

    it("without the secret the kept rows still lose the link; only the second-free-scan check is lost", async () => {
      const store = make();
      delete process.env[FORGET_SECRET_ENV];
      const a = await person(store, "a");
      await deleteAccount(store, a.id, {});
      expect(await store.purchases.forAccount(a.id)).toEqual([]);
      expect((await store.purchases.get(a.rows.paidUnused.id))?.accountId).toMatch(/^forgotten:[0-9a-f-]{36}$/);
      expect(await peekScan(store.purchases, a.id, `case-${randomUUID()}`, false)).toBe("free_first");
    });
  });
}

contract("account deletion: in-memory store", () => new MemoryStore());

const supabaseName = supabaseReady
  ? "account deletion: local Supabase"
  : "account deletion: local Supabase (skipped here: runs in CI job store-contract-supabase; set SUPABASE_CONTRACT_URL and SUPABASE_CONTRACT_KEY to a local stack to run it)";
describe.skipIf(!supabaseReady)(supabaseName, () => {
  contract("contract", () => SupabaseStore.create({ NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key }));
});
