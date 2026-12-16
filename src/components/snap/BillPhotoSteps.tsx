"use client";

import { useEffect, useRef, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import type { Hospital } from "@/lib/hospitals";
import { PHOTO_TEXT } from "@/lib/billPhotoText";
import { ActionBar } from "./ActionBar";
import { Field, FieldError } from "./Field";
import { FlowRow } from "./FlowSteps";
import { SpinnerIcon } from "./icons";
import { PRIMARY_CLASS } from "./PrimaryAction";
import { TalkToPerson } from "./TalkToPerson";
import { TEXT_CLASS } from "./TextAction";

/**
 * The bill photo steps on the picker (BILL_PHOTO): consent (asked each time, before the photo leaves the device), the
 * read in progress, and the check of what was read. The list stays one tap away on each.
 */

function Heading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h1 ref={ref} tabIndex={-1} className="my-1 outline-none">
      {children}
    </h1>
  );
}

/** Consent: what is sent, to whom, what is read and how long it is kept. Choosing a photo is the yes; nothing is sent before. */
export function PhotoConsent({ onFile, onList }: { onFile: (f: File) => void; onList: () => void }) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onFile(f);
  };
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={1} />
        <Heading>{PHOTO_TEXT.consentTitle}</Heading>
        {/* body size, so both paragraphs show above the button bar on a 390x844 phone */}
        <p>{PHOTO_TEXT.consentRead}</p>
        <p>{PHOTO_TEXT.consentKeep}</p>
      </div>
      <ActionBar>
        {/* no `capture`: a phone offers the camera and the photo library; one photo, no PDF */}
        <label className={PRIMARY_CLASS + " cursor-pointer focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus"}>
          <input type="file" accept="image/*" className="sr-only" onChange={pick} />
          {PHOTO_TEXT.consentAgree}
        </label>
        <button type="button" className={TEXT_CLASS} onClick={onList}>
          {PHOTO_TEXT.useList}
        </button>
        <TalkToPerson />
      </ActionBar>
    </>
  );
}

/** The read in progress (up to 30 s): the list is one tap away; the read already sent still counts. */
export function PhotoReading({ onList }: { onList: () => void }) {
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={1} />
        <p role="status" className="status-in flex items-center gap-3 text-lg">
          <SpinnerIcon />
          {PHOTO_TEXT.reading}
        </p>
      </div>
      <ActionBar>
        <button type="button" className={TEXT_CLASS} onClick={onList}>
          {PHOTO_TEXT.useList}
        </button>
        <TalkToPerson />
      </ActionBar>
    </>
  );
}

type ConfirmProps = {
  hospital: Hospital;
  amount: string;
  date: string;
  error: string | null;
  pending: boolean;
  onAmount: (v: string) => void;
  onDate: (v: string) => void;
  onSubmit: () => void;
  onOther: () => void;
};

/** What was read, for the person to check and change; nothing is stored before "Continue". */
export function PhotoConfirm({ hospital, amount, date, error, pending, onAmount, onDate, onSubmit, onOther }: ConfirmProps) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!pending) onSubmit();
  };
  return (
    <form onSubmit={submit} className="contents">
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={1} />
        <Heading>{PHOTO_TEXT.confirmTitle}</Heading>
        <p className="text-lg">{PHOTO_TEXT.confirmLead}</p>
        <div className="flex flex-col gap-1 rounded-card border border-rule bg-glass px-5 py-3">
          <span className="text-sm text-muted">{PHOTO_TEXT.hospitalLabel}</span>
          <span className="font-medium">{hospital.name}</span>
          <span className="text-sm text-muted">
            {hospital.city}, {hospital.state}
          </span>
        </div>
        <Field id="photo-amount" label={PHOTO_TEXT.amountLabel} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => onAmount(e.target.value)} />
        <Field id="photo-date" label={PHOTO_TEXT.dateLabel} type="date" value={date} onChange={(e) => onDate(e.target.value)} />
        {error && <FieldError id="photo-error">{error}</FieldError>}
      </div>
      <ActionBar>
        <button type="submit" className={PRIMARY_CLASS} aria-busy={pending || undefined} aria-disabled={pending || undefined}>
          {pending && <SpinnerIcon />}
          {PHOTO_TEXT.confirmButton}
        </button>
        <button type="button" className={TEXT_CLASS} onClick={onOther}>
          {PHOTO_TEXT.otherHospital}
        </button>
        <TalkToPerson />
      </ActionBar>
    </form>
  );
}
