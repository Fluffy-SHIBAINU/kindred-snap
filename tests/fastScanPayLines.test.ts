import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAY_LINES } from "@/lib/fastScan/payLines";

/**
 * The pay step's lines (src/lib/fastScan/payLines.ts) against the signed-off payments STRINGS.md rows for 4a, 4b, 5a, 5b
 * and 5c, word for word (curly apostrophe included), and every form key and step the server sends has its screen (A16).
 */

describe("the pay step's lines are the approved ones (A16)", () => {
  it("word for word", () => {
    expect(PAY_LINES).toEqual({
      firstFree: "Your first scan is free.",
      // approved word for word for Fast Scan PR 6b: two sentences, one per line
      alreadyPaid: "You already paid for a scan.",
      thisOneUsesIt: "This one uses it.",
      price: "$0.99",
      payOnProvider: "You pay on the payment provider’s page, then come back here.",
      continueToPayment: "Continue to payment",
      // approved word for word by Shawn on 2026-12-16 (Fast Scan PR 6d); not in the mocks' STRINGS.md
      notOpened: "The payment page did not open.",
      paid: "Paid",
      next: "Next",
      cancelledTitle: "Payment Cancelled",
      nothingCharged: "Nothing was charged.",
      tryAgain: "Try again",
      confirmingTitle: "Confirming Your Payment",
      takesSeconds: "This takes a few seconds.",
      movesOnItself: "This page moves on by itself.",
    });
  });

  it("every line is shown somewhere", () => {
    const src = ["src/components/snap/RunFastScan.tsx", "src/components/snap/PayForScan.tsx", "src/components/snap/PayAgain.tsx", "src/app/(caregiver)/case/[id]/pay/page.tsx"]
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
    for (const key of Object.keys(PAY_LINES)) expect(src, key).toMatch(new RegExp(`PAY_LINES\\.${key}\\b`));
  });

  it("every before-running key has its form, and every pay step its screen", () => {
    const peek = readFileSync("src/lib/server/scanEntitlement.ts", "utf8");
    const keys = peek.match(/export type ScanPeek = (.+);/)![1].match(/"(\w+)"/g)!.map((k) => k.slice(1, -1));
    expect(keys.sort()).toEqual(["free_first", "no_rerun", "paid_unused", "pay", "rerun"]);
    const ready = readFileSync("src/app/(caregiver)/case/[id]/ready/page.tsx", "utf8") + readFileSync("src/components/snap/RunFastScan.tsx", "utf8");
    // "pay" draws 4b; "free_first" adds the first-scan line; "paid_unused" drops "Free" and adds its two lines; "rerun" and "free" are the plain 4a;
    // "no_rerun" never reaches the page (the loader sends the case to its answer)
    for (const k of ["pay", "free_first", "paid_unused"]) expect(ready, k).toContain(`"${k}"`);
    expect(readFileSync("src/lib/server/screens.ts", "utf8")).toContain('before === "no_rerun"');
    const pay = readFileSync("src/app/(caregiver)/case/[id]/pay/page.tsx", "utf8");
    for (const step of ["5a", "5c"]) expect(pay, step).toContain(`"${step}"`);
  });
});
