import type { Account, Action, AuditEvent, Case, Consent, Document, Finding, Resolution, ResponseLetter } from "@/lib/types";

/** One keyed collection. `list(filter)` matches every given field by equality (for example `{ caseId }`). */
export type Collection<T> = {
  get(id: string): Promise<T | null>;
  list(filter?: Partial<T>): Promise<T[]>;
  put(item: T): Promise<void>;
};

export type Meta = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every key starting with `prefix`, with its value. */
  list(prefix: string): Promise<Array<[string, string]>>;
};

/**
 * The `accounts` rows. Each write names only the columns it changes, so a touch never clears a saved name and neither
 * write moves `firstSeenAt` (set once, on the row's first write). The id always comes from the verified session.
 */
export type Accounts = {
  get(id: string): Promise<Account | null>;
  /** Creates the row on first sight; otherwise refreshes `email` and `lastSeenAt` and leaves `name` alone. */
  touch(id: string, email: string, now: string): Promise<void>;
  /** Sets `name` (null clears it), creating the row when it is missing. */
  saveName(id: string, email: string, name: string | null, now: string): Promise<void>;
  /** The newest `limit` rows by `lastSeenAt`, newest first, and how many rows there are in all. Admin page only. */
  newest(limit: number): Promise<{ rows: Account[]; total: number }>;
};

/**
 * Everything the app persists. Cases, documents, findings, actions and responses are keyed by `id`;
 * resolutions and consents by `caseId` (one per case). The audit log is append-only and survives deletion.
 */
export type Store = {
  cases: Collection<Case>;
  documents: Collection<Document>;
  findings: Collection<Finding>;
  actions: Collection<Action>;
  resolutions: Collection<Resolution>;
  consents: Collection<Consent>;
  responses: Collection<ResponseLetter>;
  accounts: Accounts;
  /** string key-values, used by the demo clock */
  meta: Meta;

  audit(caseId: string): Promise<readonly AuditEvent[]>;
  appendAudit(caseId: string, event: Omit<AuditEvent, "id" | "caseId">): Promise<AuditEvent>;

  ownerOf(caseId: string): Promise<string | null>;
  listCases(): Promise<Case[]>;
  /** How many case rows each owner id has (tombstones included); reads `owner_id` only. Admin page only. */
  caseCountsByOwner(): Promise<Map<string, number>>;
  documentsFor(caseId: string): Promise<Document[]>;
  findingsFor(caseId: string): Promise<Finding[]>;
  actionsFor(caseId: string): Promise<Action[]>;

  /**
   * Removes the case's documents, findings, actions, consent and response letters and blanks the personal
   * fields on the case, leaving a tombstone `{ id, state: 'closed', deletedAt }`. The audit log is kept.
   * The caller writes the `case.deleted` audit event (it knows the actor). Returns the tombstone, or null when unknown.
   */
  deleteCaseData(caseId: string, now?: string): Promise<Case | null>;
};
