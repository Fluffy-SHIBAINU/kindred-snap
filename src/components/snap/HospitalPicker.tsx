"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readBillPhotoAction, startScanAction } from "@/app/(caregiver)/scan/actions";
import { PHOTO_ERRORS, PHOTO_TEXT } from "@/lib/billPhotoText";
import type { Hospital } from "@/lib/hospitals";
import type { PhotoRead } from "@/lib/server/billPhoto";
import { shrinkPhoto } from "@/lib/shrinkPhoto";
import { pickerRefusal } from "@/lib/fastScan/lines";
import { ActionBar } from "./ActionBar";
import { PhotoConfirm, PhotoConsent, PhotoReading } from "./BillPhotoSteps";
import { SECONDARY_CLASS } from "./classes";
import { FastScanAnswer } from "./FastScanAnswer";
import { INPUT_CLASS } from "./Field";
import { FlowRow } from "./FlowSteps";
import { PRIMARY_CLASS } from "./PrimaryAction";
import { SubmitButton } from "./SubmitButton";
import { TalkToPerson } from "./TalkToPerson";
import { TEXT_CLASS } from "./TextAction";

type Props = { query: string; hospitals: Hospital[]; fromBill: boolean; billPhoto?: boolean };
type Refusal = { hospitalName: string; answer: Parameters<typeof pickerRefusal>[0] | null; ccn: string };
/** The photo being used: the shrunk JPEG, kept in memory only, and what was read from it. */
type Photo = { blob: Blob; read: PhotoRead };
type PhotoStep = "list" | "consent" | "reading" | "confirm";

/** Typing waits this long before the list is asked for again. */
const SEARCH_MS = 250;

const ROW =
  "motion-lift flex min-h-16 w-full flex-col items-start justify-center gap-0.5 rounded-card border border-rule bg-glass px-5 py-3 text-left shadow-card backdrop-blur-[10px] " +
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * Mock 2, the hospital picker: search by name or city, then a hospital. A usable one starts the case and goes to its
 * questions (startScanAction redirects). One Snap may not answer from is refused here, before any question or case (plan
 * §1.3): 6f takes the list's place, with focus on its title. The list follows the typing (the page's `q`), and without
 * JavaScript the search is a plain GET form. With `billPhoto` (BILL_PHOTO), a photo of the bill is offered beside the
 * list: consent, the read, then the check of what was read (BillPhotoSteps). With no single match the list opens with the
 * printed name and a pick goes to the check. Only "Continue" there sends the photo again with the confirmed values.
 */
