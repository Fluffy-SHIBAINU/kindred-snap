import { connection } from "next/server";
import { ActionBar } from "@/components/snap/ActionBar";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { DueAlert } from "@/components/snap/DueAlert";
import { MoneyBlock } from "@/components/snap/MoneyBlock";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { StepRow } from "@/components/snap/StepRow";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { doneScreen } from "@/lib/server/screens";
import { CaseView } from "@/components/snap/CaseTile";

export const instant = false;

/** Mock M05: what was sent (simulated), the case code, the estimate and the hold that was asked for. Each visit checks whether the hospital's simulated reply is due. */
export default async function DonePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  await connection(); // the due-date and demo-clock reads below are request-time values
  const d = await doneScreen(id, await searchParams);
  const { answered } = d;

  return (
    <>
      <CaseView id={id} className="flex flex-col gap-3 px-6 pb-2">
        <h1>{answered ? `${d.hospitalName} Answered` : "Done! You Will Hear Back in 2 to 4 Weeks"}</h1>
        <ol aria-label={`Sent: ${d.sent.length}, with your OK`} className="m-0 flex list-none flex-col gap-2 p-0">
          {d.sent.map((a) => (
            <StepRow key={a.id} step={{ key: a.id, title: a.title, status: "done", summary: a.summary }} />
          ))}
        </ol>
        <DemoNotice>{PREVIEW_SENTENCE}</DemoNotice>
        {answered ? (
          <p role="status">
            Their letter arrived {d.letterReceived}. Your case code: <span className="font-mono">{d.code}</span>.
          </p>
        ) : (
          <p>
            We&rsquo;ll text you the moment {d.hospitalName} answers. Your case code: <span className="font-mono">{d.code}</span>.
          </p>
        )}
        {d.estimate && <MoneyBlock amountCents={d.estimate.cents} kind="estimated" label="Possible" note={d.estimate.note} />}
        {d.dueShort && (
          <DueAlert>
            Bill due {d.dueShort}. We asked {d.hospitalName} to hold the account; the hold is asked for, not confirmed.
          </DueAlert>
        )}
      </CaseView>
      <ActionBar>
        {answered ? <PrimaryAction href={d.resolvedHref}>See what they said</PrimaryAction> : <PrimaryAction href={d.caseHref}>Back to my case</PrimaryAction>}
        {answered && <TextAction href={d.caseHref}>Back to my case</TextAction>}
        <TalkToPerson code={d.code} />
      </ActionBar>
    </>
  );
}
