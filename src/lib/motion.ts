/**
 * Motion follows real screen and case state. The same input always returns the same answer.
 * There is no flags screen, so step 2 is never current: upload is 01 and the result is 03.
 */

export type FlowScreen = "upload" | "result";

export function flowStep(screen: FlowScreen): 1 | 3 {
  return screen === "upload" ? 1 : 3;
}

/** A bill photo is being read. Comparing, drafting, and a finished private result are not that read. */
export function billIsBeingRead(
  s:
    | { kind: "bill-form"; pending: boolean }
    | { kind: "case"; state: string }
    | { kind: "private"; preparing: boolean; screen: string; resultReady: boolean },
): boolean {
  if (s.kind === "bill-form") return s.pending;
  if (s.kind === "case") return s.state === "reading";
  return s.preparing || (s.screen === "working" && !s.resultReady);
}

/** Letters exist, and a case has reached ready_to_send. Private letters only exist after that run. */
export function paperworkReady(source: "case" | "private", state: string | null, letters: number): boolean {
  if (letters <= 0) return false;
  if (source === "private") return true;
  return state === "ready_to_send";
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
