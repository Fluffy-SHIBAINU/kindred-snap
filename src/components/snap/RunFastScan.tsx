"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PAY_LINES } from "@/lib/fastScan/payLines";
import { formatUsd } from "@/lib/money";
import { useFormStatus } from "react-dom";
import type { Step } from "@/lib/types";
import { ActionBar } from "./ActionBar";
import { FlowRow } from "./FlowSteps";
import { PRIMARY_CLASS } from "./PrimaryAction";
import { StepRow } from "./StepRow";
import { SubmitButton } from "./SubmitButton";
import { TalkToPerson } from "./TalkToPerson";
import { TextAction } from "./TextAction";

/**
 * Which form of 4a (scan.ts beforeRun): "free_first" adds "Your first scan is free."; "paid_unused" shows no price and
 * says "You already paid for a scan." and "This one uses it.", one sentence per line.
 */
type Props = { hospitalName: string; code: string; changeHref: string; before?: string; extra?: React.ReactNode };

/** How long each feed row stays active before the next lights, while the scan runs. */
const STEP_MS = 650;

/**
 * Mock 4a: "Free", with "Your first scan is free." when the account's free scan is the one this run uses, and while the
 * scan runs, 5a in its free form: "We’re On It" and the progress feed, without "Paid $0.99.". An account that holds an
 * unused paid scan (one that went back after a non-answer) sees 4a with no price and the two paid-unused lines: it owes
 * nothing, and the button runs the scan. Render inside the form that runs the scan:
 * the form's own pending state is the switch, so nothing is faked on the server. The feed's rows light in turn while the
 * answer is on its way; under Reduce Motion they change without moving (motion.css).
 */
export function RunFastScan({ hospitalName, code, changeHref, before, extra }: Props) {
  const { pending } = useFormStatus();
  return pending ? <Running hospitalName={hospitalName} code={code} /> : <Ready hospitalName={hospitalName} code={code} changeHref={changeHref} before={before} extra={extra} />;
}

function Ready({ hospitalName, code, changeHref, before, extra }: Props) {
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={2} />
        <h1 className="my-1">Ready to Check</h1>
        <div className="flex items-baseline justify-between gap-3 rounded-card border border-rule bg-glass px-5 py-4 shadow-card backdrop-blur-[10px]">
          <h2>Fast Scan</h2>
          {before !== "paid_unused" && <span className="font-display text-xl text-accent-deep">Free</span>}
        </div>
        {before === "free_first" && <p className="text-lg">{PAY_LINES.firstFree}</p>}
        {before === "paid_unused" && (
          <>
            <p className="text-lg">{PAY_LINES.alreadyPaid}</p>
            <p className="text-lg">{PAY_LINES.thisOneUsesIt}</p>
          </>
        )}
        <p className="text-lg">Snap reads {hospitalName}’s financial assistance policy and checks it against your answers.</p>
        {extra}
      </div>
      <ActionBar>
        <SubmitButton className={PRIMARY_CLASS}>Run Fast Scan</SubmitButton>
        <TextAction href={changeHref}>Change my answers</TextAction>
        <TalkToPerson code={code} />
      </ActionBar>
    </>
  );
}

/**
 * 5a after a payment: "We’re On It", "Paid $0.99." and the feed. The scan already ran on the server (screens.ts
 * payScreen); the feed lights in turn, then the answer replaces it. "Next" goes there at once, and without JavaScript.
 */
export function PaidRunning({ hospitalName, code, amountCents, next }: { hospitalName: string; code: string; amountCents: number | null; next: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = setTimeout(() => router.replace(next), STEP_MS * 3 + 300);
    return () => clearTimeout(t);
  }, [next, router]);
  const paid =
    amountCents != null ? (
      <p>
        {PAY_LINES.paid} <span className="font-mono">{formatUsd(amountCents)}</span>.
      </p>
    ) : null;
  return <Running hospitalName={hospitalName} code={code} paid={paid} next={next} />;
}

function Running({ hospitalName, code, paid, next }: Omit<Props, "changeHref"> & { paid?: React.ReactNode; next?: string }) {
  const titles = [`Reading ${hospitalName}’s policy`, "Finding the patient’s income level", "Writing the answer"];
  const [active, setActive] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // the button that was pressed is gone: keep focus on the screen that replaced it
    heading.current?.focus();
    const t = setInterval(() => setActive((a) => Math.min(a + 1, titles.length - 1)), STEP_MS);
    return () => clearInterval(t);
  }, [titles.length]);

  const steps: Step[] = titles.map((title, i) => ({ key: String(i), title, status: i < active ? "done" : i === active ? "active" : "waiting", summary: "" }));
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={3} />
        <h1 ref={heading} tabIndex={-1} className="my-1 outline-none">
          We’re On It
        </h1>
        {paid}
        <ol aria-live="polite" className="m-0 flex list-none flex-col gap-2 p-0">
          {steps.map((s) => (
            <StepRow key={s.key} step={s} />
          ))}
        </ol>
        <p className="text-sm text-muted">Nothing for you to do yet. This page updates on its own.</p>
      </div>
      <ActionBar>
        {next && <TextAction href={next}>{PAY_LINES.next}</TextAction>}
        <TalkToPerson code={code} />
      </ActionBar>
    </>
  );
}
