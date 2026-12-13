"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { Step } from "@/lib/types";
import { ActionBar } from "./ActionBar";
import { FlowRow } from "./FlowSteps";
import { PRIMARY_CLASS } from "./PrimaryAction";
import { StepRow } from "./StepRow";
import { SubmitButton } from "./SubmitButton";
import { TalkToPerson } from "./TalkToPerson";
import { TextAction } from "./TextAction";

type Props = { hospitalName: string; code: string; changeHref: string };

/** How long each feed row stays active before the next lights, while the scan runs. */
const STEP_MS = 650;

/**
 * Mock 4a in its free form ("Free", without "Your first scan is free.", which is PR 5's), and while the scan runs, 5a in
 * its free form: "We’re On It" and the progress feed, without "Paid $0.99.". Render inside the form that runs the scan:
 * the form's own pending state is the switch, so nothing is faked on the server. The feed's rows light in turn while the
 * answer is on its way; under Reduce Motion they change without moving (motion.css).
 */
export function RunFastScan({ hospitalName, code, changeHref }: Props) {
  const { pending } = useFormStatus();
  return pending ? <Running hospitalName={hospitalName} code={code} /> : <Ready hospitalName={hospitalName} code={code} changeHref={changeHref} />;
}

function Ready({ hospitalName, code, changeHref }: Props) {
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={2} />
        <h1 className="my-1">Ready to Check</h1>
        <div className="flex items-baseline justify-between gap-3 rounded-card border border-rule bg-glass px-5 py-4 shadow-card backdrop-blur-[10px]">
          <h2>Fast Scan</h2>
          <span className="font-display text-xl text-accent-deep">Free</span>
        </div>
        <p className="text-lg">Snap reads {hospitalName}’s financial assistance policy and checks it against your answers.</p>
      </div>
      <ActionBar>
        <SubmitButton className={PRIMARY_CLASS}>Run Fast Scan</SubmitButton>
        <TextAction href={changeHref}>Change my answers</TextAction>
        <TalkToPerson code={code} />
      </ActionBar>
    </>
  );
}

function Running({ hospitalName, code }: Omit<Props, "changeHref">) {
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
        <ol aria-live="polite" className="m-0 flex list-none flex-col gap-2 p-0">
          {steps.map((s) => (
            <StepRow key={s.key} step={s} />
          ))}
        </ol>
        <p className="text-sm text-muted">Nothing for you to do yet. This page updates on its own.</p>
      </div>
      <ActionBar>
        <TalkToPerson code={code} />
      </ActionBar>
    </>
  );
}
