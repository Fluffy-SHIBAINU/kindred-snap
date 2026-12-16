import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MemoryStore } from "@/lib/adapters/store/memory";
import { SupabaseStore } from "@/lib/adapters/store/supabase";
import { PurchaseNotFound, type Purchases } from "@/lib/adapters/store/types";
import { claimScanFor, peekScan, releaseHeldScan, settleHeldScan } from "@/lib/server/scanEntitlement";
import type { Purchase } from "@/lib/types";

/**
 * The purchases ledger contract (criterion 19): the same suite against the in-memory store and against Supabase.
 *
 * The Supabase half needs a local stack with migrations 0001-0006 applied: CI's `store-contract-supabase` job runs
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

      it("one free row per account, kind and mode; two at the same moment give exactly one", async () => {
        const ledger = make();
        const who = account();
        const free = () => row({ accountId: who, source: "free", status: "paid", amountCents: 0 });
        const results = await Promise.all([ledger.insertOnce(free()), ledger.insertOnce(free())]);
        expect(results.sort()).toEqual(["exists", "ok"]);
        expect(await ledger.insertOnce(row({ accountId: who, kind: "case_review", source: "free", status: "paid" }))).toBe("ok");
        expect(await ledger.insertOnce(row({ accountId: account(), source: "free", status: "paid" }))).toBe("ok");
        // 0006: the live free row is its own (A2)
        expect(await ledger.insertOnce(row({ accountId: who, source: "free", status: "paid", livemode: true }))).toBe("ok");
        expect(await ledger.insertOnce(row({ accountId: who, source: "free", status: "paid", livemode: true }))).toBe("exists");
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

    describe("Apple purchases (0008)", () => {
      it("one row per Apple transaction: attached once, on a pending row only; another row with it is 'taken'", async () => {
        const ledger = make();
        const who = account();
        const a = row({ accountId: who, source: "apple", livemode: true });
        const b = row({ accountId: account(), source: "apple", livemode: true });
        await ledger.insertOnce(a);
        await ledger.insertOnce(b);
        const tx = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
        expect(await ledger.attachAppleTransaction(a.id, tx, false)).toBe("ok");
        expect(await ledger.get(a.id)).toMatchObject({ appleTransactionId: tx, livemode: false });
        expect(await ledger.attachAppleTransaction(a.id, `${tx}9`, false)).toBe("not_pending");
        expect(await ledger.attachAppleTransaction(b.id, tx, true)).toBe("taken");
        expect((await ledger.byAppleTransaction(tx))?.id).toBe(a.id);
        expect(await ledger.byAppleTransaction(`${tx}0`)).toBeNull();
        expect(await ledger.insertOnce(row({ accountId: who, source: "apple", appleTransactionId: tx }))).toBe("exists");
      });

      it("holdScan ties a paid, unused scan to a case once; never when the case holds one", async () => {
        const ledger = make();
        const who = account();
        const [c1, c2] = [caseId(), caseId()];
        const a = row({ accountId: who, source: "apple", status: "paid" });
        const b = row({ accountId: who, source: "apple", status: "paid" });
        const pending = row({ accountId: who, source: "apple" });
        for (const p of [a, b, pending]) await ledger.insertOnce(p);
        expect(await ledger.holdScan(pending.id, c2)).toBe(false);
        expect(await ledger.holdScan(a.id, c1)).toBe(true);
        expect(await ledger.holdScan(a.id, c2)).toBe(false);
        expect(await ledger.holdScan(b.id, c1)).toBe(false);
        expect((await ledger.get(a.id))?.caseId).toBe(c1);
        expect((await ledger.get(b.id))?.caseId).toBeUndefined();
      });

      it("a notice id is recorded once", async () => {
        const ledger = make();
        const id = `notice-${randomUUID()}`;
        expect(await ledger.noticeSeen(id)).toBe(false);
        await ledger.recordNotice(id, "REFUND");
        await ledger.recordNotice(id, "REFUND");
        expect(await ledger.noticeSeen(id)).toBe(true);
      });

      it("a Sandbox scan tied to its case runs there in live mode, writes no test free row, and is never taken by another case", async () => {
        const ledger = make();
        const who = account();
        const [mine, other] = [caseId(), caseId()];
        const sandbox = row({ accountId: who, source: "apple", livemode: false, status: "paid" });
        await ledger.insertOnce(sandbox);
        expect(await ledger.holdScan(sandbox.id, mine)).toBe(true);
        expect(await peekScan(ledger, who, mine, true)).toBe("paid_unused");
        const got = await claimScanFor(ledger, who, mine, true, LATER);
        expect(got).toMatchObject({ ok: true, scan: { id: sandbox.id } });
        // the live free scan is the account's own, untouched; no test-mode free row was written
        const free = (await ledger.forAccount(who)).filter((p) => p.source === "free");
        expect(free.map((p) => p.livemode)).toEqual([true]);
        expect(await claimScanFor(ledger, who, other, true, LATER)).toMatchObject({ ok: true, scan: { source: "free", livemode: true } });
        // released after a non-answer, it goes back to the account and live mode never claims it again
        expect(await ledger.releaseScan(sandbox.id, mine)).toBe(true);
        expect(await claimScanFor(ledger, who, caseId(), true, LATER)).toEqual({ ok: false, error: "payment_needed" });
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
        expect((await ledger.claimScan(who, c, false))?.id).toBe(free.id);
        expect((await ledger.claimScan(who, c, false))?.id).toBe(free.id);
        const other = caseId();
        expect((await ledger.claimScan(who, other, false))?.id).toBe(paid.id);
        expect(await ledger.claimScan(who, caseId(), false)).toBeNull();
        expect(await ledger.releaseScan(free.id, other)).toBe(false);
        expect(await ledger.releaseScan(free.id, c)).toBe(true);
        expect((await ledger.get(free.id))?.caseId).toBeUndefined();
        expect((await ledger.claimScan(who, caseId(), false))?.id).toBe(free.id);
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
        expect(await ledger.claimScan(who, caseId(), false)).toBeNull();
        expect(await ledger.releaseScan(used.id, c)).toBe(false);
      });

      it("two cases claiming the account's one scan at the same moment: one gets it", async () => {
        const ledger = make();
        const who = account();
        await ledger.insertOnce(row({ accountId: who, source: "free", status: "paid" }));
        const got = await Promise.all([ledger.claimScan(who, caseId(), false), ledger.claimScan(who, caseId(), false)]);
        expect(got.filter(Boolean)).toHaveLength(1);
      });

      it("A3: useScan marks a claimed scan used once, only for the case that holds it; a used scan is never released", async () => {
        const ledger = make();
        const who = account();
        const p = row({ accountId: who, status: "paid", amountCents: 99 });
        await ledger.insertOnce(p);
        const [c, other] = [caseId(), caseId()];
        expect(await ledger.useScan(p.id, c, LATER)).toBe(false); // not claimed yet
        expect((await ledger.claimScan(who, c, false))?.id).toBe(p.id);
        expect(await ledger.useScan(p.id, other, LATER)).toBe(false);
        const both = await Promise.all([ledger.useScan(p.id, c, LATER), ledger.useScan(p.id, c, LATER)]);
        expect(both.sort()).toEqual([false, true]);
        expect(await ledger.get(p.id)).toMatchObject({ caseId: c, usedAt: LATER });
        expect(await ledger.releaseScan(p.id, c)).toBe(false);
        expect((await ledger.get(p.id))?.caseId).toBe(c);
        // a refunded scan the case holds is not used
        const r = row({ accountId: who, status: "paid", caseId: other });
        await ledger.insertOnce(r);
        await ledger.move(r.id, "refunded", { at: LATER });
        expect(await ledger.useScan(r.id, other, LATER)).toBe(false);
      });
    });

    describe("the free first scan (scanEntitlement)", () => {
      it("A1: the first scan in a mode is free, once per account; the next case asks for payment; a re-run on the case keeps its scan", async () => {
        const ledger = make();
        const who = account();
        const [c1, c2] = [caseId(), caseId()];
        const first = await claimScanFor(ledger, who, c1, false, AT);
        expect(first).toMatchObject({ ok: true, scan: { source: "free", livemode: false, status: "paid", amountCents: 0, caseId: c1 } });
        if (!first.ok) throw new Error("no scan");
        expect(await ledger.useScan(first.scan.id, c1, AT)).toBe(true);
        expect(await claimScanFor(ledger, who, c2, false, LATER)).toEqual({ ok: false, error: "payment_needed" });
        expect(await claimScanFor(ledger, who, c1, false, LATER)).toMatchObject({ ok: true, scan: { id: first.scan.id } });
        expect((await ledger.forAccount(who)).filter((p) => p.source === "free")).toHaveLength(1);
      });

      it("A1: two first scans at the same moment on two cases give exactly one free scan and one payment_needed", async () => {
        const ledger = make();
        const who = account();
        const got = await Promise.all([claimScanFor(ledger, who, caseId(), false, AT), claimScanFor(ledger, who, caseId(), false, AT)]);
        expect(got.filter((g) => g.ok)).toHaveLength(1);
        expect(got.filter((g) => !g.ok)).toEqual([{ ok: false, error: "payment_needed" }]);
        expect((await ledger.forAccount(who)).filter((p) => p.source === "free")).toHaveLength(1);
      });

      it("A1: after the free scan, the oldest unused paid scan of the mode is claimed", async () => {
        const ledger = make();
        const who = account();
        const older = row({ accountId: who, status: "paid", amountCents: 99 });
        const newer = row({ accountId: who, status: "paid", amountCents: 99 });
        await ledger.insertOnce(older);
        await ledger.insertOnce(newer);
        const free = await claimScanFor(ledger, who, caseId(), false, AT);
        expect(free.ok && free.scan.source).toBe("free");
        expect(await claimScanFor(ledger, who, caseId(), false, AT)).toMatchObject({ ok: true, scan: { id: older.id } });
      });

      it("A2: a test-mode free scan does not use up the live one, and a test paid scan cannot be claimed in live mode", async () => {
        const ledger = make();
        const who = account();
        const test = await claimScanFor(ledger, who, caseId(), false, AT);
        if (!test.ok) throw new Error("no test scan");
        await ledger.useScan(test.scan.id, test.scan.caseId!, AT);
        const live = await claimScanFor(ledger, who, caseId(), true, AT);
        expect(live).toMatchObject({ ok: true, scan: { source: "free", livemode: true } });
        if (!live.ok) throw new Error("no live scan");
        await ledger.useScan(live.scan.id, live.scan.caseId!, AT);
        // an unused test paid scan stays out of live mode, and is still there in test mode
        const paidTest = row({ accountId: who, status: "paid", amountCents: 99, livemode: false });
        await ledger.insertOnce(paidTest);
        expect(await ledger.claimScan(who, caseId(), true)).toBeNull();
        expect(await claimScanFor(ledger, who, caseId(), true, AT)).toEqual({ ok: false, error: "payment_needed" });
        expect(await claimScanFor(ledger, who, caseId(), false, AT)).toMatchObject({ ok: true, scan: { id: paidTest.id } });
      });

      it("A2: a case holding an unused scan of the other mode gives it back and takes this mode's; a used one is a re-run", async () => {
        const ledger = make();
        const who = account();
        const c = caseId();
        const test = await claimScanFor(ledger, who, c, false, AT);
        if (!test.ok) throw new Error("no test scan");
        const live = await claimScanFor(ledger, who, c, true, AT);
        expect(live).toMatchObject({ ok: true, scan: { source: "free", livemode: true, caseId: c } });
        expect((await ledger.get(test.scan.id))?.caseId).toBeUndefined();
        // a used `open` row from before the switch: a re-run in either mode, and nothing new is claimed
        const old = caseId();
        const open = row({ accountId: who, source: "open", status: "paid", amountCents: 0, caseId: old, usedAt: AT });
        await ledger.insertOnce(open);
        expect(await claimScanFor(ledger, who, old, true, LATER)).toMatchObject({ ok: true, scan: { id: open.id } });
      });

      it("two requests for the same case at the same moment both get the case's one scan", async () => {
        const ledger = make();
        const who = account();
        const c = caseId();
        const got = await Promise.all([claimScanFor(ledger, who, c, false, AT), claimScanFor(ledger, who, c, false, AT)]);
        expect(got.map((g) => g.ok && g.scan.caseId)).toEqual([c, c]);
        expect(new Set(got.map((g) => g.ok && g.scan.id)).size).toBe(1);
      });

      it("a refunded scan the case holds allows no re-run", async () => {
        const ledger = make();
        const who = account();
        const c = caseId();
        const p = row({ accountId: who, status: "paid", amountCents: 99, caseId: c, usedAt: AT });
        await ledger.insertOnce(p);
        await ledger.move(p.id, "refunded", { at: LATER });
        expect(await claimScanFor(ledger, who, c, false, LATER)).toEqual({ ok: false, error: "payment_needed" });
      });

      it("A13: a deleted case gives back the scan it claimed and did not use; a used scan stays with its case", async () => {
        const ledger = make();
        const who = account();
        const [c, done] = [caseId(), caseId()];
        const held = await claimScanFor(ledger, who, c, false, AT);
        if (!held.ok) throw new Error("no scan");
        const used = row({ accountId: who, status: "paid", amountCents: 99, caseId: done, usedAt: AT });
        await ledger.insertOnce(used);
        await releaseHeldScan(ledger, who, c);
        await releaseHeldScan(ledger, who, done);
        expect((await ledger.get(held.scan.id))?.caseId).toBeUndefined();
        expect(await ledger.get(used.id)).toMatchObject({ caseId: done, usedAt: AT });
        expect(await claimScanFor(ledger, who, caseId(), false, LATER)).toMatchObject({ ok: true, scan: { id: held.scan.id } });
      });
    });

    describe("the before-running key (peekScan) and the settle on the next visit (PR 6a)", () => {
      /** Each ledger state, its key, and what claimScanFor then does: the key never promises what the claim refuses. */
      it("each key says what the claim then does, and reading it writes nothing", async () => {
        const ledger = make();
        const who = account();
        const [c1, c2, c3, c4] = [caseId(), caseId(), caseId(), caseId()];
        const check = async (c: string, key: string, claim: "free" | "stripe" | "held" | "refused") => {
          const before = JSON.stringify(await ledger.forAccount(who));
          expect(await peekScan(ledger, who, c, false)).toBe(key);
          expect(JSON.stringify(await ledger.forAccount(who))).toBe(before);
          const got = await claimScanFor(ledger, who, c, false, LATER);
          if (claim === "refused") expect(got).toEqual({ ok: false, error: "payment_needed" });
          else if (claim === "held") expect(got).toMatchObject({ ok: true, scan: { caseId: c, usedAt: expect.any(String) } });
          else expect(got).toMatchObject({ ok: true, scan: { source: claim, caseId: c } });
          return got;
        };
        const first = await check(c1, "free_first", "free");
        if (first.ok) await ledger.useScan(first.scan.id, c1, LATER);
        await check(c1, "rerun", "held");
        await check(c2, "pay", "refused");
        const paid = row({ accountId: who, status: "paid", amountCents: 99, intendedCaseId: c3 });
        await ledger.insertOnce(paid);
        await check(c3, "paid_unused", "stripe");
        // a live scan does not stand in for this mode's: test mode still asks for payment
        await ledger.insertOnce(row({ accountId: who, livemode: true, status: "paid", amountCents: 99 }));
        await check(c4, "pay", "refused");
        const used = (await ledger.get(paid.id))!;
        await ledger.useScan(used.id, c3, LATER);
        await ledger.move(used.id, "refunded", { at: LATER });
        await check(c3, "no_rerun", "refused");
      });

      it("a refunded scan the case holds unused goes back, and the case takes another", async () => {
        const ledger = make();
        const who = account();
        const c = caseId();
        const p = row({ accountId: who, status: "paid", amountCents: 99, caseId: c });
        await ledger.insertOnce(p);
        await ledger.move(p.id, "refunded", { at: LATER });
        const got = await claimScanFor(ledger, who, c, false, LATER);
        expect(got).toMatchObject({ ok: true, scan: { source: "free", caseId: c } });
        expect((await ledger.get(p.id))?.caseId).toBeUndefined();
      });

      it("settleHeldScan uses the scan an answer left claimed, or gives it back; a used one is left alone", async () => {
        const ledger = make();
        const who = account();
        const [c1, c2] = [caseId(), caseId()];
        const held = await claimScanFor(ledger, who, c1, false, AT);
        if (!held.ok) throw new Error("no scan");
        await settleHeldScan(ledger, who, c1, true, LATER);
        expect(await ledger.get(held.scan.id)).toMatchObject({ caseId: c1, usedAt: LATER });
        await settleHeldScan(ledger, who, c1, false, LATER);
        expect(await ledger.get(held.scan.id)).toMatchObject({ caseId: c1, usedAt: LATER });
        const paid = row({ accountId: who, status: "paid", amountCents: 99 });
        await ledger.insertOnce(paid);
        const second = await claimScanFor(ledger, who, c2, false, AT);
        expect(second).toMatchObject({ ok: true, scan: { id: paid.id } });
        await settleHeldScan(ledger, who, c2, false, LATER);
        expect((await ledger.get(paid.id))?.caseId).toBeUndefined();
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
