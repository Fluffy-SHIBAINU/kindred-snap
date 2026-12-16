import { ActionBar } from "@/components/snap/ActionBar";
import { Clipping } from "@/components/snap/Clipping";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { MoneyBlock } from "@/components/snap/MoneyBlock";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { SubmitButton } from "@/components/snap/SubmitButton";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TEXT_CLASS } from "@/components/snap/TextAction";
import { formatUsd } from "@/lib/money";
import { resolvedScreen } from "@/lib/server/screens";
import { deleteCaseAction } from "./actions";
import { CaseView } from "@/components/snap/CaseTile";

export const instant = false;

const SUMMARY = TEXT_CLASS + " cursor-pointer list-none [&::-webkit-details-marker]:hidden";

/** Mock M06: the hospital's (simulated) letter, the three money labels that never merge, and the delete control. */
export default async function ResolvedPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const r = await resolvedScreen(id, await searchParams);
  const { letter, money, deleted } = r;
  const remove = async () => {
    "use server";
    await deleteCaseAction(id);
  };

  return (
    <>
      <CaseView id={id} className="flex flex-col gap-3 px-6 pb-2">
        <h1>{r.title}</h1>
        {deleted && (
          <p>{r.deletedText}</p>
        )}
        {letter && (
          <>
            <p>
              {letter.firstName} now owes <span className="font-mono [font-variant-numeric:tabular-nums]">{formatUsd(letter.newBalanceCents)}</span>.
            </p>
            <Clipping line={letter.line} amount={formatUsd(letter.newBalanceCents)} source={letter.source} />
          </>
        )}
        <DemoNotice>{PREVIEW_SENTENCE}</DemoNotice>
        {money && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            <MoneyBlock amountCents={money.estimatedCents} kind="estimated" label="Possible" />
            {money.confirmed ? (
              <MoneyBlock amountCents={money.confirmed.cents} kind="confirmed" label={money.confirmed.label} badge={money.confirmed.badge} />
            ) : (
              <p role="status" className="self-end text-sm text-muted">
                Waiting for the hospital&rsquo;s letter to be recorded
              </p>
            )}
            {money.actualCents != null && (
              <div className="col-span-2">
                <MoneyBlock amountCents={money.actualCents} kind="actual" />
              </div>
            )}
          </div>
        )}
        {r.canDelete && (
          <details className="w-full">
            <summary className={SUMMARY}>Delete documents, findings and responses</summary>
            <form action={remove} className="mt-1 flex flex-col gap-3 rounded-card bg-paper-2 px-4 py-3">
              <p className="text-sm">{r.deleteText}</p>
              <p className="text-sm">It cannot be undone.</p>
              <SubmitButton className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-input border border-ink bg-transparent px-5 font-medium text-ink">Delete them</SubmitButton>
            </form>
          </details>
        )}
        <TalkToPerson code={r.code} />
      </CaseView>
      <ActionBar>
        <PrimaryAction href="/snap">Snap another bill</PrimaryAction>
      </ActionBar>
    </>
  );
}
