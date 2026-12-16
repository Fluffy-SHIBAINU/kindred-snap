import { appendAudit } from "@/lib/audit";
import type { Account, Action, AuditEvent, Case, Consent, Document, Finding, MoveResult, Purchase, Resolution, ResponseLetter } from "@/lib/types";
import { PurchaseNotFound, type Accounts, type Collection, type Files, type PhotoReads, type Purchases, type Store } from "./types";

/** Map-backed collection. Items are cloned on the way in and out so callers never share references with the store. */
class MemCollection<T extends object> implements Collection<T> {
  private items = new Map<string, T>();
  constructor(private key: (item: T) => string) {}
  async get(id: string): Promise<T | null> {
    const item = this.items.get(id);
    return item ? structuredClone(item) : null;
  }
  async list(filter?: Partial<T>): Promise<T[]> {
    const all = [...this.items.values()];
    const wanted = filter ? Object.entries(filter) : [];
    return all.filter((item) => wanted.every(([k, v]) => (item as Record<string, unknown>)[k] === v)).map((i) => structuredClone(i));
  }
  async put(item: T): Promise<void> {
    this.items.set(this.key(item), structuredClone(item));
  }
  async remove(predicate: (item: T) => boolean): Promise<void> {
    for (const [k, v] of this.items) if (predicate(v)) this.items.delete(k);
  }
}

/** The unique rules of 0004_purchases.sql (purchases_one_free as 0006 makes it): true when `a` and `b` may not both exist. */
function clash(a: Purchase, b: Purchase): boolean {
  if (a.id === b.id) return true;
  if (a.stripeCheckoutSessionId && a.stripeCheckoutSessionId === b.stripeCheckoutSessionId) return true;
  if (a.appleTransactionId && a.appleTransactionId === b.appleTransactionId) return true;
  if (a.source === "free" && b.source === "free" && a.accountId === b.accountId && a.kind === b.kind && a.livemode === b.livemode) return true;
  if (!a.caseId || a.caseId !== b.caseId || a.kind !== b.kind) return false;
  const paidReview = (p: Purchase) => p.status === "paid" || p.status === "disputed";
  return a.kind === "fast_scan" || (paidReview(a) && paidReview(b));
}

/**
 * Map-backed ledger with the same rules as the Supabase one. Every check-and-write runs without an await in between, so
 * concurrent calls in one process are each atomic, as a single statement is in Postgres.
 */
