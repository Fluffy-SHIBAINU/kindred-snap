"use client";

import { useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { billIsBeingRead } from "@/lib/motion";
import { ReadingMarks } from "./ReadingMarks";

const ACCEPT = "image/*,application/pdf";

/**
 * Line button on the night ground: hairline, cream label. `no-underline` is for a link that wears it (Snap's private mode
 * link); it stays in this string because a server page receives the export as a client reference and cannot add to it.
 */
export const SECONDARY_CLASS =
  "flex min-h-14 w-full items-center justify-center gap-2.5 rounded-pill border border-transparent bg-line-fill px-5 font-semibold text-ink no-underline " +
  "motion-lift shadow-secondary";

/** A 96px glass tray with an icon on the left. */
export const TILE_CLASS = "motion-lift flex min-h-24 w-full items-center gap-3.5 rounded-card border border-rule bg-glass p-[18px] text-left text-ink shadow-card backdrop-blur-[10px]";

type Props = {
  action: (formData: FormData) => Promise<void>;
  /** opens the camera directly on phones; without it the picker offers files and the library */
  capture?: boolean;
  /** extra fields the action reads, e.g. { caseId } */
  hidden?: Record<string, string>;
  /** the visible control's look: PRIMARY_CLASS, SECONDARY_CLASS, TEXT_CLASS or TILE_CLASS */
  className: string;
  children: ReactNode;
  /** announced while the action runs, e.g. "Reading the bill…" */
  pendingText: string;
  /** this form is the bill photo. The scan line shows only while that read is in flight. */
  bill?: boolean;
};

/**
 * One file input that submits the moment a file is chosen. The <label> is the visible control (the input itself is
 * screen-reader-only but keyboard focusable: Enter or Space opens the picker); without JavaScript the fallback button submits.
 */
export function UploadForm({ action, capture, hidden = {}, className, children, pendingText, bill = false }: Props) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={action} className="relative flex w-full flex-col gap-1">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className={className + " cursor-pointer has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"}>
        <input
          type="file"
          name="document"
          accept={ACCEPT}
          capture={capture ? "environment" : undefined}
          className="sr-only"
          onChange={() => form.current?.requestSubmit()}
        />
        {children}
      </label>
      <noscript>
        <button type="submit" className={SECONDARY_CLASS}>Upload</button>
      </noscript>
      <Pending text={pendingText} bill={bill} />
    </form>
  );
}

function Pending({ text, bill }: { text: string; bill: boolean }) {
  const { pending } = useFormStatus();
  const reading = billIsBeingRead({ kind: "bill-form", pending: bill && pending });
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 flex flex-col gap-1 pb-1">
      {reading ? <ReadingMarks /> : null}
      <p role="status" aria-live="polite" className="text-sm text-muted">
        {pending ? text : ""}
      </p>
    </div>
  );
}
