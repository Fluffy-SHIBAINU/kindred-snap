import type { Account, Action, AuditEvent, Case, Consent, Document, Finding, MoveFields, MoveResult, Purchase, PurchaseMove, Resolution, ResponseLetter } from "@/lib/types";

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
  /** Deletes the row; nothing when there is none. Account deletion only (src/lib/server/deleteAccount.ts). */
  remove(id: string): Promise<void>;
};

/** A move named a purchase that does not exist: nothing was changed or recorded, so Stripe sends the event again. */
export class PurchaseNotFound extends Error {
  constructor(id: string) {
    super(`purchase ${id} not found`);
  }
}

/**
 * The `purchases` ledger (supabase/migrations/0004_purchases.sql). Every write is one conditional statement, and both
 * stores enforce the same unique rules: one row per Stripe session, one free row per account, kind and mode
 * (0006_free_per_mode.sql), one paid Case review per case, one scan per case. tests/purchases.contract.test.ts runs the same suite against both.
 */
export type Purchases = {
  /** Writes the row unless its id or a unique rule already holds one: "ok", or "exists" with nothing written. */
  insertOnce(p: Purchase): Promise<"ok" | "exists">;
  get(id: string): Promise<Purchase | null>;
  bySession(sessionId: string): Promise<Purchase | null>;
  byPaymentIntent(paymentIntentId: string): Promise<Purchase | null>;
  /** One account's rows, oldest first. */
  forAccount(accountId: string): Promise<Purchase[]>;
  /** Every row, oldest first. Admin page only. */
  all(): Promise<Purchase[]>;
  /** Puts the Stripe session on a pending row that has none yet; false when the row is not such a row. */
  attachSession(id: string, sessionId: string, expiresAt: string): Promise<boolean>;
  byAppleTransaction(transactionId: string): Promise<Purchase | null>;
  /**
   * Puts Apple's transaction id, and the mode Apple's environment gives it, on a pending row that has none yet: "ok";
   * "taken" when another row already holds that transaction (one row per transaction, the unique index); "not_pending"
   * when the row is not a pending row without a transaction.
   */
  attachAppleTransaction(id: string, transactionId: string, livemode: boolean): Promise<"ok" | "taken" | "not_pending">;
  /** Ties this paid, unused scan to the case, while it is tied to none; false when it is not such a row or the case already holds a scan. */
  holdScan(id: string, caseId: string): Promise<boolean>;
  /** Whether an App Store Server Notification id was already handled. */
  noticeSeen(id: string): Promise<boolean>;
  /** Records a handled App Store Server Notification id; the same id again changes nothing. */
  recordNotice(id: string, type: string): Promise<void>;
  /**
   * Ties a usable scan to the case: the one the case already holds (of any mode and status: one scan per case is the
   * database's rule, so the caller decides what a held row allows), else the account's free scan of this mode, else its
   * oldest paid scan of this mode; each paid, tied to no case and not used. Null when there is none.
   */
  claimScan(accountId: string, caseId: string, livemode: boolean): Promise<Purchase | null>;
  /** Gives a claimed scan back to the account, only while this case holds it and it is not used. */
  releaseScan(id: string, caseId: string): Promise<boolean>;
  /** Marks a claimed scan used, once: only while this case holds it, it is paid and not used yet. A used scan is never released. */
  useScan(id: string, caseId: string, at: string): Promise<boolean>;
  /**
   * The one status move (purchase_move). With an event, the event id is recorded in the same transaction, and an id
   * already recorded answers "seen". Throws PurchaseNotFound, recording nothing, when the purchase does not exist.
   */
  move(id: string, move: PurchaseMove, fields: MoveFields, event?: { id: string; type: string }): Promise<MoveResult>;
  /**
   * Account deletion: each of the account's rows that `keep` holds moves to `keptAs` (a one-way id), every other row is
   * deleted. A kept free row that clashes with one already under `keptAs` (purchases_one_free) is deleted instead. Each
   * statement names the row and this account, so no other account's row is touched, and a second run finds nothing left.
   */
  forgetAccount(accountId: string, keptAs: string, keep: (p: Purchase) => boolean): Promise<void>;
};

/**
 * Files in the private `documents` bucket (a bill photo). Each call throws on failure; `remove` of a path that is not
 * there succeeds, so a deletion stopped halfway can run again. Read only by the server, after its own ownership check.
 */
export type Files = {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(path: string): Promise<Uint8Array | null>;
  remove(paths: string[]): Promise<void>;
};

/** Why a photo read was not counted: the account's own daily limit, or everyone's. */
export type PhotoReadClaim = "ok" | "account" | "total";

/**
 * Bill photo reads counted per account and UTC day (supabase/migrations/0009_photo_reads.sql), so the limits hold across
 * servers. `claim` counts one read only while both limits allow it, in one statement.
 */
export type PhotoReads = {
  claim(accountId: string, day: string, perAccount: number, perDay: number): Promise<PhotoReadClaim>;
  /** Account deletion: the account's counts go. */
  forgetAccount(accountId: string): Promise<void>;
};

/**
 * Everything the app persists. Cases, documents, findings, actions and responses are keyed by `id`;
 * resolutions and consents by `caseId` (one per case). The audit log is append-only and survives a case's deletion;
 * only account deletion (purgeCase) removes a case's audit rows, with the case.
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
  purchases: Purchases;
  files: Files;
  photoReads: PhotoReads;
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
   * fields on the case, leaving a tombstone `{ id, state: 'closed', deletedAt }`. The audit log is kept. A document's
   * stored file goes first; when it cannot be removed this throws and the rows stay, so a retry finds them.
   * The caller writes the `case.deleted` audit event (it knows the actor). Returns the tombstone, or null when unknown.
   */
  deleteCaseData(caseId: string, now?: string): Promise<Case | null>;

  /**
   * Account deletion: removes the case outright (its documents, findings, actions, consent, response letters,
   * resolution and audit rows, then the case row), only while `ownerId` owns it. Stored files go first and a failure
   * throws, as in deleteCaseData. Children go before the case, so a run
   * stopped halfway leaves the case row to be found and finished by the next run.
   */
  purgeCase(caseId: string, ownerId: string): Promise<void>;
};