class MemPurchases implements Purchases {
  private rows = new Map<string, Purchase>();
  private events = new Set<string>();
  private notices = new Set<string>();
  private order = (a: Purchase, b: Purchase) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);
  private find(pred: (p: Purchase) => boolean): Purchase | null {
    const hit = [...this.rows.values()].filter(pred).sort(this.order)[0];
    return hit ? structuredClone(hit) : null;
  }
  /** Writes `next` over its row when no other row clashes with it. */
  private write(next: Purchase): boolean {
    for (const other of this.rows.values()) if (other.id !== next.id && clash(next, other)) return false;
    this.rows.set(next.id, structuredClone(next));
    return true;
  }

  async insertOnce(p: Purchase): Promise<"ok" | "exists"> {
    if (this.rows.has(p.id)) return "exists";
    return this.write(p) ? "ok" : "exists";
  }
  async get(id: string) { return this.find((p) => p.id === id); }
  async bySession(sessionId: string) { return this.find((p) => p.stripeCheckoutSessionId === sessionId); }
  async byPaymentIntent(paymentIntentId: string) { return this.find((p) => p.stripePaymentIntentId === paymentIntentId); }
  async forAccount(accountId: string) { return structuredClone([...this.rows.values()].filter((p) => p.accountId === accountId).sort(this.order)); }
  async all() { return structuredClone([...this.rows.values()].sort(this.order)); }

  async attachSession(id: string, sessionId: string, expiresAt: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.status !== "pending" || row.stripeCheckoutSessionId) return false;
    return this.write({ ...row, stripeCheckoutSessionId: sessionId, expiresAt });
  }

  async byAppleTransaction(transactionId: string) { return this.find((p) => p.appleTransactionId === transactionId); }

  async attachAppleTransaction(id: string, transactionId: string, livemode: boolean): Promise<"ok" | "taken" | "not_pending"> {
    const row = this.rows.get(id);
    if (!row || row.status !== "pending" || row.appleTransactionId) return "not_pending";
    return this.write({ ...row, appleTransactionId: transactionId, livemode }) ? "ok" : "taken";
  }

  async holdScan(id: string, caseId: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.kind !== "fast_scan" || row.status !== "paid" || row.caseId || row.usedAt) return false;
    return this.write({ ...row, caseId });
  }

  async noticeSeen(id: string) { return this.notices.has(id); }
  async recordNotice(id: string) { this.notices.add(id); }

  async claimScan(accountId: string, caseId: string, livemode: boolean): Promise<Purchase | null> {
    const held = this.find((p) => p.kind === "fast_scan" && p.accountId === accountId && p.caseId === caseId);
    if (held) return held;
    const free = [...this.rows.values()]
      .filter((p) => p.accountId === accountId && p.kind === "fast_scan" && p.livemode === livemode && p.status === "paid" && !p.caseId && !p.usedAt)
      .sort((a, b) => (a.source === "free" ? 0 : 1) - (b.source === "free" ? 0 : 1) || this.order(a, b))[0];
    if (!free) return null;
    if (!this.write({ ...free, caseId })) return this.find((p) => p.kind === "fast_scan" && p.accountId === accountId && p.caseId === caseId);
    return structuredClone(this.rows.get(free.id)!);
  }

  async releaseScan(id: string, caseId: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.caseId !== caseId || row.usedAt) return false;
    return this.write({ ...row, caseId: undefined });
  }

  async useScan(id: string, caseId: string, at: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.caseId !== caseId || row.status !== "paid" || row.usedAt) return false;
    return this.write({ ...row, usedAt: at });
  }

  async move(id: string, move: Parameters<Purchases["move"]>[1], fields: Parameters<Purchases["move"]>[2], event?: { id: string; type: string }): Promise<MoveResult> {
    if (event && this.events.has(event.id)) return "seen";
    const row = this.rows.get(id);
    if (!row) throw new PurchaseNotFound(id);
    const paid = { paidAt: fields.at, amountCents: fields.amountCents, currency: fields.currency, promo: fields.promo, stripePaymentIntentId: fields.paymentIntentId };
    let result: MoveResult = "unchanged";
    const to = (next: Purchase, as: MoveResult = "moved") => { if (this.write(next)) result = as; };
    if (move === "paid" && row.status === "pending") {
      const next = { ...row, ...paid, status: "paid" as const, caseId: row.kind === "case_review" ? row.intendedCaseId : row.caseId };
      if (this.write(next)) result = "moved";
      else to({ ...row, ...paid, status: "duplicate_paid", caseId: undefined }, "duplicate_paid");
    } else if (move === "expired" && row.status === "pending") to({ ...row, status: "expired" });
    else if (move === "refunded" && (row.status === "paid" || row.status === "duplicate_paid")) to({ ...row, status: "refunded" });
    else if (move === "disputed" && row.status === "paid") to({ ...row, status: "disputed" });
    else if (move === "dispute_won" && row.status === "disputed") to({ ...row, status: "paid" });
    else if (move === "refund_partial" && ["paid", "disputed", "duplicate_paid"].includes(row.status)) to({ ...row, refundNote: fields.refundNote });
    else if (move === "fraud_warning" && !row.fraudWarningAt) to({ ...row, fraudWarningAt: fields.at });
    if (event) this.events.add(event.id);
    return result;
  }

  async forgetAccount(accountId: string, keptAs: string, keep: (p: Purchase) => boolean): Promise<void> {
    for (const row of [...this.rows.values()]) {
      if (row.accountId !== accountId) continue;
      if (!keep(row) || !this.write({ ...row, accountId: keptAs })) this.rows.delete(row.id);
    }
  }
}

/** The bucket in memory. `failRemove` makes the next removals throw, as a storage outage would (tests). */
export class MemFiles implements Files {
  private blobs = new Map<string, Uint8Array>();
  failRemove = false;
  async put(path: string, bytes: Uint8Array): Promise<void> {
    this.blobs.set(path, new Uint8Array(bytes));
  }
  async get(path: string): Promise<Uint8Array | null> {
    const b = this.blobs.get(path);
    return b ? new Uint8Array(b) : null;
  }
  async remove(paths: string[]): Promise<void> {
    if (this.failRemove) throw new Error("storage documents: remove failed");
    for (const p of paths) this.blobs.delete(p);
  }
  paths(): string[] {
    return [...this.blobs.keys()];
  }
}

/** The counts of 0009_photo_reads.sql: per account and day, the day's total across accounts. */
class MemPhotoReads implements PhotoReads {
  private counts = new Map<string, number>();
  async claim(accountId: string, day: string, perAccount: number, perDay: number) {
    let total = 0;
    for (const [k, n] of this.counts) if (k.startsWith(day + "|")) total += n;
    if (total >= perDay) return "total" as const;
    const key = day + "|" + accountId;
    const mine = this.counts.get(key) ?? 0;
    if (mine >= perAccount) return "account" as const;
    this.counts.set(key, mine + 1);
    return "ok" as const;
  }
  async forgetAccount(accountId: string): Promise<void> {
    for (const k of [...this.counts.keys()]) if (k.endsWith("|" + accountId)) this.counts.delete(k);
  }
}

