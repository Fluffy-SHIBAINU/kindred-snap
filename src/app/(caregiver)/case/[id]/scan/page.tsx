import { notFound, redirect } from "next/navigation";
import { ActionBar } from "@/components/snap/ActionBar";
import { CaseView } from "@/components/snap/CaseTile";
import { FastScanAnswer } from "@/components/snap/FastScanAnswer";
import { FlowRow } from "@/components/snap/FlowSteps";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { linesFor } from "@/lib/fastScan/lines";
import { fastScanPagesOn } from "@/lib/server/scan";
import { scanScreen } from "@/lib/server/screens";

/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };

/**
 * Mocks 6a to 6g: the stored answer. 6a and 6b end with the no-offer bar, "Done for now" ("See Case review" stays hidden
 * until Case review exists); 6f offers another hospital, or when Waive did not answer, the same scan again. 6d is not
 * built: an answer that needs more goes back to the questions.
 */
export default async function ScanAnswerPage({ params }: Props) {
  if (!fastScanPagesOn()) notFound();
  const { id } = await params;
  const r = await scanScreen(id);
  if (r.answer.key === "more") redirect(`/case/${id}/questions`);
  const lines = linesFor(r.answer, r.hospitalName, r.blanks);
  const quotes = [...new Set(r.evidence.map((e) => e.quote).filter((q): q is string => Boolean(q)))];
  const key = r.answer.key;

  return (
    <>
      <CaseView id={id} className="flex flex-col gap-3 px-6 pb-4">
        <FreshOnReturn />
        <FlowRow step={3} />
        <FastScanAnswer lines={lines} hospitalName={r.hospitalName} quotes={quotes} />
      </CaseView>
      <ActionBar>
        {key === "unreachable" ? (
          <>
            <PrimaryAction href={`/case/${id}/ready`}>Try again</PrimaryAction>
            <TextAction href="/scan">Pick another hospital</TextAction>
          </>
        ) : key === "cant" ? (
          <>
            <PrimaryAction href="/scan">Pick another hospital</PrimaryAction>
            <TextAction href="/">Done for now</TextAction>
          </>
        ) : (
          <PrimaryAction href="/">Done for now</PrimaryAction>
        )}
        <TalkToPerson code={r.code} />
      </ActionBar>
    </>
  );
}
