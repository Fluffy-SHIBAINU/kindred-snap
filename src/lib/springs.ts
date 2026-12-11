/**
 * The springs interactive motion moves on, defined once for the web. The app's Motion.swift holds the same pairs and
 * SwiftUI's `.spring(duration:bounce:)` reads them the same way: `visualDuration` is how long the move looks, `bounce`
 * how far it may pass its end (0 none, 1 endless). Bounce stays at 0.15 or under (owner, 2026-12-11): a slight settle,
 * never a wobble.
 *
 * tokens.css carries each spring as a CSS value (`--spring-*-time` and `--spring-*-curve`, a `linear()` curve) so one-shot motion
 * (a screen arriving, a check landing) runs without JavaScript. tests/springs.test.ts holds tokens.css to this file and
 * prints the lines to paste when they differ.
 */
export const SPRINGS = {
  /** a press going in */
  press: { visualDuration: 0.12, bounce: 0.1 },
  /** a press letting go */
  release: { visualDuration: 0.24, bounce: 0.15 },
  /** a disclosure, a step's check, the current-step pill, a screen arriving, the stamp, a case tile opening */
  settle: { visualDuration: 0.32, bounce: 0.12 },
  /** a result or a letter arriving */
  reveal: { visualDuration: 0.5, bounce: 0.1 },
} as const;

export type SpringName = keyof typeof SPRINGS;
