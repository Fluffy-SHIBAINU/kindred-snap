import { notFound } from "next/navigation";
import { ActionBar } from "@/components/snap/ActionBar";
import { CaseView } from "@/components/snap/CaseTile";
import { DeleteScan } from "@/components/snap/DeleteScan";
import { FlowRow } from "@/components/snap/FlowSteps";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { QuestionsForm } from "@/components/snap/QuestionsForm";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { fastScanPagesOn } from "@/lib/server/scan";
import { questionsScreen } from "@/lib/server/screens";

/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Mock 3, the questions, about the patient ("the patient", decided 2026-12-12). "Continue" keeps the answers and shows 4a;
 * Medicaid or QMB answers 6g at once (saveAnswers). A wrong answer comes back with its line next to its question (W30 to
 * W34), or above them all when no question owns it (W35).
 */
export default async function QuestionsPage({ params, searchParams }: Props) {
  if (!fastScanPagesOn()) notFound();
  const { id } = await params;
  const q = await questionsScreen(id, await searchParams);

  return (
    <>
      <CaseView id={id} className="flex flex-col gap-4 px-6 pb-4">
        <FreshOnReturn />
        <FlowRow step={2} />
        <h1 className="my-1">A Few Questions</h1>
        <QuestionsForm id={id} initial={q} />
        <DeleteScan id={id} photo={q.photo} />
      </CaseView>
      <ActionBar>
        <PrimaryAction form="questions-form">Continue</PrimaryAction>
        <TalkToPerson code={q.code} />
      </ActionBar>
    </>
  );
}
