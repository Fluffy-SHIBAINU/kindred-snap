"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startScanAction } from "@/app/(caregiver)/scan/actions";
import type { Hospital } from "@/lib/hospitals";
import { pickerRefusal } from "@/lib/fastScan/lines";
import { ActionBar } from "./ActionBar";
import { FastScanAnswer } from "./FastScanAnswer";
import { INPUT_CLASS } from "./Field";
import { FlowRow } from "./FlowSteps";
import { PRIMARY_CLASS } from "./PrimaryAction";
import { SubmitButton } from "./SubmitButton";
import { TalkToPerson } from "./TalkToPerson";
import { TEXT_CLASS } from "./TextAction";

type Props = { query: string; hospitals: Hospital[]; fromBill: boolean };
type Refusal = Awaited<ReturnType<typeof startScanAction>> & { ccn: string };

/** Typing waits this long before the list is asked for again. */
const SEARCH_MS = 250;

const ROW =
  "motion-lift flex min-h-16 w-full flex-col items-start justify-center gap-0.5 rounded-card border border-rule bg-glass px-5 py-3 text-left shadow-card backdrop-blur-[10px] " +
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * Mock 2, the hospital picker: search by name or city, then a hospital. A usable one starts the case and goes to its
 * questions (startScanAction redirects). One Snap may not answer from is refused here, before any question or case (plan
 * §1.3): 6f takes the list's place, with focus on its title. The list follows the typing (the page's `q`), and without
 * JavaScript the search is a plain GET form.
 */
export function HospitalPicker({ query, hospitals, fromBill }: Props) {
  const router = useRouter();
  const [text, setText] = useState(query);
  const [, startSearch] = useTransition();
  const [refusal, pick] = useActionState(async (_: Refusal | null, form: FormData): Promise<Refusal | null> => {
    const r = await startScanAction(form);
    return r ? { ...r, ccn: String(form.get("ccn")) } : null;
  }, null);
  // "Pick another hospital" sets aside the refusal on screen; a new pick brings a new one
  const [dismissed, setDismissed] = useState<Refusal | null>(null);
  const shown = refusal && refusal !== dismissed ? refusal : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (shown) heading.current?.focus();
  }, [shown]);

  useEffect(() => {
    if (text === query) return;
    const t = setTimeout(() => {
      const sp = new URLSearchParams();
      if (text.trim()) sp.set("q", text.trim());
      if (fromBill) sp.set("from", "bill");
      startSearch(() => router.replace(`/scan${sp.size ? `?${sp}` : ""}`, { scroll: false }));
    }, SEARCH_MS);
    return () => clearTimeout(t);
  }, [text, query, fromBill, router]);

  const another = () => {
    setDismissed(refusal);
    requestAnimationFrame(() => search.current?.focus());
  };

  if (shown?.answer) {
    const lines = pickerRefusal(shown.answer, shown.hospitalName);
    return (
      <>
        <div className="flex flex-col gap-3 px-6 pb-4">
          <FlowRow step={1} />
          <FastScanAnswer lines={lines} hospitalName={shown.hospitalName} headingRef={heading} />
        </div>
        <ActionBar>
          {shown.answer.key === "unreachable" ? (
            <>
              <form action={pick}>
                <input type="hidden" name="ccn" value={shown.ccn} />
                <SubmitButton className={PRIMARY_CLASS}>Try again</SubmitButton>
              </form>
              <button type="button" className={TEXT_CLASS} onClick={another}>
                Pick another hospital
              </button>
            </>
          ) : (
            <>
              <button type="button" className={PRIMARY_CLASS} onClick={another}>
                Pick another hospital
              </button>
              <Link href="/" className={TEXT_CLASS}>
                Done for now
              </Link>
            </>
          )}
          <TalkToPerson />
        </ActionBar>
      </>
    );
  }

  const searched = text.trim() !== "" && text === query;
  return (
    <>
      <div data-enter className="flex flex-col gap-4 px-6 pb-4">
        <FlowRow step={1} />
        <h1 className="my-1">Which Hospital Sent the Bill?</h1>
        {fromBill && <p className="text-lg">To check this bill, choose the hospital that sent it.</p>}
        <form role="search" action="/scan" method="get" onSubmit={(e) => e.preventDefault()}>
          {fromBill && <input type="hidden" name="from" value="bill" />}
          <div className="relative">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              ref={search}
              type="search"
              name="q"
              aria-label="Search by hospital name or city"
              aria-controls="hospital-results"
              placeholder="Search by hospital name or city"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className={`${INPUT_CLASS} pl-12`}
            />
          </div>
        </form>
        <div id="hospital-results" aria-live="polite" className="flex flex-col gap-2">
          {searched && hospitals.length === 0 && <p className="status-in">No hospital by that name or city.</p>}
          {hospitals.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {hospitals.map((h) => (
                <li key={h.ccn} className="status-in">
                  <form action={pick}>
                    <input type="hidden" name="ccn" value={h.ccn} />
                    <SubmitButton className={ROW}>
                      <span className="font-medium">{h.name}</span>
                      <span className="text-sm text-muted">
                        {h.city}, {h.state}
                      </span>
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ActionBar>
        <TalkToPerson />
      </ActionBar>
    </>
  );
}
