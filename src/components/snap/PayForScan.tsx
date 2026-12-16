import { PAY_LINES } from "@/lib/fastScan/payLines";
import { ActionBar } from "./ActionBar";
import { FlowRow } from "./FlowSteps";
import { PayAgain } from "./PayAgain";
import { TalkToPerson } from "./TalkToPerson";
import { TextAction } from "./TextAction";

/**
 * Mock 4b, before a later scan: "Fast Scan, $0.99" and where the payment happens. "Continue to payment" asks
 * /api/v1/checkout for Stripe's page and goes there (PayAgain); it needs JavaScript, as Snap's form-action 'self' keeps a
 * plain form from leaving the site. When the page could not open, the person stays and the two lines show under the
 * button; any other refusal loads the case's ready screen again, which shows what applies.
 */
export function PayForScan({ id, code, extra }: { id: string; code: string; extra?: React.ReactNode }) {
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={2} />
        <h1 className="my-1">Ready to Check</h1>
        <div className="flex items-baseline justify-between gap-3 rounded-card border border-rule bg-glass px-5 py-4 shadow-card backdrop-blur-[10px]">
          <h2>Fast Scan</h2>
          <span className="font-display text-xl text-accent-deep">{PAY_LINES.price}</span>
        </div>
        <p className="text-lg">{PAY_LINES.payOnProvider}</p>
        {extra}
      </div>
      <ActionBar>
        <PayAgain kind="fast_scan" caseId={id} fallback={`/case/${id}/ready`} notOpened="show">
          {PAY_LINES.continueToPayment}
        </PayAgain>
        <TextAction href={`/case/${id}/questions`}>Change my answers</TextAction>
        <TalkToPerson code={code} />
      </ActionBar>
    </>
  );
}
