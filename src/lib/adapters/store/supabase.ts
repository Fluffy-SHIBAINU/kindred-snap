import { createClient } from "@supabase/supabase-js";
import type { Account, Action, AuditEvent, Case, Consent, Document, Finding, MoveResult, Purchase, Resolution, ResponseLetter } from "@/lib/types";
import { PurchaseNotFound, type Accounts, type Collection, type Files, type Meta, type PhotoReadClaim, type PhotoReads, type Purchases, type Store } from "./types";

/** Next.js memoises identical GET fetches within one render; a row written moments earlier would then read back as missing. Every Supabase call gets its own signal and no-store, which opts out. */
const noMemoFetch: typeof fetch = (input, init) => fetch(input, { ...init, cache: "no-store", signal: init?.signal ?? new AbortController().signal });

/** PostgREST's error; `code` is Postgres's SQLSTATE (23505 unique violation, P0002 raised by purchase_move). */
type DbError = { message: string; code?: string };
type Result = PromiseLike<{ data: unknown; error: DbError | null }>;
type Query = Result & { eq(column: string, value: unknown): Query; like(column: string, pattern: string): Query; order(column: string, opts?: { ascending?: boolean }): Query; range(from: number, to: number): Query };
/** A conditional update: every filter is part of the one UPDATE statement; select() returns the rows it changed. */
type Update = { eq(column: string, value: unknown): Update; is(column: string, value: null): Update; select(columns?: string): Result };
type Counted = PromiseLike<{ count: number | null; error: { message: string } | null }>;
/** The slice of the supabase-js client the store uses, so tests can pass a fake. */
export type SupabaseLike = {
  from(table: string): {
    select(columns?: string, opts?: { count: "exact"; head: true }): Query;
    insert(row: object): { select(columns?: string): Query };
    upsert(row: object): Result;
    delete(): { eq(column: string, value: unknown): Query };
    update(row: object): Update;
  };
  rpc(fn: string, args: object): Result;
  /** Supabase Storage, the private `documents` bucket only. */
  storage: {
    from(bucket: string): {
      upload(path: string, body: Uint8Array, opts: { contentType: string; upsert: boolean }): PromiseLike<{ error: { message: string } | null }>;
      download(path: string): PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
      remove(paths: string[]): PromiseLike<{ error: { message: string } | null }>;
    };
  };
};

/** The private bucket of 0001_init.sql. A failed call throws with the bucket's name only, never the path. */
function filesOn(db: SupabaseLike): Files {
  const bucket = () => db.storage.from("documents");
  return {
    put: async (path, bytes, contentType) => {
      const { error } = await bucket().upload(path, bytes, { contentType, upsert: false });
      if (error) throw new Error(`storage documents: upload failed: ${error.message}`);
    },
    get: async (path) => {
      const { data, error } = await bucket().download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    // Storage answers a path that is not there with no error, so a stopped deletion runs again
    remove: async (paths) => {
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`storage documents: remove failed: ${error.message}`);
    },
  };
}

/** 0009_photo_reads.sql: photo_read_claim counts one read only while both limits allow it, under one lock per day. */
function photoReadsOn(db: SupabaseLike): PhotoReads {
  return {
    claim: async (accountId, day, perAccount, perDay) =>
      (await run<PhotoReadClaim>("photo_read_claim", db.rpc("photo_read_claim", { p_account: accountId, p_day: day, p_account_max: perAccount, p_total_max: perDay }))),
    forgetAccount: async (accountId) => void (await run("photo_reads", db.from("photo_reads").delete().eq("account_id", accountId))),
  };
}

type Row = Record<string, unknown>;
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** A failed call, keeping Postgres's SQLSTATE so a caller can tell a unique violation from any other failure. */
class SupabaseError extends Error {
  constructor(table: string, public readonly error: DbError) {
    super(`supabase ${table}: ${error.message}`);
  }
}
const sqlstate = (e: unknown) => (e instanceof SupabaseError ? e.error.code : undefined);

async function run<T>(table: string, q: Result): Promise<T> {
  const { data, error } = await q;
  if (error) throw new SupabaseError(table, error);
  return data as T;
}

