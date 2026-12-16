import type { CaseState } from "@/lib/case/state";
import type { Answer } from "@/lib/fastScan/answer";
import type { Evidence, Finding as ScanFinding, Program } from "@/lib/fastScan/rules";

export type Role = "patient" | "helper" | "staff" | "admin" | "system";
export type Actor = { id: string; role: Role; name?: string };

export type SourceRef = {
  documentId: string;
  page: number;
  line?: number;
  quote: string;
  /** normalised 0–1000, [ymin, xmin, ymax, xmax]; approximate when it comes from the model */
  bbox?: [number, number, number, number];
};

export type ExtractedField = {
  key: string;
  value: string;
  originalValue: string;
  editedBy?: string;
  editedAt?: string;
  source: SourceRef;
  confidence: number;
};

export type BillLine = { n: number; code: string; description: string; serviceDate: string; chargeCents: number; source: SourceRef };

export type MsnLine = {
  n: number;
  code: string;
  service: string;
  serviceDate: string;
  billedCents: number;
  approvedCents: number;
  medicarePaidCents: number;
  youMayBeBilledCents: number;
  note?: string;
  source: SourceRef;
};

export type BillTotals = { totalChargesCents: number; adjustmentsCents: number; insurancePaidCents: number; patientOwesCents: number; dueDate: string; statementDate: string; source: SourceRef };
export type MsnTotals = { maxYouMayBeBilledCents: number; period: string; source: SourceRef };

export type DocumentKind = "bill" | "msn" | "income" | "response_letter";
export type Document = {
  id: string;
  caseId: string;
  kind: DocumentKind;
  fileName: string;
  pages: number;
  fields: ExtractedField[];
  billLines?: BillLine[];
  billTotals?: BillTotals;
  msnLines?: MsnLine[];
  msnTotals?: MsnTotals;
  text?: string;
  status: "readable" | "unreadable" | "pending";
  uploadedAt: string;
  /** The file in the private `documents` bucket (a bill photo, BILL_PHOTO); removed with the row. */
  storagePath?: string;
};

export type FindingKind = "patient_owes_exceeds_notice" | "line_not_patient_responsibility" | "possible_duplicate" | "no_discrepancy" | "insufficient_information";
export type Finding = {
  id: string;
  caseId: string;
  kind: FindingKind;
  amountCents: number | null;
  confidence: "likely" | "possible" | "insufficient";
  explanation: string;
  evidence: SourceRef[];
  requiresReview: boolean;
  staffStatus?: "confirmed" | "dismissed";
  dismissReason?: string;
};

export type Eligibility = {
  fplPercent: number | null;
  status: "free" | "discount" | "none" | "unknown";
  discountPercent: number | null;
  quote: string | null;
  sourceUrl: string | null;
  hospitalCcn: string | null;
  /** "waive": a Fast Scan case (src/lib/server/scan.ts), set when the case starts from the hospital picker. */
  basis: "atlas" | "synthetic_policy" | "none" | "waive";
  /** Fast Scan only: the stored answer; absent until a scan has run. */
  scan?: StoredScan;
};

/** Fast Scan's insurance question: did insurance or Medicare pay part of this bill? */
export type InsuranceAnswer = "yes" | "no" | "not_sure";

/**
 * One stored Fast Scan answer (in `cases.eligibility`, jsonb). `reason` is the rules' outcome or the cleared-list refusal;
 * `facts` are the blanks the answer's lines name, read from the sheet at the moment of the scan. No copy of the sheet.
 */
export type StoredScan = {
  answer: Answer;
  reason: string;
  ccn: string;
  /** The sheet version the answer rests on; null when no sheet was read (Medicaid or QMB, or a refusal). */
  sheetVersion: number | null;
  at: string;
  finding: ScanFinding | null;
  evidence: Evidence[];
  facts: ScanFacts;
};

/** The sheet's own figures and words an answer line names (the approved PR 3 wording, section 0). Percents in hundredths. */
export type ScanFacts = {
  /** W13: each discount the sheet gives patients without insurance. */
  uninsured: Array<{ discountPercent: number; care: "all" | "inpatient" | "outpatient" }>;
  /** W12: medical bills above this share of yearly income. */
  hardshipBillsPercent: number | null;
  /** W1: the free-care level; W2: the policy's upper income limit. */
  freeCareLevel: number | null;
  ceilingLevel: number | null;
  /** W15: the states the policy covers, as full names. */
  residencyStates: string[];
};

export type ActionKind = "correction_request" | "information_request" | "assistance_application";
export type Action = {
  id: string;
  caseId: string;
  kind: ActionKind;
  title: string;
  draft: string;
  status: "drafted" | "approved" | "sent_simulated" | "responded";
  approvedBy?: string;
  approvedAt?: string;
  sentAt?: string;
  /** every dollar figure in the draft, each proven present in the case before display */
  validatedNumbers: string[];
};

export type Resolution = {
  caseId: string;
  estimatedOpportunityCents: number;
  confirmedAdjustmentCents: number | null;
  actualSavingsCents: number | null;
  basisDocumentId: string | null;
  recordedBy?: string;
  recordedAt?: string;
};

export type AuditAction =
  | "case.created" | "case.viewed" | "case.deleted" | "document.uploaded" | "field.edited" | "finding.confirmed" | "finding.dismissed"
  | "consent.granted" | "action.drafted" | "action.approved" | "action.sent_simulated" | "response.received_simulated" | "resolution.recorded" | "state.changed"
  // Fast Scan's outcome record: the answer key, its reason, the hospital number and the sheet version; no income, no names
  | "scan.answered";
