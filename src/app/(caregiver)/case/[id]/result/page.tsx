import { ActionBar } from "@/components/snap/ActionBar";
import { Clipping, Highlight } from "@/components/snap/Clipping";
import { FlowRow } from "@/components/snap/FlowSteps";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { DueAlert } from "@/components/snap/DueAlert";
import { CheckIcon } from "@/components/snap/icons";
import { MoneyBlock } from "@/components/snap/MoneyBlock";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { FIGURE_CLASS } from "@/components/snap/figure";
import { formatUsd } from "@/lib/money";
import { flowStep } from "@/lib/motion";
import { resultScreen } from "@/lib/server/screens";
import { approveAndSendAction, closeCaseAction } from "./actions";
import { CaseView } from "@/components/snap/CaseTile";

export const instant = false;

const SUMMARY = "inline-flex min-h-12 w-full cursor-pointer list-none items-center justify-center px-2 font-medium text-gold underline decoration-1 underline-offset-[0.16em] [&::-webkit-details-marker]:hidden";

/** Mock M04 (a discrepancy) and E03 (the bill matches the notice): what the app found and the one tap that sends the letters. */
export default async function ResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const r = await resultScreen(id, await searchParams);
  const { gapCents: gap, eligibility: e, firstName: name, letters: actions, discrepancy: d } = r;
  const approve = approveAndSendAction.bind(null, id, r.hints);
  const close = closeCaseAction.bind(null, id);

  const body = d ? (
    <>
      <h1>
        {e?.status === "free" ? `${name} May Qualify for Free Care` : e?.status === "discount" ? <>{name} May Get <em>{e.discountPercent}% Off</em></> : <>We Found <span className={`${FIGURE_CLASS} text-gold`}>{formatUsd(gap)}</span> You May Not Owe</>}
      </h1>
      <h2>
        And <span className={`${FIGURE_CLASS} text-gold`}>{formatUsd(gap)}</span> of This Bill May Not Be {name}&rsquo;s to Pay
      </h2>
      <div className="flex flex-col gap-2">
        <Clipping tone="flag" pulse={r.marks.pulse} connect={r.marks.connect} line={d.bill.line} amount={formatUsd(d.bill.amountCents)} source={d.bill.source} />
        <Clipping tone="clear" line={d.msn.line} amount={formatUsd(d.msn.amountCents)} source={d.msn.source} />
      </div>
    </>
  ) : (
    <NoDiscrepancy r={r} />
  );

  return (
    <>
      <CaseView id={id} className="flex flex-col gap-3 px-6 pb-2">
        <FreshOnReturn />
        <FlowRow step={flowStep("result")} ready={r.ready} />
        <div data-reveal className="flex flex-col gap-3">
        {body}
        {r.estimate && (
          <div className="rounded-card border border-rule bg-glass px-5 py-5">
            <MoneyBlock amountCents={r.estimate.cents} kind="estimated" note={r.estimate.note} />
          </div>
        )}
        {actions.length > 0 ? (
          <>
            <p className="text-sm text-muted">
              One tap sends {actions.length === 1 ? "the letter" : "both letters"} to {r.hospitalName}.
            </p>
            <details id="letters" className="flex flex-col gap-3">
              <summary className={SUMMARY}>Show the letters first</summary>
              <div className="flex flex-col gap-3 pt-2">
                {actions.map((a) => (
                  <Letter key={a.id} action={a} />
                ))}
              </div>
            </details>
          </>
        ) : (
          <p>Nothing to send. The bill agrees with the notice, and the hospital&rsquo;s help program does not apply at this income.</p>
        )}
        {r.dueShort && (
          <DueAlert>
            Bill due {r.dueShort}.{actions.length > 0 ? ` We ask ${r.hospitalName} to hold the account while they review.` : ""}
          </DueAlert>
        )}
        </div>
      </CaseView>
      <ActionBar>
        {actions.length > 0 ? (
          <>
            <form action={approve}>
              <PrimaryAction>{gap > 0 ? "Draft the letters and send" : "Check the help program"}</PrimaryAction>
            </form>
            <DemoNotice>{PREVIEW_SENTENCE}</DemoNotice>
          </>
        ) : (
          <form action={close}>
            <PrimaryAction>Done for now</PrimaryAction>
          </form>
        )}
        {actions.length > 0 && gap === 0 && (
          <form action={close}>
            <TextAction type="submit">Done for now</TextAction>
          </form>
        )}
        <TalkToPerson code={r.code} />
      </ActionBar>
    </>
  );
}

type Result = Awaited<ReturnType<typeof resultScreen>>;

function Letter({ action }: { action: Result["letters"][number] }) {
  return (
    <article className="flex flex-col gap-2 rounded-card border border-rule bg-glass px-4 py-3 shadow-card backdrop-blur-[10px]">
      <h3 className="text-lg leading-[1.15]">{action.title}</h3>
      <pre className="whitespace-pre-wrap font-body text-sm leading-[1.5] text-ink-2">{action.draft}</pre>
    </article>
  );
}

/** Mock E03: every line agrees with the notice. */
function NoDiscrepancy({ r }: { r: Result }) {
  const n = r.noDiscrepancy!;
  return (
    <>
      <h1>This Bill Matches Medicare</h1>
      <p className="flex items-center gap-2">
        <CheckIcon size={24} /> {n.matched} of {n.lines} lines match
      </p>
      <div className="flex flex-col gap-2">
        {n.matches.map((m) => (
          <Clipping
            key={m.n}
            line={m.line}
            source={
              <span>
                Billed {formatUsd(m.billedCents)}. Medicare approved {formatUsd(m.approvedCents)}; your share <Highlight>{formatUsd(m.shareCents)}</Highlight>.
              </span>
            }
          />
        ))}
      </div>
      {n.totals && (
        <p>
          Medicare says you may be billed <Highlight>{formatUsd(n.totals.maxYouMayBeBilledCents)}</Highlight>. {r.hospitalName} asks for <Highlight>{formatUsd(n.totals.patientOwesCents)}</Highlight>. Nothing to dispute.
        </p>
      )}
      <p>{r.dueShort ? `Due ${r.dueShort}. ` : ""}You may still qualify for {r.hospitalName}&rsquo;s help program; we can prepare that application.</p>
    </>
  );
}