/** The stored files of a case's documents; removed first, and a failure throws before any row goes. */
async function removeFilesFor(docs: Collection<Document>, files: Files, caseId: string): Promise<void> {
  const paths = (await docs.list({ caseId })).flatMap((d) => (d.storagePath ? [d.storagePath] : []));
  if (paths.length) await files.remove(paths);
}

export class MemoryStore implements Store {
  cases = new MemCollection<Case>((c) => c.id);
  documents = new MemCollection<Document>((d) => d.id);
  findings = new MemCollection<Finding>((f) => f.id);
  actions = new MemCollection<Action>((a) => a.id);
  resolutions = new MemCollection<Resolution>((r) => r.caseId);
  consents = new MemCollection<Consent>((c) => c.caseId);
  responses = new MemCollection<ResponseLetter>((r) => r.id);

  private accountRows = new Map<string, Account>();
  accounts: Accounts = {
    get: async (id) => structuredClone(this.accountRows.get(id) ?? null),
    touch: async (id, email, now) => {
      const row = this.accountRows.get(id);
      this.accountRows.set(id, row ? { ...row, email, lastSeenAt: now } : { id, email, name: null, firstSeenAt: now, lastSeenAt: now });
    },
    saveName: async (id, email, name, now) => {
      const row = this.accountRows.get(id);
      this.accountRows.set(id, { id, email, name, firstSeenAt: row?.firstSeenAt ?? now, lastSeenAt: now });
    },
    newest: async (limit) => {
      const all = [...this.accountRows.values()].sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : a.lastSeenAt > b.lastSeenAt ? -1 : 0));
      return { rows: structuredClone(all.slice(0, limit)), total: all.length };
    },
    remove: async (id) => void this.accountRows.delete(id),
  };

  purchases: Purchases = new MemPurchases();
  files = new MemFiles();
  photoReads: PhotoReads = new MemPhotoReads();

  private metaMap = new Map<string, string>();
  meta = {
    get: async (key: string) => this.metaMap.get(key),
    set: async (key: string, value: string) => void this.metaMap.set(key, value),
    delete: async (key: string) => void this.metaMap.delete(key),
    list: async (prefix: string) => [...this.metaMap].filter(([k]) => k.startsWith(prefix)),
  };

  private auditLogs = new Map<string, readonly AuditEvent[]>();
  async audit(caseId: string): Promise<readonly AuditEvent[]> {
    return this.auditLogs.get(caseId) ?? Object.freeze([]);
  }
  async appendAudit(caseId: string, event: Omit<AuditEvent, "id" | "caseId">): Promise<AuditEvent> {
    const log = appendAudit(await this.audit(caseId), { ...event, caseId });
    this.auditLogs.set(caseId, log);
    return log[log.length - 1];
  }

  async ownerOf(caseId: string): Promise<string | null> {
    return (await this.cases.get(caseId))?.ownerId ?? null;
  }
  listCases(): Promise<Case[]> { return this.cases.list(); }
  async caseCountsByOwner(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const c of await this.cases.list()) counts.set(c.ownerId, (counts.get(c.ownerId) ?? 0) + 1);
    return counts;
  }
  documentsFor(caseId: string): Promise<Document[]> { return this.documents.list({ caseId }); }
  findingsFor(caseId: string): Promise<Finding[]> { return this.findings.list({ caseId }); }
  actionsFor(caseId: string): Promise<Action[]> { return this.actions.list({ caseId }); }

  async deleteCaseData(caseId: string, now: string = new Date().toISOString()): Promise<Case | null> {
    const c = await this.cases.get(caseId);
    if (!c) return null;
    await removeFilesFor(this.documents, this.files, caseId);
    const sameCase = (x: { caseId: string }) => x.caseId === caseId;
    await Promise.all([this.documents, this.findings, this.actions, this.consents, this.responses].map((col) => col.remove(sameCase)));
    const tombstone: Case = {
      id: c.id, code: c.code, state: "closed", patientName: "", hospitalName: c.hospitalName, hospitalCcn: c.hospitalCcn,
      ownerId: c.ownerId, fixtureKey: c.fixtureKey, consent: null, income: null, steps: [],
      createdAt: c.createdAt, updatedAt: now, deletedAt: now,
    };
    await this.cases.put(tombstone);
    return tombstone;
  }

  async purgeCase(caseId: string, ownerId: string): Promise<void> {
    if ((await this.cases.get(caseId))?.ownerId !== ownerId) return;
    await removeFilesFor(this.documents, this.files, caseId);
    const sameCase = (x: { caseId: string }) => x.caseId === caseId;
    await Promise.all([this.documents, this.findings, this.actions, this.consents, this.responses, this.resolutions].map((col) => col.remove(sameCase)));
    this.auditLogs.delete(caseId);
    await this.cases.remove((c) => c.id === caseId && c.ownerId === ownerId);
  }
}