export type AuditEvent = { id: number; caseId: string; at: string; actor: string; role: Role; action: AuditAction; details?: Record<string, unknown> };

export type Consent = { caseId: string; grantedAt: string; grantedBy: string; role: "patient" | "helper"; scope: string };
export type Approval = { approvedBy: string; approvedAt: string; role: "patient" | "helper" };

export type StepStatus = "done" | "active" | "waiting" | "needs_you";
/** One row of the progress feed; titles come from docs/mocks/M03-working.dc.html */
export type Step = { key: string; title: string; status: StepStatus; summary: string };

export type ResponseLetter = { id: string; caseId: string; text: string; quotedLine: string; tierApplied: number | null; newBalanceCents: number; receivedAt: string; simulated: true };

export type PolicyField<T> = { value: T; quote: string | null; sourceUrl: string | null; checkedOn: string | null };
export type PolicyTier = { maxFplInclusive: number; discountPercent: number };
export type Policy = {
  basis: "atlas" | "synthetic_policy";
  hospitalCcn: string | null;
  hospitalName: string;
  freeCareMaxFpl: PolicyField<number | null>;
  tiers: PolicyField<PolicyTier[]>;
  windowDays: PolicyField<number | null>;
  phone: PolicyField<string | null>;
  formUrl: PolicyField<string | null>;
};

export type Case = {
  id: string;
  code: string;
  state: CaseState;
  patientName: string;
  helperName?: string;
  hospitalName: string;
  hospitalCcn?: string;
  ownerId: string;
  /** which fixture produced this case's documents (fixture extractor); absent for live extraction */
  fixtureKey?: string;
  consent: Consent | null;
  income: {
    annualCents: number;
    householdSize: number;
    source: "typed" | "document";
    // Fast Scan's questions (3 Questions); absent on bill cases. The optional balance is `balanceCents`.
    homeState?: string;
    insurance?: InsuranceAnswer;
    programs?: Program[];
  } | null;
  dueDate?: string;
  balanceCents?: number;
  /** the hospital's tier for this household as the pipeline computed it (an estimate); absent until the help-program step runs */
  eligibility?: Eligibility;
  steps: Step[];
  sentAt?: string;
  createdAt: string;
  updatedAt: string;
  /** set on the tombstone `deleteCaseData` leaves behind; personal fields are blank from then on */
  deletedAt?: string;
};

/**
 * One signed-in account (table `accounts`). `id` is the `kindred:<sub>` string cases carry as `ownerId`; `email` is the
 * verified session's, refreshed at most hourly; `name` is the account's own, null when unset. Never read for access.
 */
export type Account = {
  id: string;
  email: string;
  name: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type PurchaseKind = "fast_scan" | "case_review";
/** free: the account's one free scan; open: recorded while charging is off; stripe: paid through Stripe Checkout (the web); apple: paid through Apple in-app purchase (the iPhone app). */
export type PurchaseSource = "free" | "open" | "stripe" | "apple";
export type PurchaseStatus = "pending" | "paid" | "expired" | "refunded" | "disputed" | "duplicate_paid";

/**
 * One thing a person may use (table `purchases`). `id` is also Stripe's client_reference_id. `intendedCaseId` is the case
 * the person was on at checkout; `caseId` is set when the purchase is tied to a case. Amount, currency and promo come from
 * Stripe's own session when the row is marked paid. A free or open row is `paid` with amount 0. Never read for access.
 */
export type Purchase = {
  id: string;
  accountId: string;
  kind: PurchaseKind;
  source: PurchaseSource;
  livemode: boolean;
  status: PurchaseStatus;
  intendedCaseId?: string;
  caseId?: string;
  amountCents?: number;
  currency?: string;
  promo?: string;
  stripeCheckoutSessionId?: string;
  stripePaymentIntentId?: string;
  /** Apple's transaction id, from the transaction Apple signed (an `apple` row only); one row per transaction */
  appleTransactionId?: string;
  hospitalCcn?: string;
  sheetVersion?: string;
  /** a partial refund, noted; nothing is locked by it */
  refundNote?: string;
  createdAt: string;
  expiresAt?: string;
  paidAt?: string;
  usedAt?: string;
  deliveredAt?: string;
  /** Stripe's early fraud warning arrived; the purchase is listed on the admin page, nothing is refunded automatically */
  fraudWarningAt?: string;
};

/**
 * The status moves (supabase/migrations/0004_purchases.sql, purchase_move): paid, expired (from pending); refunded (from
 * paid or duplicate_paid); disputed (from paid); dispute_won (disputed back to paid). refund_partial and fraud_warning
 * only note a field. none changes nothing and only records the event.
 */
export type PurchaseMove = "paid" | "expired" | "refunded" | "disputed" | "dispute_won" | "refund_partial" | "fraud_warning" | "none";
/** seen: the event id was already recorded; moved; duplicate_paid: a second paid Case review for one case; unchanged: no allowed move. */
export type MoveResult = "seen" | "moved" | "duplicate_paid" | "unchanged";
/** What a move writes: the time, and for `paid` Stripe's amount, currency, promo and payment intent; for `refund_partial` the note. */
export type MoveFields = { at: string; amountCents?: number; currency?: string; promo?: string; paymentIntentId?: string; refundNote?: string };
