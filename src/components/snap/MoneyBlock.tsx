import type { ReactNode } from "react";
import { formatUsd } from "@/lib/money";
import { FIGURE_CLASS } from "./figure";
import { CheckIcon, InfoIcon } from "./icons";

type Props = {
  amountCents: number;
  /** The three money labels never merge (CLAUDE.md rule 4). */
  kind: "estimated" | "confirmed" | "actual";
  /** heading above the amount, e.g. "Confirmed Nov 21" */
  label?: ReactNode;
  /** badge text for `confirmed`, default "Confirmed by the hospital" */
  badge?: string;
  /** small muted line beneath, e.g. "$240.00 removed + $169.50 off $226.00" */
  note?: string;
  /** the badge sits beside the amount, not under it (private mode's result, mock PM3a); off for every other screen */
  beside?: boolean;
};

const AMOUNT = `${FIGURE_CLASS} text-2xl leading-none tracking-[-0.018em] text-gold`;

/** DESIGN.md §6 `.money`: estimated (dashed badge), confirmed (accent stamp) or actual (ink band). */
export function MoneyBlock({ amountCents, kind, label, badge, note, beside }: Props) {
  if (kind === "actual") {
    return (
      <div className="flex flex-col gap-1 rounded-card border border-rule bg-glass px-4 py-3 text-ink">
        <span className="font-medium">{label ?? "Actual savings"}</span>
        <span className={AMOUNT}>{formatUsd(amountCents)}</span>
        {note && <span className="text-sm">{note}</span>}
      </div>
    );
  }
  const mark = kind === "estimated" ? (
    <span className="inline-flex min-h-7 w-max items-center gap-1.5 text-sm font-medium text-ink-2">
      <InfoIcon />
      Estimated
    </span>
  ) : (
    <span className="inline-flex min-h-7 w-max items-center gap-1.5 rounded-pill bg-accent px-2.5 text-sm font-medium text-accent-ink">
      <CheckIcon />
      {badge ?? "Confirmed by the hospital"}
    </span>
  );
  // beside: the label and the note keep a row each, the amount and its badge share one
  if (beside) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {label && <span className="basis-full font-medium">{label}</span>}
        <span className={AMOUNT}>{formatUsd(amountCents)}</span>
        {mark}
        {note && <span className="basis-full text-sm text-muted">{note}</span>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="font-medium">{label}</span>}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className={AMOUNT}>{formatUsd(amountCents)}</span>
        {mark}
      </div>
      {note && <span className="text-sm text-muted">{note}</span>}
    </div>
  );
}
