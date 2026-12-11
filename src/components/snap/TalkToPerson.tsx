import { ChevronIcon } from "./icons";

/** "Talk to a person": a plain <details> sheet and, when known, the case code to read out. */
export function TalkToPerson({ code }: { code?: string }) {
  return (
    <details className="group w-full rounded-card border border-rule bg-glass">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-5 py-3 font-medium [&::-webkit-details-marker]:hidden">
        <span>Talk to a person</span>
        <span className="disclosure-chevron shrink-0 text-gold group-open:rotate-180">
          <ChevronIcon />
        </span>
      </summary>
      <div className="mt-1 flex flex-col gap-1 rounded-card bg-paper-2 px-4 py-3 text-sm text-ink">
        <p>A phone line is not open yet.</p>
        {code && (
          <p>
            Give the case code <span className="font-mono">{code}</span>.
          </p>
        )}
      </div>
    </details>
  );
}
