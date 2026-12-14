import type { Metadata } from "next";
import { connection } from "next/server";
import { ActionBar } from "@/components/snap/ActionBar";
import { PayAgain } from "@/components/snap/PayAgain";
import { Poller } from "@/components/snap/Poller";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { formatUsd } from "@/lib/money";
import { payReturnScreen } from "@/lib/server/payReturn";

/** Read per request; never indexed. */
export const instant = false;
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * The payment return page (rule 9; mocks 5a, 5b, 5c of the payments set). Paid: the amount from Stripe's session and the
 * way back to the case. Still confirming: refreshes until the payment is marked. Cancelled: nothing was charged.
 */
export default async function PayReturnPage({ searchParams }: Props) {
  await connection();
  const r = await payReturnScreen(await searchParams);

  if (r.state === "confirming") {
    return (
      <>
        <Poller next={null} poll />
        <div data-enter className="flex flex-col gap-4 px-6 pb-4">
          <h1>Confirming Your Payment</h1>
          {/* one live region, both sentences, one per line */}
          <div role="status" className="flex flex-col gap-4">
            <p>This takes a few seconds.</p>
            <p>This page moves on by itself.</p>
          </div>
        </div>
        <ActionBar>
          <TalkToPerson />
        </ActionBar>
      </>
    );
  }

  if (r.state === "cancelled") {
    return (
      <>
        <div data-enter className="flex flex-col gap-4 px-6 pb-4">
          <h1>Payment Cancelled</h1>
          <p>Nothing was charged.</p>
        </div>
        <ActionBar>
          {r.caseId && r.caseHref && <PayAgain kind={r.kind} caseId={r.caseId} fallback={r.caseHref} />}
          <TextAction href="/">Done for now</TextAction>
          <TalkToPerson />
        </ActionBar>
      </>
    );
  }

  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <h1>We&rsquo;re On It</h1>
        {r.amountCents != null && (
          <p>
            Paid <span className="font-mono">{formatUsd(r.amountCents)}</span>.
          </p>
        )}
      </div>
      <ActionBar>
        {r.caseHref ? <PrimaryAction href={r.caseHref}>Back to my case</PrimaryAction> : <PrimaryAction href="/">Done for now</PrimaryAction>}
        <TalkToPerson />
      </ActionBar>
    </>
  );
}
