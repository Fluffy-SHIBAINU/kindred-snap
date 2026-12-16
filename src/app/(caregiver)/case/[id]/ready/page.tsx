import { notFound } from "next/navigation";
import { runFromReady } from "@/app/(caregiver)/scan/actions";
import { DeleteScan } from "@/components/snap/DeleteScan";
import { FastScanAnswer } from "@/components/snap/FastScanAnswer";
import { FlowRow } from "@/components/snap/FlowSteps";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { PayForScan } from "@/components/snap/PayForScan";
import { RunFastScan } from "@/components/snap/RunFastScan";
import { ScanAnswerBar } from "@/components/snap/ScanAnswerBar";
import { pickerRefusal } from "@/lib/fastScan/lines";
import { fastScanPagesOn } from "@/lib/server/scan";
import { readyScreen } from "@/lib/server/screens";

/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };

/**
 * Mock 4a (free, or the account's free first scan), then 5a while the scan runs; or 4b when the next scan is paid for,
 * or in 4b's place the picker's answer (6f, W19, W18) while the hospital cannot be checked (readyScreen). The form
 * carries the answers "Continue" kept, so the scan reads the same checked form the iPhone app sends (answerQuestions checks them again).
 */
export default async function ReadyPage({ params }: Props) {
  if (!fastScanPagesOn()) notFound();
  const { id } = await params;
  const r = await readyScreen(id);
  const a = r.answers;
  if (r.cant) {
    // 4b's place when the hospital cannot be checked now: the picker's answer and the answer page's buttons; nothing is stored
    return (
      <>
        <div data-enter className="flex flex-col gap-3 px-6 pb-4">
          <FlowRow step={2} />
          <FastScanAnswer lines={pickerRefusal(r.cant.answer, r.hospitalName)} hospitalName={r.hospitalName} />
          <DeleteScan id={id} photo={r.photo} />
        </div>
        <ScanAnswerBar id={id} code={r.code} answer={r.cant.answer.key} />
      </>
    );
  }
  if (r.before === "pay") return <PayForScan id={id} code={r.code} extra={<DeleteScan id={id} photo={r.photo} />} />;

  return (
    <form action={runFromReady} className="contents">
      <FreshOnReturn />
      <input type="hidden" name="caseId" value={id} />
      <input type="hidden" name="income" value={a.income} />
      <input type="hidden" name="household" value={a.household} />
      <input type="hidden" name="state" value={a.state} />
      <input type="hidden" name="insurance" value={a.insurance} />
      {a.programs.map((p) => (
        <input key={p} type="hidden" name="program" value={p} />
      ))}
      <input type="hidden" name="balance" value={a.balance} />
      <RunFastScan hospitalName={r.hospitalName} code={r.code} changeHref={`/case/${id}/questions`} before={r.before} extra={<DeleteScan id={id} photo={r.photo} />} />
    </form>
  );
}