/**
 * One table. `opt` are optional fields: written as null when absent (so an upsert clears them) and dropped
 * when null on read. `keepNull` are fields whose type allows null, kept as null on read.
 */
class SupaCollection<T extends object> implements Collection<T> {
  constructor(private db: SupabaseLike, private table: string, private key: string, private opt: string[] = [], private keepNull: string[] = []) {}

  toRow(item: T): Row {
    const row: Row = {};
    for (const k of this.opt) row[snake(k)] = null;
    for (const [k, v] of Object.entries(item)) row[snake(k)] = v ?? null;
    return row;
  }

  fromRow(row: Row): T {
    const out: Row = {};
    for (const [col, v] of Object.entries(row)) {
      const k = camel(col);
      if (v === null) { if (this.keepNull.includes(k)) out[k] = null; continue; }
      // bigint arrives as a string from PostgREST; timestamptz as "+00:00", normalised to the app's ISO form
      if (k.endsWith("Cents") && typeof v === "string") out[k] = Number(v);
      else if (k.endsWith("At") && typeof v === "string") out[k] = new Date(v).toISOString();
      else out[k] = v;
    }
    return out as T;
  }

  async get(id: string): Promise<T | null> {
    const rows = await run<Row[]>(this.table, this.db.from(this.table).select("*").eq(snake(this.key), id));
    return rows?.[0] ? this.fromRow(rows[0]) : null;
  }
  async list(filter?: Partial<T>): Promise<T[]> {
    let q = this.db.from(this.table).select("*");
    for (const [k, v] of Object.entries(filter ?? {})) q = q.eq(snake(k), v);
    return ((await run<Row[]>(this.table, q)) ?? []).map((r) => this.fromRow(r));
  }
  async put(item: T): Promise<void> {
    await run(this.table, this.db.from(this.table).upsert(this.toRow(item)));
  }
  async removeFor(caseId: string): Promise<void> {
    await run(this.table, this.db.from(this.table).delete().eq("case_id", caseId));
  }
}

