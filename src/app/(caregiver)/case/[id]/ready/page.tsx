import { notFound } from "next/navigation";
import { runFromReady } from "@/app/(caregiver)/scan/actions";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { PayForScan } from "@/components/snap/PayForScan";
import { RunFastScan } from "@/components/snap/RunFastScan";
import { fastScanPagesOn } from "@/lib/server/scan";
import { readyScreen } from "@/lib/server/screens";

/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };

/**
 * Mock 4a (free, or the account's free first scan), then 5a while the scan runs; or 4b when the next scan is paid for. The form carries the answers "Continue" kept, so the scan reads
 * the same checked form the iPhone app sends (answerQuestions checks them again).
 */
export default async function ReadyPage({ params }: Props) {
  if (!fastScanPagesOn()) notFound();
  const { id } = await params;
  const r = await readyScreen(id);
  const a = r.answers;
  if (r.before === "pay") return <PayForScan id={id} code={r.code} />;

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
      <RunFastScan hospitalName={r.hospitalName} code={r.code} changeHref={`/case/${id}/questions`} before={r.before} />
    </form>
  );
}
