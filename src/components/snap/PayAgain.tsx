"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { afterCheckout, askCheckout, carryNotOpened, takeNotOpened, type NotOpenedMode } from "@/lib/fastScan/checkout";
import { PAY_LINES } from "@/lib/fastScan/payLines";
import { PRIMARY_CLASS } from "./PrimaryAction";

/**
 * "Try again" after a cancelled payment, or 4b's "Continue to payment" (children): asks /api/v1/checkout for the address of Stripe's page (an open session is
 * reused) and goes there. A form post cannot redirect to another origin under Snap's form-action 'self', hence the fetch.
 * When the page could not open and the case did not change (src/lib/fastScan/checkout.ts), 4b ("show") keeps the person
 * where they are and says so under the button, in one polite announcement; 5b ("carry") goes back to the case, whose 4b
 * says it once. Any other answer goes back to the case, which shows what applies. The button stays focusable while it
 * works (aria-disabled, not disabled), so focus stays on it. A page the browser restores from its back/forward cache
 * (Back from the payment page) starts afresh: the button works, no lines, and an answer to the earlier press is ignored.
 */
export function PayAgain({ kind, caseId, fallback, notOpened, children = PAY_LINES.tryAgain }: { kind: string; caseId: string; fallback: string; notOpened?: NotOpenedMode; children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // counts presses and restores: an answer arriving after a newer one of either is stale
  const press = useRef(0);
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      press.current++;
      setBusy(false);
      setFailed(false);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
  useEffect(() => {
    // 4b after 5b's "Try again" could not open the page: the lines once (read and removed, so never on a reload)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage exists only after hydration; the note is read once and removed
    if (notOpened === "show" && takeNotOpened(window.sessionStorage, caseId, Date.now())) setFailed(true);
  }, [notOpened, caseId]);
  async function go() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const mine = ++press.current;
    const next = afterCheckout(await askCheckout(fetch, kind, caseId), notOpened, fallback);
    if (mine !== press.current) return;
    if ("lines" in next) {
      setFailed(true);
      setBusy(false);
      return;
    }
    if (next.carry) carryNotOpened(window.sessionStorage, caseId, Date.now());
    window.location.assign(next.go);
  }
  return (
    <>
      <button type="button" className={`${PRIMARY_CLASS} aria-disabled:opacity-60`} aria-disabled={busy || undefined} onClick={go}>
        {children}
      </button>
      {notOpened === "show" && (
        <div role="status" className="flex flex-col gap-1">
          {failed && (
            <>
              <p>{PAY_LINES.notOpened}</p>
              <p>{PAY_LINES.nothingCharged}</p>
            </>
          )}
        </div>
      )}
    </>
  );
}
