import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MemoryStore } from "@/lib/adapters/store/memory";
import { SupabaseStore } from "@/lib/adapters/store/supabase";
import { PurchaseNotFound, type Purchases } from "@/lib/adapters/store/types";
import type { Purchase } from "@/lib/types";

/**
 * The purchases ledger contract (criterion 19): the same suite against the in-memory store and against Supabase.
 *
 * The Supabase half needs a local stack with migrations 0001-0004 applied: CI's `store-contract-supabase` job runs
 * `supabase start` on the runner and sets SUPABASE_CONTRACT_URL and SUPABASE_CONTRACT_KEY (the local service-role key).
 * It refuses any address that is not this machine, so it can never reach a hosted project. Without them it is skipped.
 * Every test writes under fresh random account and case ids, so runs never see each other's rows and nothing is deleted.
 */

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
const url = process.env.SUPABASE_CONTRACT_URL;
const key = process.env.SUPABASE_CONTRACT_KEY;
if (url && !LOCAL.has(new URL(url).hostname)) throw new Error(`SUPABASE_CONTRACT_URL must be a local Supabase (127.0.0.1 or localhost), not ${new URL(url).hostname}`);
const supabaseReady = Boolean(url && key);
// CI sets this, so a missing URL or key fails the job instead of skipping the half it exists for
if (process.env.SUPABASE_CONTRACT_REQUIRED === "1" && !supabaseReady) throw new Error("SUPABASE_CONTRACT_REQUIRED=1 but SUPABASE_CONTRACT_URL or SUPABASE_CONTRACT_KEY is empty");

const AT = "2026-12-11T01:00:00.000Z";
const LATER = "2026-12-11T01:05:00.000Z";

let n = 0;
function row(over: Partial<Purchase> & Pick<Purchase, "accountId">): Purchase {
  // createdAt rises by one second per row, so "oldest first" is the order rows are made in
  const createdAt = new Date(Date.parse(AT) + ++n * 1000).toISOString();
  return { id: `p-${randomUUID()}`, kind: "fast_scan", source: "stripe", livemode: false, status: "pending", createdAt, ...over };
}
const account = () => `kindred:contract-${randomUUID()}`;
const caseId = () => `case-${randomUUID()}`;
const paidFields = { at: LATER, amountCents: 99, currency: "usd", paymentIntentId: "pi_contract" };

