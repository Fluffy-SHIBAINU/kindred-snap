import { describe, expect, it } from "vitest";
import { FakeWaive, syntheticHeld, syntheticSheet, type FakeAnswer } from "@/lib/adapters/waive";
import { CLEARED, sheetGate, type ClearedEntry } from "@/lib/cleared";
import { appleMode, paymentMode } from "@/lib/server/paymentSwitch";
import { fastScanPagesOn } from "@/lib/server/scan";

// Synthetic hospitals only. 22xxxx is a Massachusetts-style CMS number; 45xxxx a Texas-style one.
const MA = "229901";
const TX = "459901";

const gate = (ccn: string, answer: FakeAnswer, cleared: readonly ClearedEntry[] = [{ ccn, version: 3 }]) => {
  const waive = new FakeWaive({ [ccn]: answer });
  return { waive, result: sheetGate(ccn, waive, cleared) };
};

describe("the cleared list", () => {
  it("holds the three hospitals the owner cleared (2026-12-16), at their versions, none with the insured quote checked", () => {
    expect(CLEARED).toEqual([
      { ccn: "220086", version: 8 },
      { ccn: "220163", version: 14 },
      { ccn: "220001", version: 13 },
    ]);
  });

  it("with the real list and FAST_SCAN and PAYMENTS_SCAN unset, the pages, Home's entry and both payments stay off", () => {
    expect(fastScanPagesOn({})).toBe(false);
    expect(paymentMode("fast_scan", {})).toEqual({ on: false, reason: "PAYMENTS_SCAN is off" });
    expect(appleMode({})).toEqual({ on: false, reason: "PAYMENTS_SCAN is off" });
  });

  it("with the real list, a listed hospital whose sheet is at another version is refused", async () => {
    for (const { ccn, version } of CLEARED) {
      for (const v of [version - 1, version + 1]) {
        const waive = new FakeWaive({ [ccn]: { body: syntheticSheet(ccn, v, "MA") } });
        expect(await sheetGate(ccn, waive)).toEqual({ ok: false, reason: "version_mismatch" });
      }
    }
  });

  it("paymentMode still refuses live while the list is empty", () => {
    const live = {
      PAYMENTS_SCAN: "live",
      PAYMENTS_CASE: "live",
      STRIPE_PRICE_FAST_SCAN: "price_scan",
      STRIPE_PRICE_CASE_REVIEW: "price_case",
      STRIPE_WEBHOOK_SECRET: "whsec_x",
      STRIPE_SECRET_KEY: "sk_live_x",
      STORE: "supabase",
    };
    expect(paymentMode("fast_scan", live, [])).toEqual({ on: false, reason: "live mode needs a cleared hospital" });
    expect(paymentMode("case_review", live, [])).toEqual({ on: false, reason: "live mode needs a cleared hospital" });
    expect(paymentMode("fast_scan", live, [{ ccn: TX, version: 1 }])).toMatchObject({ on: true, mode: "live" });
  });
});

describe("sheetGate: may Snap answer from this hospital's sheet now?", () => {
  it("off the list: no, and Waive is not read", async () => {
    const { waive, result } = gate(TX, { body: syntheticSheet(TX, 3, "TX") }, []);
    expect(await result).toEqual({ ok: false, reason: "not_cleared" });
    expect(waive.asked).toEqual([]);
  });

  it("with the shipped list a hospital off it is not cleared", async () => {
    const waive = new FakeWaive({ [TX]: { body: syntheticSheet(TX, 3, "TX") } });
    expect(await sheetGate(TX, waive)).toEqual({ ok: false, reason: "not_cleared" });
  });

  it("a non-MA state at the cleared version: yes, with the eligibility body as Waive served it", async () => {
    const body = syntheticSheet(TX, 3, "TX");
    const got = await gate(TX, { body }).result;
    expect(got).toMatchObject({ ok: true, sheet: { ccn: TX, state: "TX", version: 3, held: false } });
    expect(got.ok && got.sheet.eligibility).toEqual(body.eligibility);
  });

  it("held: no", async () => {
    expect(await gate(TX, { body: syntheticHeld(TX, "TX") }).result).toEqual({ ok: false, reason: "sheet_held" });
  });

  it("Waive serves a newer version than the cleared one: no; an older one: no", async () => {
    expect(await gate(TX, { body: syntheticSheet(TX, 4, "TX") }).result).toEqual({ ok: false, reason: "version_mismatch" });
    expect(await gate(TX, { body: syntheticSheet(TX, 2, "TX") }).result).toEqual({ ok: false, reason: "version_mismatch" });
  });

  it("missing: no", async () => {
    expect(await gate(TX, "missing").result).toEqual({ ok: false, reason: "sheet_missing" });
  });

  it("unreachable or an error: no", async () => {
    expect(await gate(TX, "unreachable").result).toEqual({ ok: false, reason: "waive_unreachable" });
    expect(await gate(TX, "error").result).toEqual({ ok: false, reason: "waive_error" });
    expect(await gate(TX, { body: "<html>Sign in</html>" }).result).toEqual({ ok: false, reason: "waive_error" });
  });

  it("MA with a person's second check on the cleared version: yes", async () => {
    expect(await gate(MA, { body: syntheticSheet(MA, 3, "MA", { kind: "person" }) }).result).toMatchObject({ ok: true, sheet: { version: 3 } });
  });

  it("MA with an AI second check: no; an AI check never counts", async () => {
    expect(await gate(MA, { body: syntheticSheet(MA, 3, "MA", { kind: "ai" }) }).result).toEqual({ ok: false, reason: "no_person_check" });
  });

  it("MA with no second check: no", async () => {
    expect(await gate(MA, { body: syntheticSheet(MA, 3, "MA") }).result).toEqual({ ok: false, reason: "no_person_check" });
    expect(await gate(MA, { body: { ...syntheticSheet(MA, 3, "MA"), second_check: null } }).result).toEqual({ ok: false, reason: "no_person_check" });
  });

  it("MA with a person's check that published another version: no", async () => {
    const body = syntheticSheet(MA, 3, "MA", { kind: "person", published_version: 2 });
    expect(await gate(MA, { body }).result).toEqual({ ok: false, reason: "no_person_check" });
  });

  it("a sheet with no state, or an MA-numbered hospital, is held to the MA rule", async () => {
    const noState = { ...syntheticSheet(TX, 3, "TX"), hospital: { ...syntheticSheet(TX, 3, "TX").hospital, state: undefined } };
    expect(await gate(TX, { body: noState }).result).toEqual({ ok: false, reason: "no_person_check" });
    expect(await gate(MA, { body: syntheticSheet(MA, 3, "TX") }).result).toEqual({ ok: false, reason: "no_person_check" });
  });

  it("a non-MA state needs no second check, and an AI one does not hurt", async () => {
    expect((await gate(TX, { body: syntheticSheet(TX, 3, "TX", { kind: "ai" }) }).result).ok).toBe(true);
  });
});