/** The `purchases` ledger. The status move is the database function purchase_move; claim, release and use are single conditional updates. */
function purchasesOn(db: SupabaseLike): Purchases {
  const col = new SupaCollection<Purchase>(db, "purchases", "id");
  const byTime = (a: Purchase, b: Purchase) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);
  const first = async (filter: Partial<Purchase>) => (await col.list(filter)).sort(byTime)[0] ?? null;
  const changed = async (q: Result) => ((await run<Row[]>("purchases", q)) ?? []).map((r) => col.fromRow(r));
  const forAccount = async (accountId: string) => (await col.list({ accountId })).sort(byTime);
  return {
    insertOnce: async (p) => {
      try {
        await run("purchases", db.from("purchases").insert(col.toRow(p)).select("id"));
        return "ok";
      } catch (e) {
        if (sqlstate(e) === "23505") return "exists";
        throw e;
      }
    },
    get: (id) => col.get(id),
    bySession: (sessionId) => first({ stripeCheckoutSessionId: sessionId }),
    byPaymentIntent: (paymentIntentId) => first({ stripePaymentIntentId: paymentIntentId }),
    forAccount,
    all: async () => {
      const PAGE = 1000;
      const out: Purchase[] = [];
      // shortcut: reads the whole ledger in pages for the admin page; move to grouped counts in SQL once it reaches the tens of thousands
      for (let from = 0; ; from += PAGE) {
        const rows = (await run<Row[]>("purchases", db.from("purchases").select("*").order("created_at").range(from, from + PAGE - 1))) ?? [];
        out.push(...rows.map((r) => col.fromRow(r)));
        if (rows.length < PAGE) return out.sort(byTime);
      }
    },
    attachSession: async (id, sessionId, expiresAt) =>
      (await changed(db.from("purchases").update({ stripe_checkout_session_id: sessionId, expires_at: expiresAt }).eq("id", id).eq("status", "pending").is("stripe_checkout_session_id", null).select("*"))).length > 0,
    byAppleTransaction: (transactionId) => first({ appleTransactionId: transactionId }),
    attachAppleTransaction: async (id, transactionId, livemode) => {
      try {
        const q = db.from("purchases").update({ apple_transaction_id: transactionId, livemode }).eq("id", id).eq("status", "pending").is("apple_transaction_id", null).select("*");
        return (await changed(q)).length > 0 ? "ok" : "not_pending";
      } catch (e) {
        // purchases_one_apple_transaction: another row holds this transaction
        if (sqlstate(e) === "23505") return "taken";
        throw e;
      }
    },
    holdScan: async (id, caseId) => {
      try {
        return (await changed(db.from("purchases").update({ case_id: caseId }).eq("id", id).eq("kind", "fast_scan").eq("status", "paid").is("case_id", null).is("used_at", null).select("*"))).length > 0;
      } catch (e) {
        // purchases_one_scan: the case already holds a scan
        if (sqlstate(e) === "23505") return false;
        throw e;
      }
    },
    noticeSeen: async (id) => ((await run<Row[]>("apple_notices", db.from("apple_notices").select("id").eq("id", id))) ?? []).length > 0,
    recordNotice: async (id, type) => {
      try {
        await run("apple_notices", db.from("apple_notices").insert({ id, type }).select("id"));
      } catch (e) {
        // already recorded
        if (sqlstate(e) !== "23505") throw e;
      }
    },
    claimScan: async (accountId, caseId, livemode) => {
      const held = () => first({ accountId, kind: "fast_scan", caseId });
      const already = await held();
      if (already) return already;
      const usable = (await forAccount(accountId))
        .filter((p) => p.kind === "fast_scan" && p.livemode === livemode && p.status === "paid" && !p.caseId && !p.usedAt)
        .sort((a, b) => (a.source === "free" ? 0 : 1) - (b.source === "free" ? 0 : 1) || byTime(a, b));
      // each try is one conditional update; one that another request won first changes nothing, and the next is tried
      for (const p of usable) {
        try {
          const [won] = await changed(db.from("purchases").update({ case_id: caseId }).eq("id", p.id).eq("livemode", livemode).eq("status", "paid").is("case_id", null).is("used_at", null).select("*"));
          if (won) return won;
        } catch (e) {
          // the case got its scan from a concurrent claim
          if (sqlstate(e) === "23505") return held();
          throw e;
        }
      }
      // every try lost: a request for this same case may have won one, so the case's own row is read again
      return held();
    },
    releaseScan: async (id, caseId) =>
      (await changed(db.from("purchases").update({ case_id: null }).eq("id", id).eq("case_id", caseId).is("used_at", null).select("*"))).length > 0,
    useScan: async (id, caseId, at) =>
      (await changed(db.from("purchases").update({ used_at: at }).eq("id", id).eq("case_id", caseId).eq("status", "paid").is("used_at", null).select("*"))).length > 0,
    move: async (id, move, fields, event) => {
      const args = {
        p_id: id, p_move: move, p_event_id: event?.id ?? null, p_event_type: event?.type ?? null,
        p_fields: { at: fields.at, amount_cents: fields.amountCents, currency: fields.currency, promo: fields.promo, payment_intent_id: fields.paymentIntentId, refund_note: fields.refundNote },
      };
      try {
        return await run<MoveResult>("purchase_move", db.rpc("purchase_move", args));
      } catch (e) {
        if (sqlstate(e) === "P0002") throw new PurchaseNotFound(id);
        throw e;
      }
    },
    forgetAccount: async (accountId, keptAs, keep) => {
      const drop = (id: string) => run("purchases", db.from("purchases").delete().eq("id", id).eq("account_id", accountId));
      for (const p of await forAccount(accountId)) {
        if (!keep(p)) { await drop(p.id); continue; }
        try {
          await changed(db.from("purchases").update({ account_id: keptAs }).eq("id", p.id).eq("account_id", accountId).select("id"));
        } catch (e) {
          // a free row of this kind and mode is already kept under keptAs (an earlier deletion): that one is the record
          if (sqlstate(e) === "23505") await drop(p.id);
          else throw e;
        }
      }
    },
  };
}

function auditFromRow(r: Row): AuditEvent {
  const e: AuditEvent = { id: Number(r.id), caseId: r.case_id as string, at: new Date(r.at as string).toISOString(), actor: r.actor as string, role: r.role as AuditEvent["role"], action: r.action as AuditEvent["action"] };
  if (r.details != null) e.details = r.details as Record<string, unknown>;
  return e;
}