function contract(name: string, make: () => Purchases) {
  describe(name, () => {
    describe("unique rules", () => {
      it("insertOnce writes a row once; the same id again is 'exists'", async () => {
        const ledger = make();
        const p = row({ accountId: account() });
        expect(await ledger.insertOnce(p)).toBe("ok");
        expect(await ledger.insertOnce({ ...p, status: "paid" })).toBe("exists");
        expect((await ledger.get(p.id))?.status).toBe("pending");
      });

      it("one row per Stripe session", async () => {
        const ledger = make();
        const sessionId = `cs_test_${randomUUID()}`;
        expect(await ledger.insertOnce(row({ accountId: account(), stripeCheckoutSessionId: sessionId }))).toBe("ok");
        expect(await ledger.insertOnce(row({ accountId: account(), stripeCheckoutSessionId: sessionId }))).toBe("exists");
        expect((await ledger.bySession(sessionId))?.stripeCheckoutSessionId).toBe(sessionId);
      });

      it("one free row per account and kind; two at the same moment give exactly one", async () => {
        const ledger = make();
        const who = account();
        const free = () => row({ accountId: who, source: "free", status: "paid", amountCents: 0 });
        const results = await Promise.all([ledger.insertOnce(free()), ledger.insertOnce(free())]);
        expect(results.sort()).toEqual(["exists", "ok"]);
        expect(await ledger.insertOnce(row({ accountId: who, kind: "case_review", source: "free", status: "paid" }))).toBe("ok");
        expect(await ledger.insertOnce(row({ accountId: account(), source: "free", status: "paid" }))).toBe("ok");
      });

      it("one scan per case", async () => {
        const ledger = make();
        const c = caseId();
        expect(await ledger.insertOnce(row({ accountId: account(), status: "paid", caseId: c }))).toBe("ok");
        expect(await ledger.insertOnce(row({ accountId: account(), status: "paid", caseId: c }))).toBe("exists");
        expect(await ledger.insertOnce(row({ accountId: account(), kind: "case_review", status: "paid", caseId: c }))).toBe("ok");
      });

      it("one paid Case review per case: a second payment becomes duplicate_paid, tied to no case", async () => {
        const ledger = make();
        const [who, c] = [account(), caseId()];
        const first = row({ accountId: who, kind: "case_review", intendedCaseId: c });
        const second = row({ accountId: who, kind: "case_review", intendedCaseId: c });
        await ledger.insertOnce(first);
        await ledger.insertOnce(second);
        expect(await ledger.move(first.id, "paid", { ...paidFields, amountCents: 4999 })).toBe("moved");
        expect(await ledger.move(second.id, "paid", { ...paidFields, amountCents: 4999 })).toBe("duplicate_paid");
        expect(await ledger.get(first.id)).toMatchObject({ status: "paid", caseId: c, amountCents: 4999, paidAt: LATER });
        const dup = await ledger.get(second.id);
        expect(dup).toMatchObject({ status: "duplicate_paid", amountCents: 4999 });
        expect(dup?.caseId).toBeUndefined();
        // a refunded review frees the case
        expect(await ledger.move(first.id, "refunded", { at: LATER })).toBe("moved");
        const third = row({ accountId: who, kind: "case_review", intendedCaseId: c });
        await ledger.insertOnce(third);
        expect(await ledger.move(third.id, "paid", paidFields)).toBe("moved");
      });
    });

    describe("status moves", () => {
      // [from, move, to]; to === from means the move is not allowed and changes nothing
      const table: [Purchase["status"], Parameters<Purchases["move"]>[1], Purchase["status"]][] = [
        ["pending", "paid", "paid"], ["pending", "expired", "expired"], ["pending", "refunded", "pending"], ["pending", "disputed", "pending"], ["pending", "dispute_won", "pending"],
        ["paid", "refunded", "refunded"], ["paid", "disputed", "disputed"], ["paid", "paid", "paid"], ["paid", "expired", "paid"], ["paid", "dispute_won", "paid"],
        ["disputed", "dispute_won", "paid"], ["disputed", "refunded", "disputed"], ["disputed", "paid", "disputed"], ["disputed", "expired", "disputed"],
        ["duplicate_paid", "refunded", "refunded"], ["duplicate_paid", "disputed", "duplicate_paid"], ["duplicate_paid", "paid", "duplicate_paid"],
        ["expired", "paid", "expired"], ["expired", "refunded", "expired"],
        ["refunded", "paid", "refunded"], ["refunded", "disputed", "refunded"], ["refunded", "dispute_won", "refunded"],
      ];
      it.each(table)("%s, %s: %s", async (from, move, to) => {
        const ledger = make();
        const p = row({ accountId: account(), status: from });
        await ledger.insertOnce(p);
        expect(await ledger.move(p.id, move, paidFields)).toBe(to === from ? "unchanged" : "moved");
        expect((await ledger.get(p.id))?.status).toBe(to);
      });

      it("a partial refund is noted and changes no status; a fraud warning is timed once", async () => {
        const ledger = make();
        const p = row({ accountId: account(), status: "paid" });
        await ledger.insertOnce(p);
        expect(await ledger.move(p.id, "refund_partial", { at: LATER, refundNote: "refunded 50 of 99 cents" })).toBe("moved");
        expect(await ledger.move(p.id, "fraud_warning", { at: LATER })).toBe("moved");
        expect(await ledger.move(p.id, "fraud_warning", { at: "2026-12-12T00:00:00.000Z" })).toBe("unchanged");
        expect(await ledger.get(p.id)).toMatchObject({ status: "paid", refundNote: "refunded 50 of 99 cents", fraudWarningAt: LATER });
      });

      it("an unknown purchase throws PurchaseNotFound and records nothing, so the event can come again", async () => {
        const ledger = make();
        const p = row({ accountId: account() });
        const event = { id: `evt_${randomUUID()}`, type: "checkout.session.completed" };
        await expect(ledger.move(p.id, "paid", paidFields, event)).rejects.toBeInstanceOf(PurchaseNotFound);
        await ledger.insertOnce(p);
        expect(await ledger.move(p.id, "paid", paidFields, event)).toBe("moved");
      });

      it("an event is recorded with its move; the same event again is 'seen'; one with no allowed move is recorded and changes nothing", async () => {
        const ledger = make();
        const p = row({ accountId: account() });
        await ledger.insertOnce(p);
        const paid = { id: `evt_${randomUUID()}`, type: "checkout.session.completed" };
        expect(await ledger.move(p.id, "paid", paidFields, paid)).toBe("moved");
        expect(await ledger.move(p.id, "paid", paidFields, paid)).toBe("seen");
        const late = { id: `evt_${randomUUID()}`, type: "checkout.session.expired" };
        expect(await ledger.move(p.id, "expired", { at: LATER }, late)).toBe("unchanged");
        expect(await ledger.move(p.id, "expired", { at: LATER }, late)).toBe("seen");
        expect((await ledger.get(p.id))?.status).toBe("paid");
      });

      it("the 'none' move changes nothing and records the event", async () => {
        const ledger = make();
        const p = row({ accountId: account() });
        await ledger.insertOnce(p);
        const event = { id: `evt_${randomUUID()}`, type: "checkout.session.completed" };
        expect(await ledger.move(p.id, "none", { at: LATER }, event)).toBe("unchanged");
        expect(await ledger.move(p.id, "paid", paidFields, event)).toBe("seen");
        expect((await ledger.get(p.id))?.status).toBe("pending");
      });

      it("criterion 2 (ledger): three webhook deliveries and the return page at the same moment give exactly one paid row", async () => {
        const ledger = make();
        const p = row({ accountId: account(), stripeCheckoutSessionId: `cs_test_${randomUUID()}` });
        await ledger.insertOnce(p);
        const event = { id: `evt_${randomUUID()}`, type: "checkout.session.completed" };
        const results = await Promise.all([
          ledger.move(p.id, "paid", paidFields, event),
          ledger.move(p.id, "paid", paidFields, event),
          ledger.move(p.id, "paid", paidFields, event),
          ledger.move(p.id, "paid", paidFields),
        ]);
        expect(results.filter((r) => r === "moved")).toHaveLength(1);
        expect(results.filter((r) => r === "duplicate_paid")).toHaveLength(0);
        const rows = await ledger.forAccount(p.accountId);
        expect(rows.map((r) => r.status)).toEqual(["paid"]);
        expect(rows[0]).toMatchObject({ amountCents: 99, currency: "usd", stripePaymentIntentId: "pi_contract", paidAt: LATER });
        // an unused paid scan, tied to no case
        expect(rows[0].caseId).toBeUndefined();
      });
    });

    describe("lookups", () => {
      it("finds by payment intent and lists an account's rows oldest first", async () => {
        const ledger = make();
        const who = account();
        const a = row({ accountId: who });
        const b = row({ accountId: who, kind: "case_review" });
        await ledger.insertOnce(b);
        await ledger.insertOnce(a);
        const pi = `pi_${randomUUID()}`;
        await ledger.move(a.id, "paid", { ...paidFields, paymentIntentId: pi });
        expect((await ledger.byPaymentIntent(pi))?.id).toBe(a.id);
        expect(await ledger.byPaymentIntent(`pi_${randomUUID()}`)).toBeNull();
        expect((await ledger.forAccount(who)).map((r) => r.id)).toEqual([a.id, b.id]);
        expect((await ledger.all()).map((r) => r.id)).toEqual(expect.arrayContaining([a.id, b.id]));
      });

      it("attachSession sets the session once, on a pending row only", async () => {
        const ledger = make();
        const p = row({ accountId: account() });
        await ledger.insertOnce(p);
        const s1 = `cs_test_${randomUUID()}`;
        expect(await ledger.attachSession(p.id, s1, LATER)).toBe(true);
        expect(await ledger.attachSession(p.id, `cs_test_${randomUUID()}`, LATER)).toBe(false);
        expect(await ledger.get(p.id)).toMatchObject({ stripeCheckoutSessionId: s1, expiresAt: LATER });
        const done = row({ accountId: account(), status: "expired" });
        await ledger.insertOnce(done);
        expect(await ledger.attachSession(done.id, `cs_test_${randomUUID()}`, LATER)).toBe(false);
      });
    });

    describe("claim and release a scan", () => {
      it("claims the free scan first, keeps the claim for the same case, and releases it back", async () => {
        const ledger = make();
        const who = account();
        const paid = row({ accountId: who, status: "paid" });
        const free = row({ accountId: who, source: "free", status: "paid", amountCents: 0 });
        await ledger.insertOnce(paid);
        await ledger.insertOnce(free);
        const c = caseId();
        expect((await ledger.claimScan(who, c))?.id).toBe(free.id);
        expect((await ledger.claimScan(who, c))?.id).toBe(free.id);
        const other = caseId();
        expect((await ledger.claimScan(who, other))?.id).toBe(paid.id);
        expect(await ledger.claimScan(who, caseId())).toBeNull();
        expect(await ledger.releaseScan(free.id, other)).toBe(false);
        expect(await ledger.releaseScan(free.id, c)).toBe(true);
        expect((await ledger.get(free.id))?.caseId).toBeUndefined();
        expect((await ledger.claimScan(who, caseId()))?.id).toBe(free.id);
      });

      it("never claims a pending, refunded, used, Case review or other account's row; a used scan is not released", async () => {
        const ledger = make();
        const who = account();
        const c = caseId();
        await ledger.insertOnce(row({ accountId: who }));
        await ledger.insertOnce(row({ accountId: who, status: "refunded" }));
        await ledger.insertOnce(row({ accountId: who, status: "paid", kind: "case_review" }));
        await ledger.insertOnce(row({ accountId: account(), status: "paid" }));
        const used = row({ accountId: who, status: "paid", usedAt: AT, caseId: c });
        await ledger.insertOnce(used);
        expect(await ledger.claimScan(who, caseId())).toBeNull();
        expect(await ledger.releaseScan(used.id, c)).toBe(false);
      });

      it("two cases claiming the account's one scan at the same moment: one gets it", async () => {
        const ledger = make();
        const who = account();
        await ledger.insertOnce(row({ accountId: who, source: "free", status: "paid" }));
        const got = await Promise.all([ledger.claimScan(who, caseId()), ledger.claimScan(who, caseId())]);
        expect(got.filter(Boolean)).toHaveLength(1);
      });
    });
  });
}

contract("purchases ledger: in-memory store", () => new MemoryStore().purchases);

const supabaseName = supabaseReady
  ? "purchases ledger: local Supabase"
  : "purchases ledger: local Supabase (skipped here: runs in CI job store-contract-supabase; set SUPABASE_CONTRACT_URL and SUPABASE_CONTRACT_KEY to a local stack to run it)";
describe.skipIf(!supabaseReady)(supabaseName, () => {
  const store = supabaseReady ? SupabaseStore.create({ NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key }) : null;
  contract("contract", () => store!.purchases);
});
