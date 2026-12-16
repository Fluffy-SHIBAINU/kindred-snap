import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SupabaseStore, type SupabaseLike } from "@/lib/adapters/store/supabase";
import { TRANSITIONS, type CaseState } from "@/lib/case/state";
import type { Action, ActionKind, AuditEvent, Case, Consent, Document, DocumentKind, Finding, Purchase, PurchaseKind, PurchaseSource, PurchaseStatus, Resolution, ResponseLetter } from "@/lib/types";

/**
 * Drift guard between the Supabase store and supabase/migrations/*.sql, read as text (no database).
 * The store writes every object key as a column, so a field or a union member the migration lacks
 * would otherwise only fail in production.
 */

const MIGRATIONS = join(process.cwd(), "supabase", "migrations");
const sql = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(MIGRATIONS, f), "utf8")).join("\n");

/** Split on commas outside parentheses and quotes. */
function splitTop(body: string): string[] {
  const parts: string[] = [];
  let depth = 0, quoted = false, cur = "";
  for (const ch of body) {
    if (ch === "'") quoted = !quoted;
    else if (!quoted && ch === "(") depth++;
    else if (!quoted && ch === ")") depth--;
    if (ch === "," && depth === 0 && !quoted) { parts.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

// shortcut: reads only one-line `create table ... (...);` column definitions and one-line `alter table t add column [if not exists] c ...;`; upgrade to a real SQL parser once a migration adds a column any other way or puts an `in (...)` check in a table-level constraint (those are not read).
const CREATE = /^create table (?:if not exists )?(\w+) \((.*)\);$/;
const NOT_A_COLUMN = new Set(["constraint", "primary", "unique", "foreign", "check", "exclude"]);
const columns: Record<string, Set<string>> = {};
const checks: Record<string, string[]> = {};
const unparsed: string[] = [];
// A later migration that replaces a check (0005: `alter table t drop constraint c, add constraint c check (col in (...))`)
// replaces that column's list; migrations are read in file order.
const REPLACED_CHECK = /^alter table (\w+) .*\badd constraint \w+ check \((\w+) in \(([^)]*)\)\);$/;
const ADDED_COLUMN = /^alter table (\w+) add column (?:if not exists )?(\w+) [^,]*;$/;
for (const line of sql.split("\n").map((l) => l.trim())) {
  const replaced = REPLACED_CHECK.exec(line);
  if (replaced) checks[`${replaced[1]}.${replaced[2]}`] = [...replaced[3].matchAll(/'([^']*)'/g)].map((v) => v[1]);
  const added = ADDED_COLUMN.exec(line);
  if (added) (columns[added[1]] ??= new Set()).add(added[2]);
  if (!/^create table\b/i.test(line)) continue;
  const m = CREATE.exec(line);
  if (!m) { unparsed.push(line); continue; }
  const [, table, body] = m;
  const cols = (columns[table] ??= new Set());
  for (const def of splitTop(body)) {
    const name = def.split(/\s+/)[0].toLowerCase();
    if (NOT_A_COLUMN.has(name)) continue;
    cols.add(name);
    const check = /\bcheck \((\w+) in \(([^)]*)\)\)/.exec(def);
    if (check) checks[`${table}.${check[1]}`] = [...check[2].matchAll(/'([^']*)'/g)].map((v) => v[1]);
  }
}

/** Records the row of every upsert and insert, per table. */
function recordingClient() {
  const written: Record<string, Set<string>> = {};
  const note = (table: string, row: object) => { for (const k of Object.keys(row)) (written[table] ??= new Set()).add(k); };
  const client = {
    from(table: string) {
      return {
        upsert(row: object) { note(table, row); return Promise.resolve({ data: null, error: null }); },
        insert(row: object) {
          note(table, row);
          return { select: () => Promise.resolve({ data: [{ ...row, id: 1 }], error: null }) };
        },
      };
    },
  } as unknown as SupabaseLike;
  return { client, written };
}

// Required<> makes typecheck fail until a new optional field is set here, so the key reaches the column check.
const ref = { documentId: "doc-1", page: 1, line: 1, quote: "q", bbox: [0, 0, 1, 1] as [number, number, number, number] };
const consent: Required<Consent> = { caseId: "c1", grantedAt: "2026-11-09T00:00:00.000Z", grantedBy: "u1", role: "helper", scope: "case" };
const sampleCase: Required<Case> = {
  id: "c1", code: "ABC123", state: "created", patientName: "Synthetic Patient", helperName: "Synthetic Helper",
  hospitalName: "Demo Hospital", hospitalCcn: "000000", ownerId: "u1", fixtureKey: "walk", consent,
  income: { annualCents: 1, householdSize: 1, source: "typed" }, dueDate: "2026-12-01", balanceCents: 1,
  eligibility: { fplPercent: 100, status: "discount", discountPercent: 50, quote: "q", sourceUrl: "https://example.test", hospitalCcn: "000000", basis: "synthetic_policy" },
  steps: [{ key: "read", title: "t", status: "done", summary: "s" }], sentAt: "2026-11-09T00:00:00.000Z",
  createdAt: "2026-11-09T00:00:00.000Z", updatedAt: "2026-11-09T00:00:00.000Z", deletedAt: "2026-11-09T00:00:00.000Z",
};
const sampleDocument: Required<Document> = {
  id: "d1", caseId: "c1", kind: "bill", fileName: "bill.png", pages: 1,
  fields: [{ key: "k", value: "v", originalValue: "v", editedBy: "u1", editedAt: "2026-11-09T00:00:00.000Z", source: ref, confidence: 1 }],
  billLines: [{ n: 1, code: "x", description: "d", serviceDate: "2026-11-01", chargeCents: 1, source: ref }],
  billTotals: { totalChargesCents: 1, adjustmentsCents: 0, insurancePaidCents: 0, patientOwesCents: 1, dueDate: "2026-12-01", statementDate: "2026-11-01", source: ref },
  msnLines: [{ n: 1, code: "x", service: "s", serviceDate: "2026-11-01", billedCents: 1, approvedCents: 1, medicarePaidCents: 0, youMayBeBilledCents: 1, note: "n", source: ref }],
  msnTotals: { maxYouMayBeBilledCents: 1, period: "p", source: ref },
  text: "t", status: "readable", uploadedAt: "2026-11-09T00:00:00.000Z", storagePath: "cases/c1/d1.jpg",
};
const sampleFinding: Required<Finding> = {
  id: "f1", caseId: "c1", kind: "possible_duplicate", amountCents: 1, confidence: "likely", explanation: "e",
  evidence: [ref], requiresReview: true, staffStatus: "dismissed", dismissReason: "r",
};
const sampleAction: Required<Action> = {
  id: "a1", caseId: "c1", kind: "correction_request", title: "t", draft: "d", status: "approved",
  approvedBy: "u1", approvedAt: "2026-11-09T00:00:00.000Z", sentAt: "2026-11-09T00:00:00.000Z", validatedNumbers: ["$1.00"],
};
const sampleResolution: Required<Resolution> = {
  caseId: "c1", estimatedOpportunityCents: 1, confirmedAdjustmentCents: 1, actualSavingsCents: 1, basisDocumentId: "d1",
  recordedBy: "u1", recordedAt: "2026-11-09T00:00:00.000Z",
};
const sampleResponse: Required<ResponseLetter> = {
  id: "r1", caseId: "c1", text: "t", quotedLine: "q", tierApplied: 1, newBalanceCents: 0, receivedAt: "2026-11-09T00:00:00.000Z", simulated: true,
};
const samplePurchase: Required<Purchase> = {
  id: "p1", accountId: "kindred:a", kind: "case_review", source: "stripe", livemode: false, status: "paid", intendedCaseId: "c1", caseId: "c1",
  amountCents: 4999, currency: "usd", promo: "p", stripeCheckoutSessionId: "cs_test_1", stripePaymentIntentId: "pi_1", appleTransactionId: "2000000001", hospitalCcn: "000000",
  sheetVersion: "v1", refundNote: "n", createdAt: "2026-11-09T00:00:00.000Z", expiresAt: "2026-11-09T00:00:00.000Z", paidAt: "2026-11-09T00:00:00.000Z",
  usedAt: "2026-11-09T00:00:00.000Z", deliveredAt: "2026-11-09T00:00:00.000Z", fraudWarningAt: "2026-11-09T00:00:00.000Z",
};
const sampleAudit: Required<Omit<AuditEvent, "id" | "caseId">> = { at: "2026-11-09T00:00:00.000Z", actor: "u1", role: "helper", action: "case.created", details: { k: "v" } };

// The tables the store writes. stripe_events is written only inside purchase_move (0004_purchases.sql), photo_reads only inside photo_read_claim (0009_photo_reads.sql).
const STORE_TABLES = ["cases", "documents", "findings", "actions", "resolutions", "consents", "responses", "audit_events", "meta", "accounts", "purchases", "apple_notices"];

describe("supabase migration columns", () => {
  it("parses every create table in the migrations", () => {
    expect(unparsed).toEqual([]);
    for (const t of STORE_TABLES) expect(columns[t]?.size ?? 0, t).toBeGreaterThan(0);
  });

  it("has a column for every key the store writes", async () => {
    const { client, written } = recordingClient();
    const store = new SupabaseStore(client);
    await store.cases.put(sampleCase);
    await store.documents.put(sampleDocument);
    await store.findings.put(sampleFinding);
    await store.actions.put(sampleAction);
    await store.resolutions.put(sampleResolution);
    await store.consents.put(consent);
    await store.responses.put(sampleResponse);
    await store.appendAudit("c1", sampleAudit);
    await store.meta.set("k", "v");
    await store.accounts.touch("kindred:a", "a@example.test", "2026-11-09T00:00:00.000Z");
    await store.accounts.saveName("kindred:a", "a@example.test", "A", "2026-11-09T00:00:00.000Z");
    await store.purchases.insertOnce(samplePurchase);
    await store.purchases.recordNotice("notice-1", "REFUND");

    expect(Object.keys(written).sort()).toEqual([...STORE_TABLES].sort());
    for (const [table, keys] of Object.entries(written)) {
      const missing = [...keys].filter((k) => !columns[table]?.has(k));
      expect(missing, `${table} keys the migration lacks`).toEqual([]);
    }
  });
});

// Each record lists a union's members; a new member breaks typecheck until it is added here.
const COMPARED: Record<string, string[]> = {
  "cases.state": Object.keys(TRANSITIONS satisfies Record<CaseState, unknown>),
  "documents.kind": Object.keys({ bill: true, msn: true, income: true, response_letter: true } satisfies Record<DocumentKind, true>),
  "documents.status": Object.keys({ readable: true, unreadable: true, pending: true } satisfies Record<Document["status"], true>),
  "findings.confidence": Object.keys({ likely: true, possible: true, insufficient: true } satisfies Record<Finding["confidence"], true>),
  "findings.staff_status": Object.keys({ confirmed: true, dismissed: true } satisfies Record<NonNullable<Finding["staffStatus"]>, true>),
  "actions.kind": Object.keys({ correction_request: true, information_request: true, assistance_application: true } satisfies Record<ActionKind, true>),
  "actions.status": Object.keys({ drafted: true, approved: true, sent_simulated: true, responded: true } satisfies Record<Action["status"], true>),
  "consents.role": Object.keys({ patient: true, helper: true } satisfies Record<Consent["role"], true>),
  "purchases.kind": Object.keys({ fast_scan: true, case_review: true } satisfies Record<PurchaseKind, true>),
  "purchases.source": Object.keys({ free: true, open: true, stripe: true, apple: true } satisfies Record<PurchaseSource, true>),
  "purchases.status": Object.keys({ pending: true, paid: true, expired: true, refunded: true, disputed: true, duplicate_paid: true } satisfies Record<PurchaseStatus, true>),
};
const SKIPPED: Record<string, string> = {
  "profiles.role": "Role in types.ts also covers the system audit actor, which is never a profile.",
};

describe("supabase migration check lists", () => {
  it("compares or skips every parsed check list", () => {
    const uncovered = Object.keys(checks).filter((k) => !(k in COMPARED) && !SKIPPED[k]?.trim());
    expect(uncovered).toEqual([]);
    for (const k of Object.keys(SKIPPED)) expect(checks[k], `skip entry ${k} names a parsed check`).toBeDefined();
  });

  for (const [key, members] of Object.entries(COMPARED)) {
    it(`${key} matches the TypeScript union`, () => {
      expect(checks[key], `${key} check list`).toBeDefined();
      expect([...checks[key]].sort()).toEqual([...members].sort());
    });
  }
});