function accountFromRow(r: Row): Account {
  return { id: String(r.id), email: String(r.email), name: r.name == null ? null : String(r.name), firstSeenAt: new Date(r.first_seen_at as string).toISOString(), lastSeenAt: new Date(r.last_seen_at as string).toISOString() };
}

/** Server only: built with the service-role key, which bypasses RLS. Access checks live in src/lib/server/authz.ts. */
export class SupabaseStore implements Store {
  cases: SupaCollection<Case>;
  documents: SupaCollection<Document>;
  findings: SupaCollection<Finding>;
  actions: SupaCollection<Action>;
  resolutions: SupaCollection<Resolution>;
  consents: SupaCollection<Consent>;
  responses: SupaCollection<ResponseLetter>;
  accounts: Accounts;
  purchases: Purchases;
  files: Files;
  photoReads: PhotoReads;
  meta: Meta;

  constructor(private db: SupabaseLike) {
    this.cases = new SupaCollection(db, "cases", "id", ["helperName", "hospitalCcn", "fixtureKey", "dueDate", "balanceCents", "eligibility", "sentAt", "deletedAt"], ["consent", "income"]);
    this.documents = new SupaCollection(db, "documents", "id", ["billLines", "billTotals", "msnLines", "msnTotals", "text", "storagePath"]);
    this.findings = new SupaCollection(db, "findings", "id", ["staffStatus", "dismissReason"], ["amountCents"]);
    this.actions = new SupaCollection(db, "actions", "id", ["approvedBy", "approvedAt", "sentAt"]);
    this.resolutions = new SupaCollection(db, "resolutions", "caseId", ["recordedBy", "recordedAt"], ["confirmedAdjustmentCents", "actualSavingsCents", "basisDocumentId"]);
    this.consents = new SupaCollection(db, "consents", "caseId");
    this.responses = new SupaCollection(db, "responses", "id", [], ["tierApplied"]);
    // upsert merges: PostgREST sets only the columns sent, so a touch keeps `name` and `first_seen_at` (default now()) stays
    this.accounts = {
      get: async (id) => {
        const row = (await run<Row[]>("accounts", db.from("accounts").select("*").eq("id", id)))?.[0];
        return row ? accountFromRow(row) : null;
      },
      touch: async (id, email, now) => void (await run("accounts", db.from("accounts").upsert({ id, email, last_seen_at: now }))),
      saveName: async (id, email, name, now) => void (await run("accounts", db.from("accounts").upsert({ id, email, name, last_seen_at: now }))),
      newest: async (limit) => {
        const rows = await run<Row[]>("accounts", db.from("accounts").select("*").order("last_seen_at", { ascending: false }).range(0, limit - 1));
        const { count, error } = await (db.from("accounts").select("id", { count: "exact", head: true }) as unknown as Counted);
        if (error) throw new Error(`supabase accounts: ${error.message}`);
        return { rows: (rows ?? []).map(accountFromRow), total: count ?? 0 };
      },
      remove: async (id) => void (await run("accounts", db.from("accounts").delete().eq("id", id))),
    };
    this.purchases = purchasesOn(db);
    this.files = filesOn(db);
    this.photoReads = photoReadsOn(db);
    this.meta = {
      get: async (key) => (await run<Row[]>("meta", db.from("meta").select("value").eq("key", key)))?.[0]?.value as string | undefined,
      set: async (key, value) => void (await run("meta", db.from("meta").upsert({ key, value }))),
      delete: async (key) => void (await run("meta", db.from("meta").delete().eq("key", key))),
      // "_" is a LIKE wildcard, so the match is narrowed again here to the literal prefix
      list: async (prefix) =>
        ((await run<Row[]>("meta", db.from("meta").select("key,value").like("key", prefix + "%"))) ?? [])
          .map((r) => [String(r.key), String(r.value)] as [string, string])
          .filter(([k]) => k.startsWith(prefix)),
    };
  }

