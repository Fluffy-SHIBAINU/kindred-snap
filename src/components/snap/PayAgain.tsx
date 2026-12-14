"use client";

import { useState, type ReactNode } from "react";
import { PAY_LINES } from "@/lib/fastScan/payLines";
import { PRIMARY_CLASS } from "./PrimaryAction";

/**
 * "Try again" after a cancelled payment, or 4b's "Continue to payment" (children): asks /api/v1/checkout for the address of Stripe's page (an open session is
 * reused) and goes there. A form post cannot redirect to another origin under Snap's form-action 'self', hence the fetch.
 * When no checkout can start, it goes back to the case.
 */
export function PayAgain({ kind, caseId, fallback, children = PAY_LINES.tryAgain }: { kind: string; caseId: string; fallback: string; children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const body = new FormData();
    body.set("kind", kind);
    body.set("caseId", caseId);
    try {
      const r = await fetch("/api/v1/checkout", { method: "POST", body });
      const { url } = (await r.json()) as { url?: string };
      window.location.assign(r.ok && url ? url : fallback);
    } catch {
      window.location.assign(fallback);
    }
  }
  return (
    <button type="button" className={PRIMARY_CLASS} disabled={busy} onClick={go}>
      {children}
    </button>
  );
}