export function HospitalPicker({ query, hospitals, fromBill, billPhoto = false }: Props) {
  const router = useRouter();
  const [text, setText] = useState(query);
  const [, startSearch] = useTransition();
  const [refusal, pick] = useActionState(async (_: Refusal | null, form: FormData): Promise<Refusal | null> => {
    const r = await startScanAction(form);
    return r && "answer" in r && r.hospitalName ? { hospitalName: r.hospitalName, answer: r.answer ?? null, ccn: String(form.get("ccn")) } : null;
  }, null);
  // "Pick another hospital" sets aside the refusal on screen; a new pick brings a new one
  const [dismissed, setDismissed] = useState<Refusal | null>(null);
  const [step, setStep] = useState<PhotoStep>("list");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [chosen, setChosen] = useState<Hospital | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [photoLine, setPhotoLine] = useState<string | null>(null);
  const [photoRefusal, setPhotoRefusal] = useState<Refusal | null>(null);
  const [starting, startPhoto] = useTransition();
  const shown = photoRefusal ?? (refusal && refusal !== dismissed ? refusal : null);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // which read is current: leaving for the list makes an answer still on its way stale
  const readTurn = useRef(0);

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
    setPhotoRefusal(null);
    if (photo) setStep("list");
    requestAnimationFrame(() => search.current?.focus());
  };

  /** Back to the list alone: the photo and what was read are dropped (nothing of them was stored). */
  const listOnly = () => {
    readTurn.current++;
    setPhoto(null);
    setChosen(null);
    setStep("list");
    requestAnimationFrame(() => search.current?.focus());
  };

  const readFile = async (file: File) => {
    setPhotoLine(null);
    setStep("reading");
    const turn = ++readTurn.current;
    const blob = await shrinkPhoto(file);
    if (turn !== readTurn.current) return;
    if (!blob) {
      setPhotoLine(PHOTO_ERRORS.open!);
      listOnly();
      return;
    }
    const form = new FormData();
    form.append("consent", "yes");
    form.append("photo", blob, "photo.jpg");
    let r: Awaited<ReturnType<typeof readBillPhotoAction>>;
    try {
      r = await readBillPhotoAction(form);
    } catch {
      r = { error: "failed" };
    }
    // the person went back to the list while it read: the late answer changes nothing
    if (turn !== readTurn.current) return;
    if ("error" in r) {
      setPhotoLine(PHOTO_ERRORS[r.error] ?? PHOTO_ERRORS.failed!);
      listOnly();
      return;
    }
    setPhoto({ blob, read: r });
    setAmount(r.amount);
    setDate(r.statementDate ?? "");
    if (r.match) {
      setChosen(r.match);
      setStep("confirm");
    } else {
      setChosen(null);
      setStep("list");
      setText(r.query);
    }
  };

  const confirm = () => {
    if (!photo || !chosen) return;
    setPhotoLine(null);
    const form = new FormData();
    form.append("ccn", chosen.ccn);
    form.append("consent", "yes");
    form.append("amount", amount.trim());
    form.append("statementDate", date.trim());
    form.append("photo", photo.blob, "photo.jpg");
    startPhoto(async () => {
      let r: Awaited<ReturnType<typeof startScanAction>>;
      try {
        r = await startScanAction(form);
      } catch (e) {
        // a redirect (the case started) is Next's own navigation; anything else failed
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setPhotoLine(PHOTO_ERRORS.failed!);
        return;
      }
      if (r && "error" in r && r.error) setPhotoLine(PHOTO_ERRORS[r.error] ?? PHOTO_ERRORS.failed!);
      else if (r && "answer" in r && r.hospitalName) setPhotoRefusal({ hospitalName: r.hospitalName, answer: r.answer ?? null, ccn: chosen.ccn });
    });
  };

  if (!shown && step === "consent") return <PhotoConsent onFile={readFile} onList={listOnly} />;
  if (!shown && step === "reading") return <PhotoReading onList={listOnly} />;
  if (!shown && step === "confirm" && photo && chosen)
    return (
      <PhotoConfirm
        hospital={chosen}
        amount={amount}
        date={date}
        error={photoLine}
        pending={starting}
        onAmount={setAmount}
        onDate={setDate}
        onSubmit={confirm}
        onOther={() => {
          setStep("list");
          if (!text) setText(photo.read.query || chosen.name);
        }}
      />
    );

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
              {photoRefusal ? (
                <button type="button" className={PRIMARY_CLASS} onClick={() => { setPhotoRefusal(null); confirm(); }}>
                  Try again
                </button>
              ) : (
                <form action={pick}>
                  <input type="hidden" name="ccn" value={shown.ccn} />
                  <SubmitButton className={PRIMARY_CLASS}>Try again</SubmitButton>
                </form>
              )}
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
        {photo && <p className="text-lg">{photo.read.query ? PHOTO_TEXT.pickPrinted : PHOTO_TEXT.pickPlain}</p>}
        {photoLine && (
          <p role="alert" className="status-in font-medium text-accent-deep">
            {photoLine}
          </p>
        )}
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
                  {photo ? (
                    // with a photo, a pick goes to the check of what was read; nothing starts yet
                    <button type="button" className={ROW} onClick={() => { setChosen(h); setStep("confirm"); }}>
                      <span className="font-medium">{h.name}</span>
                      <span className="text-sm text-muted">
                        {h.city}, {h.state}
                      </span>
                    </button>
                  ) : (
                    <form action={pick}>
                      <input type="hidden" name="ccn" value={h.ccn} />
                      <SubmitButton className={ROW}>
                        <span className="font-medium">{h.name}</span>
                        <span className="text-sm text-muted">
                          {h.city}, {h.state}
                        </span>
                      </SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ActionBar>
        {billPhoto && !photo && (
          <>
            <p className="text-center">{PHOTO_TEXT.offer}</p>
            <button type="button" className={SECONDARY_CLASS} onClick={() => { setPhotoLine(null); setStep("consent"); }}>
              {PHOTO_TEXT.offerButton}
            </button>
          </>
        )}
        {photo && (
          <button type="button" className={TEXT_CLASS} onClick={listOnly}>
            {PHOTO_TEXT.useList}
          </button>
        )}
        <TalkToPerson />
      </ActionBar>
    </>
  );
}
