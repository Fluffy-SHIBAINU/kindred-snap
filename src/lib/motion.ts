/**
 * Motion follows real screen and case state. The same input always returns the same answer.
 * Upload is 01, income is 02, and the result is 03. There is no flags screen.
 */

export type FlowScreen = "upload" | "income" | "result";

export function flowStep(screen: FlowScreen): 1 | 2 | 3 {
  if (screen === "upload") return 1;
  if (screen === "income") return 2;
  return 3;
}

/** A bill photo is being read. Comparing and drafting are not that read. */
export function billIsBeingRead(s: { kind: "bill-form"; pending: boolean } | { kind: "case"; state: string }): boolean {
  if (s.kind === "bill-form") return s.pending;
  return s.state === "reading";
}

/** Letters exist, and the case has reached ready_to_send. */
export function paperworkReady(state: string | null, letters: number): boolean {
  return letters > 0 && state === "ready_to_send";
}

/** A hospital policy tier the case can actually use. */
export function policyMatches(e: { basis: string; status: string } | null | undefined): boolean {
  if (!e || e.basis === "none") return false;
  return e.status === "free" || e.status === "discount";
}

/** Pulse on a flagged line. A connector only when that line also has a policy tier. */
export function lineMarks(flagged: boolean, policy: boolean): { pulse: boolean; connect: boolean } {
  return { pulse: flagged, connect: flagged && policy };
}
