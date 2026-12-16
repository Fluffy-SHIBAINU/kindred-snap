/**
 * The pay step's lines (the payments mocks 4a, 4b, 5a, 5b and 5c), word for word from the signed-off payments
 * STRINGS.md, each approved on 2026-12-11 or already Snap's. tests/fastScanPayLines.test.ts holds them to that
 * list (A16). Lines the free form already shows ("Ready to Check", "Fast Scan", "Free", "Run Fast Scan", "Change my
 * answers", "We’re On It" and the feed) stay in RunFastScan.tsx, where the app's shared-words test reads them.
 */
export const PAY_LINES = {
  /** 4a First scan */
  firstFree: "Your first scan is free.",
  /** 4a with a paid scan unused: two sentences, one per line (approved word for word by Shawn for Fast Scan PR 6b) */
  alreadyPaid: "You already paid for a scan.",
  /** 4a with a paid scan unused, its second line */
  thisOneUsesIt: "This one uses it.",
  /** 4b Later scan: "Fast Scan, $0.99", drawn as the card's name and its price */
  price: "$0.99",
  /** 4b Later scan */
  payOnProvider: "You pay on the payment provider’s page, then come back here.",
  /** 4b Later scan */
  continueToPayment: "Continue to payment",
  /** 4b when the payment page did not open: under the button, then "Nothing was charged." (approved by Shawn, 2026-12-16; not in the mocks' STRINGS.md) */
  notOpened: "The payment page did not open.",
  /** 5a Paid, scan runs: "Paid $0.99." with the amount Stripe took */
  paid: "Paid",
  /** 5a Paid, scan runs */
  next: "Next",
  /** 5b Cancelled */
  cancelledTitle: "Payment Cancelled",
  /** 5b Cancelled */
  nothingCharged: "Nothing was charged.",
  /** 5b Cancelled (existing Snap text) */
  tryAgain: "Try again",
  /** 5c Still confirming */
  confirmingTitle: "Confirming Your Payment",
  /** 5c Still confirming: two sentences, one per line (the same words as before, PR 6c) */
  takesSeconds: "This takes a few seconds.",
  /** 5c Still confirming, its second line */
  movesOnItself: "This page moves on by itself.",
} as const;
