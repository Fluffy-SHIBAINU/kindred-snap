import type { ReactNode } from "react";
import { FIGURE_CLASS } from "./figure";

/** A figure inside a sentence. Serif gold, no filled chip. */
export function Highlight({ children }: { children: ReactNode }) {
  return <span className={`${FIGURE_CLASS} text-gold`}>{children}</span>;
}

type Tone = "flag" | "clear" | "ink";

type Props = {
  /** the document line. Its cell fills the strip, so a block of rows can set its own amounts at the right edge. */
  line: ReactNode;
  /** the amount on that line, in the right-hand column. Omit when the figure sits inside `line`. */
  amount?: string;
  /** "Bill, page 1, line 3 (Q9967), statement Oct 20" — may include a SimulatedBadge */
  source: ReactNode;
  /** flag: gold edge on the night panel. clear: the notice's zero. ink: follows a ground card's own colour. */
  tone?: Tone;
  /** a flagged line, from a real finding */
  pulse?: boolean;
  /** that line is matched to a policy tier */
  connect?: boolean;
};

const SHELL: Record<Tone | "plain", string> = {
  plain: "border-white/10 bg-black/25",
  flag: "border-[rgba(230,192,123,0.65)] bg-[linear-gradient(90deg,rgba(230,192,123,0.13),rgba(0,0,0,0.2))] shadow-[0_0_34px_-10px_rgba(230,192,123,0.5)]",
  clear: "border-white/10 bg-black/25",
  ink: "border-current/25 bg-current/10",
};

const AMOUNT: Record<Tone | "plain", string> = {
  plain: "text-gold",
  flag: "text-gold",
  clear: "text-[#7fd8b7]",
  ink: "text-inherit",
};

/** `text-muted` is the night caption. On a ground card it stays cream, so it vanishes on white paper. */
const SOURCE: Record<Tone | "plain", string> = {
  plain: "text-muted",
  flag: "text-muted",
  clear: "text-muted",
  ink: "text-inherit",
};

/** A document line and its figure (the v2 amount panel). Stack two for a discrepancy. */
export function Clipping({ line, amount, source, tone, pulse, connect }: Props) {
  const key = tone ?? "plain";
  return (
    <div className={`motion-lift relative flex flex-col gap-1.5 rounded-2xl border px-4 py-3.5 ${SHELL[key]}`}>
      {pulse ? <span className="pulse-dot" aria-hidden="true" /> : null}
      {connect ? <span className="connect-dot" aria-hidden="true" /> : null}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3.5 gap-y-1 text-sm leading-[1.45]">
        <span className="min-w-0 font-medium">{line}</span>
        {amount && <span className={`${FIGURE_CLASS} text-xl leading-none ${AMOUNT[key]}`}>{amount}</span>}
      </div>
      <div className={`flex flex-wrap items-center gap-2 text-sm ${SOURCE[key]}`}>{source}</div>
    </div>
  );
}
