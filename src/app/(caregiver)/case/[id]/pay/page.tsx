import { notFound } from "next/navigation";
import { ActionBar } from "@/components/snap/ActionBar";
import { PayAgain } from "@/components/snap/PayAgain";
import { Poller } from "@/components/snap/Poller";
import { PaidRunning } from "@/components/snap/RunFastScan";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { PAY_LINES } from "@/lib/fastScan/payLines";
import { fastScanPagesOn } from "@/lib/server/scan";
import { payScreen } from "@/lib/server/screens";

/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };

/**
 * A Fast Scan's payment return (the payments mocks 5a, 5b, 5c), where /pay/return sends it. 5a: "Paid $0.99." and the
 * feed, then the answer (the scan ran on the server). 5b: nothing was charged; "Try again" opens a checkout again. 5c:
 * the page asks the server again every 1.5 s until Stripe's payment is confirmed; that needs JavaScript (Poller).
 */
export default async function PayPage({ params }: Props) {
  if (!fastScanPagesOn()) notFound();
  const { id } = await params;
  const r = await payScreen(id);

  if (r.step === "5a") return <PaidRunning hospitalName={r.hospitalName} code={r.code} amountCents={r.amountCents} next={r.next} />;

  if (r.step === "5c") {
    return (
      <>
        <Poller next={null} poll />
        <div data-enter className="flex flex-col gap-4 px-6 pb-4">
          <h1>{PAY_LINES.confirmingTitle}</h1>
          {/* one live region, both sentences, one per line */}
          <div role="status" className="flex flex-col gap-4">
            <p>{PAY_LINES.takesSeconds}</p>
            <p>{PAY_LINES.movesOnItself}</p>
          </div>
        </div>
        <ActionBar>
          <TalkToPerson code={r.code} />
        </ActionBar>
      </>
    );
  }

  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <h1>{PAY_LINES.cancelledTitle}</h1>
        <p>{PAY_LINES.nothingCharged}</p>
      </div>
      <ActionBar>
        <PayAgain kind="fast_scan" caseId={id} fallback={`/case/${id}/ready`} notOpened="carry" />
        <TextAction href="/">Done for now</TextAction>
        <TalkToPerson code={r.code} />
      </ActionBar>
    </>
  );
}