  static create(env: Record<string, string | undefined> = process.env): SupabaseStore {
    const url = env.NEXT_PUBLIC_SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url) throw new Error("STORE=supabase needs NEXT_PUBLIC_SUPABASE_URL");
    if (!key) throw new Error("STORE=supabase needs SUPABASE_SERVICE_ROLE_KEY (server only; from the Supabase dashboard, Project Settings → API Keys)");
    // db.timeout aborts a stalled PostgREST call after 10 s, well before the 60 s function limit; noMemoFetch's own signal never fires
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: noMemoFetch }, db: { timeout: 10_000 } });
    // the real builder's generics are wider than SupabaseLike; the calls used are the same
    return new SupabaseStore(client as unknown as SupabaseLike);
  }

  async audit(caseId: string): Promise<readonly AuditEvent[]> {
    const rows = await run<Row[]>("audit_events", this.db.from("audit_events").select("*").eq("case_id", caseId).order("id", { ascending: true }));
    return Object.freeze((rows ?? []).map(auditFromRow));
  }
  async appendAudit(caseId: string, event: Omit<AuditEvent, "id" | "caseId">): Promise<AuditEvent> {
    const row = { case_id: caseId, at: event.at, actor: event.actor, role: event.role, action: event.action, details: event.details ?? null };
    const rows = await run<Row[]>("audit_events", this.db.from("audit_events").insert(row).select("*"));
    return auditFromRow(rows[0]);
  }

  async ownerOf(caseId: string): Promise<string | null> {
    return (await this.cases.get(caseId))?.ownerId ?? null;
  }
  listCases(): Promise<Case[]> { return this.cases.list(); }
  /** Pages through owner_id only, PAGE rows at a time (PostgREST caps a response at its max-rows, 1000 by default). */
  async caseCountsByOwner(): Promise<Map<string, number>> {
    const PAGE = 1000;
    const counts = new Map<string, number>();
    // shortcut: reads every case's owner_id in pages; move to a grouped count (an RPC or a view) once cases reach the tens of thousands
    for (let from = 0; ; from += PAGE) {
      const rows = (await run<Row[]>("cases", this.db.from("cases").select("owner_id").order("id").range(from, from + PAGE - 1))) ?? [];
      for (const r of rows) counts.set(String(r.owner_id), (counts.get(String(r.owner_id)) ?? 0) + 1);
      if (rows.length < PAGE) return counts;
    }
  }
  documentsFor(caseId: string): Promise<Document[]> { return this.documents.list({ caseId }); }
  findingsFor(caseId: string): Promise<Finding[]> { return this.findings.list({ caseId }); }
  actionsFor(caseId: string): Promise<Action[]> { return this.actions.list({ caseId }); }

  async deleteCaseData(caseId: string, now: string = new Date().toISOString()): Promise<Case | null> {
    const c = await this.cases.get(caseId);
    if (!c) return null;
    await this.removeFiles(caseId);
    await Promise.all([this.documents, this.findings, this.actions, this.consents, this.responses].map((col) => col.removeFor(caseId)));
    const tombstone: Case = {
      id: c.id, code: c.code, state: "closed", patientName: "deleted", hospitalName: c.hospitalName, hospitalCcn: c.hospitalCcn,
      ownerId: c.ownerId, fixtureKey: c.fixtureKey, consent: null, income: null, steps: [],
      createdAt: c.createdAt, updatedAt: now, deletedAt: now,
    };
    await this.cases.put(tombstone);
    return tombstone;
  }

  /** The case's stored files, before any row: a failure throws and the rows that name the files stay for a retry. */
  private async removeFiles(caseId: string): Promise<void> {
    const paths = (await this.documents.list({ caseId })).flatMap((d) => (d.storagePath ? [d.storagePath] : []));
    if (paths.length) await this.files.remove(paths);
  }

  async purgeCase(caseId: string, ownerId: string): Promise<void> {
    if ((await this.cases.get(caseId))?.ownerId !== ownerId) return;
    await this.removeFiles(caseId);
    // the children's foreign keys cascade, but each is removed first so the steps match the memory store and a stopped run is finished by the next
    await Promise.all([this.documents, this.findings, this.actions, this.consents, this.responses, this.resolutions].map((col) => col.removeFor(caseId)));
    await run("audit_events", this.db.from("audit_events").delete().eq("case_id", caseId));
    await run("cases", this.db.from("cases").delete().eq("id", caseId).eq("owner_id", ownerId));
  }
}
