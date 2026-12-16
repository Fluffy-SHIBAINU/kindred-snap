/**
 * "Delete this scan" (Fast Scan): every line a person reads, on the web (DeleteScan) and in the iPhone app (DeleteScanText
 * in ios/KindredSnap, held word for word by tests/billPhotoText.test.ts). Proposed 2026-12-16, for Shawn's approval.
 * What goes and what stays is deleteCase (src/lib/caseFlow.ts): the photo and its row, the answers, the amount and the
 * scan's stored answer go; the tombstone keeps the hospital's name, the dates and the case code; the audit log stays.
 */
export const DELETE_SCAN_TEXT = {
  action: "Delete this scan",
  withPhoto:
    "This deletes the photo of your bill, what we read from it, and your answers. A scan you already used stays used. We keep the hospital's name, the date, and a log of actions.",
  withoutPhoto: "This deletes your answers. A scan you already used stays used. We keep the hospital's name, the date, and a log of actions.",
  undone: "It cannot be undone.",
  deleted: "Your scan was deleted.",
  failed: "Your scan was not deleted. Try again.",
} as const;

/** Where "Delete this scan" lands: Account, with "Your scan was deleted." (PROFILE_MESSAGES.scan_deleted). */
export const SCAN_DELETED_HREF = "/account?profile=scan_deleted";
