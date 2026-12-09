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

/**
 * Private mode has no income screen. While the read is still in flight the person is on step 01.
 * Once a result exists, the short wait before the result screen is step 03.
 */
export function waitingStep(resultReady: boolean): 1 | 3 {
  const step = flowStep(resultReady ? "result" : "upload");
  return step === 1 ? 1 : 3;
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
