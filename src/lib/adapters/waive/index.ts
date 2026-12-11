import { LiveWaive } from "./live";
import type { WaiveSource } from "./types";

export type { SecondCheck, SheetFetch, WaiveSheet, WaiveSource } from "./types";
export { CCN, readSheet } from "./types";
export { LiveWaive } from "./live";
export { FakeWaive, syntheticHeld, syntheticSheet, type FakeAnswer } from "./fake";

declare global {
  var __snapWaive: WaiveSource | undefined;
}

/**
 * The sheet source: Waive at WAIVE_URL (a server setting, e.g. https://waive.kindred-ai.dev). Unset, every read answers
 * "unreachable"; there is no fallback to synthetic sheets. Tests set globalThis.__snapWaive to a FakeWaive.
 */
export function getWaive(env: Record<string, string | undefined> = process.env): WaiveSource {
  return globalThis.__snapWaive ?? new LiveWaive(env.WAIVE_URL);
}
