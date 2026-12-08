import type { ReactNode } from "react";
import { FIGURE_CLASS } from "./figure";
import { ReadyMark } from "./ReadyMark";

const DIGITS = ["01", "02", "03"] as const;

/** Digits only. The filled step is the screen the person is on. */
export function FlowSteps({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol aria-label={`Step ${step} of 3`} data-flow-step={step} className="m-0 flex list-none items-center gap-2 p-0">
      {DIGITS.map((digit, i) => {
        const n = i + 1;
        const current = n === step;
        return (
          <li
            key={digit}
            aria-current={current ? "step" : undefined}
            className={
              current
                ? `${FIGURE_CLASS} inline-flex h-8 min-w-8 items-center justify-center rounded-pill bg-accent px-2 text-accent-ink`
                : `${FIGURE_CLASS} inline-flex h-8 min-w-8 items-center justify-center rounded-pill border border-line px-2 text-ink`
            }
          >
            {digit}
          </li>
        );
      })}
    </ol>
  );
}

/** The digits, and a drawn mark when the paperwork is ready. */
export function FlowRow({ step, ready = false }: { step: 1 | 2 | 3; ready?: boolean }): ReactNode {
  return (
    <div className="flex items-center justify-between gap-3">
      <FlowSteps step={step} />
      {ready ? <ReadyMark /> : null}
    </div>
  );
}
