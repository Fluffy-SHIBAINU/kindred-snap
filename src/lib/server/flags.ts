/**
 * Demo and development switches (`.env.example`). In production both are off unless ALLOW_DEMO=1,
 * and a production process that sets either without ALLOW_DEMO throws when this module loads.
 */
type Env = Record<string, string | undefined>;

const on = (v: string | undefined) => v === "1" || v === "true";
const prodWithoutAllow = (env: Env) => env.NODE_ENV === "production" && env.ALLOW_DEMO !== "1";

export function demoControlsEnabled(env: Env = process.env): boolean {
  return on(env.DEMO_CONTROLS) && !prodWithoutAllow(env);
}

export function staffBypassEnabled(env: Env = process.env): boolean {
  return on(env.STAFF_BYPASS) && !prodWithoutAllow(env);
}

/** Fast Scan (the hospital picker, its questions and answers): on only when FAST_SCAN is exactly "on". */
export function fastScanOn(env: Env = process.env): boolean {
  return env.FAST_SCAN === "on";
}

/**
 * The practice flow (bill to letters: the sample case, the practice bill, /snap and the old case screens, the staff
 * workspace and demo controls): on only when PRACTICE_CASES is exactly "on". Off is the product: everything in it is
 * simulated, so with it off no patient can reach it. Read here and nowhere else.
 */
export function practiceCasesOn(env: Env = process.env): boolean {
  return env.PRACTICE_CASES === "on";
}

/**
 * Reading a photo of a real bill to start a Fast Scan: on only when BILL_PHOTO is exactly "on" and a Google key is set.
 * With BILL_PHOTO on and no key the feature reports itself off: the fixture reader never answers a patient. Read here
 * and nowhere else; the routes and Home's reply ask billPhotoPagesOn (scan.ts), which also needs Fast Scan's pages.
 */
export function billPhotoOn(env: Env = process.env): boolean {
  return env.BILL_PHOTO === "on" && !!env.GOOGLE_API_KEY;
}

/** Throws in production when DEMO_CONTROLS or STAFF_BYPASS is on and ALLOW_DEMO is not 1. */
export function assertFlagsSafe(env: Env = process.env): void {
  if (!prodWithoutAllow(env)) return;
  const bad = ["DEMO_CONTROLS", "STAFF_BYPASS"].filter((k) => on(env[k]));
  if (bad.length) throw new Error(bad.join(" and ") + " set in production without ALLOW_DEMO=1");
}

assertFlagsSafe();
