"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { runPrivate } from "@/app/(caregiver)/private/actions";
import { ActionBar } from "@/components/snap/ActionBar";
import { CameraIcon, CheckCircleIcon, ClockIcon, InfoIcon } from "@/components/snap/icons";
import { CornerMarks, PHOTO_FRAME } from "@/components/snap/SnapMark";
import { FlowRow } from "@/components/snap/FlowSteps";
import { PRIMARY_CLASS } from "@/components/snap/PrimaryAction";
import { ReadingMarks } from "@/components/snap/ReadingMarks";
import { StepRow } from "@/components/snap/StepRow";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { PENDING_LABEL } from "@/components/snap/classes";
import { SECONDARY_CLASS } from "@/components/snap/UploadForm";
import { billIsBeingRead, flowStep, waitingStep } from "@/lib/motion";
import { ACTIONS, BODY, H1, HELD, REFUSED, SCREEN, STEP_SUMMARIES, STEP_TITLES, STOP, fill, promisesFor } from "@/lib/private/copy";
import { prepare, toForm, type Held } from "@/lib/private/hygiene";
import type { ReaderTerms } from "@/lib/private/readerTerms";
import { IDLE_MS, forget, loadResult, saveResult } from "@/lib/private/session";
import type { PrivateOutcome, PrivateResult } from "@/lib/private/types";
import { STEP_KEYS, SUFFIX } from "@/lib/progress";
import type { Step } from "@/lib/types";
import { Disclosure } from "./Disclosure";
import { Erase, PrivateLetters } from "./PrivateLetters";
import { PrivateResultView } from "./PrivateResultView";

type Props = { reader: "fixture" | "stub" | "gemini"; demoHashes: Record<string, string>; demoSet: string[]; terms: ReaderTerms };
type Screen = "drop" | "working" | "result" | "letters";
/** Which control started the check. The pending face is drawn inside that control only. */
type Arm = "camera" | "library" | "demo" | "frame" | "more";
/** The box above the drop screen: why the check stopped, or that it was erased. */
type Notice = { erased?: boolean; lines: string[] };

const NOTHING: Held = { pages: [], demoIds: [] };

/** Italic tail, only when the source string still ends with it. The words stay the copy's. */
function emTail(full: string, tail: string): ReactNode {
  if (!full.endsWith(tail)) return full;
  return <>{full.slice(0, -tail.length)}<em>{tail}</em></>;
}
// how long the finished rows stay readable before the result takes their place
const DWELL_MS = 1500;
// how often a use of the page refreshes the tab's saved stamp
const STAMP_MS = 60_000;
// reading with a screen reader, a wheel or a switch fires no pointer or key event: a click and a move of focus count as use too
const USES = ["pointerdown", "keydown", "click", "focusin"] as const;
// at twice the text size, or with the phone on its side, a bar that sticks would cover the page: there it scrolls with it
const SHORT = "[@media(max-height:500px)]:[&_[data-action-bar]]:static";
const FOCUS = " cursor-pointer has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus";
// while a pick is being prepared the control waits, and looks as a disabled button does
const WAITING = " has-[:disabled]:cursor-default has-[:disabled]:opacity-60";

/** Marks beside the status line, stacked in the same grid cell as the control so the control's box does not change. */
function PendingFace({ text }: { text: string }) {
  return (
    <span className="pointer-events-none col-start-1 row-start-1 flex items-center justify-center gap-2 overflow-hidden px-5 text-ink">
      <ReadingMarks beside />
      <p data-reading className="min-w-0 text-[length:var(--text-md)] leading-[1.55]">{text}</p>
    </span>
  );
}

/** A file input whose label is the visible control, as in Snap's UploadForm but with no form: the files go straight to `onFiles`.
 * The label is not positioned, so the file input keeps the bar as its box. Pending paints in the grid cell beside it. */
function FilePick({ onFiles, camera, disabled, pending, className, children }: { onFiles: (files: File[]) => void; camera?: boolean; disabled: boolean; pending: boolean; className: string; children: ReactNode }) {
  return (
    <span className="grid w-full">
      <label className={className + " col-start-1 row-start-1" + FOCUS + (pending ? "" : WAITING)}>
        <input
          type="file"
          className="sr-only"
          disabled={disabled}
          accept={camera ? "image/*" : "image/*,application/pdf"}
          capture={camera ? "environment" : undefined}
          multiple={!camera}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            // so the same file can be picked again
            e.target.value = "";
            onFiles(files);
          }}
        />
        <span className={pending ? "contents " + PENDING_LABEL : "contents"}>{children}</span>
      </label>
      {pending ? <PendingFace text={STEP_SUMMARIES.reading} /> : null}
    </span>
  );
}

/**
 * Private mode's four screens (mocks PM1a to PM5; docs/features/snap-incognito.md §2) as step state: nothing is in the
 * URL. The pages a user drops are held in a ref, never in storage, and every new file runs the one request again with
 * all of them. The only inputs are file inputs, and there is no form. Nothing here logs.
 */
export function PrivateFlow({ reader, demoHashes, demoSet, terms }: Props) {
  const [screen, setScreen] = useState<Screen>("drop");
  const [result, setResult] = useState<PrivateResult | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [heldCount, setHeldCount] = useState(0);
  // from a pick until its files are prepared on the phone: drawing a PDF's pages takes a moment, and a second pick in
  // that time would replace the first without a word
  const [preparing, setPreparing] = useState(false);
  const [armed, setArmed] = useState<Arm | null>(null);
  const [, startTransition] = useTransition();
  const held = useRef<Held>(NOTHING);
  // a check that was erased or timed out while its request ran is dropped when it answers
  const run = useRef(0);
  const copied = useRef(false);
  const mounted = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  /** Forgets the check on this phone: the tab's storage, the held pages and what is on screen. */
  const reset = useCallback((to: Notice | null) => {
    run.current++;
    forget();
    held.current = NOTHING;
    setHeldCount(0);
    setPreparing(false);
    setArmed(null);
    setResult(null);
    setNotice(to);
    setScreen("drop");
  }, []);

  // 30 minutes without use erases the check, and the first screen says so
  const kept = result !== null || heldCount > 0;
  useEffect(() => {
    if (!kept) return;
    const expire = () => reset({ erased: true, lines: promisesFor("erased", reader, terms) });
    let last = Date.now();
    let stamped = last;
    let timer = setTimeout(expire, IDLE_MS);
    const used = () => {
      last = Date.now();
      clearTimeout(timer);
      timer = setTimeout(expire, IDLE_MS);
      // the tab's copy counts its idle time from the last use too, so a reload inside the 30 minutes keeps the result
      if (last - stamped >= STAMP_MS) {
        stamped = last;
        loadResult(last);
      }
    };
    const seen = () => {
      // a phone can unload a tab it put away: the stamp it finds on the way back is the last use
      if (document.visibilityState === "hidden") loadResult(last);
      // a sleeping phone holds its timers back, so the clock is read again when the tab is back in view
      else if (Date.now() - last >= IDLE_MS) expire();
    };
    for (const event of USES) window.addEventListener(event, used);
    // the scroller is `main`, and a scroll does not bubble
    document.addEventListener("scroll", used, { capture: true, passive: true });
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearTimeout(timer);
      for (const event of USES) window.removeEventListener(event, used);
      document.removeEventListener("scroll", used, { capture: true });
      document.removeEventListener("visibilitychange", seen);
    };
  }, [kept, reset, reader, terms]);

  // a file let go beside the guide box must not open in the tab and unload the check
  useEffect(() => {
    const stay = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stay);
    window.addEventListener("drop", stay);
    return () => {
      window.removeEventListener("dragover", stay);
      window.removeEventListener("drop", stay);
    };
  }, []);

  // the finished rows stay readable for a moment, then the screen moves on by itself
  useEffect(() => {
    if (screen !== "working" || !result) return;
    const timer = setTimeout(() => setScreen("result"), DWELL_MS);
    return () => clearTimeout(timer);
  }, [screen, result]);

  // A drop paints its status inside the guide, which sits low on the page. Bring that line above the bar.
  // A pick in the bar is already on screen; moving it would pull the pressed control out from under the finger.
  useEffect(() => {
    if (!preparing) return;
    const frame = requestAnimationFrame(() => {
      const main = root.current?.closest<HTMLElement>("main");
      if (!main || !root.current) return;
      const status = [...root.current.querySelectorAll<HTMLElement>("[data-reading]")].find((el) => !el.closest("[data-action-bar]"));
      if (!status) return;
      const bar = [...main.querySelectorAll<HTMLElement>("[data-action-bar]")].find((node) => node.getBoundingClientRect().height > 20);
      if (!bar) return;
      const st = status.getBoundingClientRect();
      const barTop = bar.getBoundingClientRect().top;
      const mainTop = main.getBoundingClientRect().top;
      const pad = 8;
      if (st.bottom <= barTop - pad && st.top >= mainTop - 0.5) return;
      const room = barTop - pad - mainTop;
      const delta = st.height <= room ? st.bottom - (barTop - pad) : st.top - mainTop;
      main.scrollTop += delta;
    });
    return () => cancelAnimationFrame(frame);
  }, [preparing, armed]);

  // each new screen starts at its heading. A notice comes first: it sits above the heading, and a box that arrives
  // already filled is not announced, so focus goes to it and reading runs on into the heading.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    root.current?.closest("main")?.scrollTo(0, 0);
    root.current?.querySelector<HTMLElement>("[data-notice], h1")?.focus();
  }, [screen, notice]);

  // a reload keeps the result (the pages are gone). Declared after the focus effect on purpose: the screen it restores
  // is part of the page's load, not a step, so focus stays where the browser put it and no heading is ringed on a phone.
  useEffect(() => {
    const saved = loadResult();
    if (saved) {
      mounted.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the tab's storage can only be read after hydration, once
      setResult(saved);
      setScreen("result");
    }
    // a check that answers after the page was left saves nothing
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: the cleanup bumps whatever it holds by then
      run.current++;
    };
  }, []);

  /** Back to the drop screen with the reason. The held pages stay for the next file unless the reason says otherwise. */
  function stop(lines: string[], clear = false) {
    if (clear) {
      held.current = NOTHING;
      setHeldCount(0);
    }
    setNotice({ lines });
    setScreen("drop");
  }

  /** One check: the files are prepared on the phone, and once the pick is accepted the working rows show and the single request follows. */
  function check(which: Arm, pick: () => Promise<Awaited<ReturnType<typeof prepare>>>) {
    const id = ++run.current;
    setArmed(which);
    setPreparing(true);
    startTransition(async () => {
      const prepared = await pick();
      if (id !== run.current) return;
      // a newer check owns `armed`; only this one clears it
      setPreparing(false);
      setArmed(null);
      // refused on the phone: nothing was sent and the held pages are as they were, so the screen stays, a result included, with the reason above it
      if ("refused" in prepared) return setNotice({ lines: [REFUSED[prepared.refused]] });
      held.current = prepared.held;
      setHeldCount(prepared.held.pages.length + prepared.held.demoIds.length);
      // the pages changed, so a result already in this tab no longer answers them
      forget();
      setResult(null);
      setNotice(null);
      setScreen("working");
      let outcome: PrivateOutcome;
      try {
        outcome = await runPrivate(toForm(prepared.held));
      } catch {
        outcome = { status: "failed" };
      }
      if (id !== run.current) return;
      if (outcome.status === "ok") {
        saveResult(outcome.result);
        setResult(outcome.result);
      } else if (outcome.status === "failed") stop(promisesFor("failed", reader, terms));
      else if (outcome.reason === "demo_only") stop([REFUSED.demo_only]);
      else stop([STOP[outcome.reason], ...promisesFor("stop", reader, terms)], outcome.reason === "two_bills");
    });
  }

  const onFiles = (which: Arm) => (files: File[]) => {
    if (files.length && !preparing) check(which, () => prepare(files, held.current, { reader, demoHashes }));
  };
  const erase = (
    <Erase
      onErase={() => {
        if (copied.current) void navigator.clipboard?.writeText("").catch(() => {});
        copied.current = false;
        reset({ erased: true, lines: promisesFor("erased", reader, terms) });
      }}
    />
  );

  const demo = reader === "fixture";
  const reading = billIsBeingRead({ kind: "private", preparing, screen, resultReady: result != null });
  const body = promisesFor("body", reader, terms);
  const rows: Step[] = result?.steps ?? STEP_KEYS.map((key, i) => ({ key, title: STEP_TITLES[i], status: i ? "waiting" : "active", summary: i ? "" : STEP_SUMMARIES.reading }));
  // why the check stopped, or that it was erased: above the drop screen's heading, or above a result that a refused file left standing.
  // While a pick is prepared, that line is inside the pressed control, so this box stays put and the page does not jump.
  const heldLine = heldCount > 0 ? (heldCount === 1 ? HELD.one : fill(HELD.many, { n: heldCount })) : "";
  // One region for the whole drop and result screens, present before a read starts. It says the pending line, else the notice.
  const liveWords = preparing ? STEP_SUMMARIES.reading : notice ? [...notice.lines, heldLine].filter(Boolean).join(" ") : "";
  const box = notice && (
    <div tabIndex={-1} data-notice className="flex flex-col gap-2">
      <div className="flex items-start gap-3 rounded-card border-2 border-ink bg-glass px-4 py-3.5">
        <span className="shrink-0">{notice.erased ? <CheckCircleIcon size={24} /> : <InfoIcon size={24} />}</span>
        <div className="flex min-w-0 flex-col gap-1">
          {notice.lines.map((sentence, i) => (
            <p key={sentence} className={i || notice.erased ? undefined : "font-bold"}>
              {sentence}
            </p>
          ))}
        </div>
      </div>
      {heldCount > 0 && <p className="text-sm text-muted">{heldCount === 1 ? HELD.one : fill(HELD.many, { n: heldCount })}</p>}
    </div>
  );

  return (
    <div ref={root} className={"contents " + SHORT}>
      {(screen === "drop" || screen === "result") && (
        <p role="status" aria-live="polite" className="sr-only">{liveWords}</p>
      )}
      {screen === "drop" && (
        <>
          <div className="flex flex-col gap-3 px-6 pb-4">
            <FlowRow step={flowStep("upload")} />
            <noscript>
              <p>{SCREEN.noScript}</p>
            </noscript>
            {box}
            {/* a box with no held-pages line under it keeps the mock's distance from the heading (PM5) */}
            <h1 tabIndex={-1} className={notice && !heldCount ? "mt-2" : undefined}>{emTail(H1.drop, "and What Came With It")}</h1>
            <p>{BODY.drop}</p>
            {demo && (
              <div className="flex items-start gap-3 rounded-card bg-paper-2 px-4 py-3.5">
                <span className="shrink-0">
                  <InfoIcon size={24} />
                </span>
                <p>{body[0]}</p>
              </div>
            )}
            <div
              role="img"
              aria-label={SCREEN.guideLabel}
              className={PHOTO_FRAME}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                onFiles("frame")(Array.from(e.dataTransfer.files));
              }}
            >
              <CornerMarks />
              <span className={preparing && armed === "frame" ? "contents " + PENDING_LABEL : "contents"}>
                <CameraIcon size={40} />
                <p className="text-sm text-muted">{SCREEN.guide}</p>
              </span>
              {preparing && armed === "frame" ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 px-6 text-ink">
                  <ReadingMarks beside />
                  <p data-reading className="min-w-0 text-[length:var(--text-md)] leading-[1.55]">{STEP_SUMMARIES.reading}</p>
                </span>
              ) : null}
            </div>
            {demo ? (
              <div className="flex flex-col gap-2 text-sm">
                <p className="text-muted">{BODY.whenLive}</p>
                {body.slice(1).map((sentence) => (
                  <p key={sentence}>{sentence}</p>
                ))}
              </div>
            ) : (
              body.map((sentence) => <p key={sentence}>{sentence}</p>)
            )}
            <Disclosure summary={BODY.detailsSummary}>
              {promisesFor("details", reader, terms).map((sentence) => (
                <p key={sentence}>{sentence}</p>
              ))}
            </Disclosure>
          </div>
          <ActionBar>
            <FilePick camera onFiles={onFiles("camera")} disabled={preparing} pending={preparing && armed === "camera"} className={PRIMARY_CLASS}>
              <CameraIcon />
              {ACTIONS.takePhoto}
            </FilePick>
            <FilePick onFiles={onFiles("library")} disabled={preparing} pending={preparing && armed === "library"} className={SECONDARY_CLASS}>
              {ACTIONS.pick}
            </FilePick>
            {demo && (
              <span className="grid w-full">
                <button
                  type="button"
                  className={SECONDARY_CLASS + " col-start-1 row-start-1" + (preparing && armed === "demo" ? " disabled:opacity-100" : "")}
                  disabled={preparing}
                  onClick={() => check("demo", async () => ({ held: { pages: [], demoIds: [...demoSet] } }))}
                >
                  <span className={preparing && armed === "demo" ? PENDING_LABEL : undefined}>{ACTIONS.demoFiles}</span>
                </button>
                {preparing && armed === "demo" ? <PendingFace text={STEP_SUMMARIES.reading} /> : null}
              </span>
            )}
          </ActionBar>
        </>
      )}

      {screen === "working" && (
        <div className="flex min-h-full flex-col">
          <div className="flex flex-col gap-4 px-6 pb-4">
            <div className="relative">
              <FlowRow step={waitingStep(result != null)} />
              {reading ? (
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center text-ink">
                  <ReadingMarks beside />
                </div>
              ) : null}
            </div>
            <h1 tabIndex={-1}>{H1.working}</h1>
            <p>{BODY.working}</p>
            {/* the list is the live region: a second copy of a row's words would be read twice */}
            <ol aria-label={SCREEN.stepsLabel} aria-live="polite" className="flex flex-col gap-2">
              {rows.map((s) => (
                <StepRow key={s.key} step={{ ...s, title: s.title + SUFFIX[s.status] }} waitingIcon={<ClockIcon />} strong />
              ))}
            </ol>
          </div>
          {reader !== "gemini" && (
            <ActionBar>
              <TalkToPerson />
            </ActionBar>
          )}
        </div>
      )}

      {screen === "result" && result && (
        <PrivateResultView
          result={result}
          reader={reader}
          notice={box}
          onLetters={() => setScreen("letters")}
          erase={erase}
          more={(className) =>
            heldCount > 0 ? (
              <FilePick onFiles={onFiles("more")} disabled={preparing} pending={preparing && armed === "more"} className={className}>
                {ACTIONS.addFile}
              </FilePick>
            ) : (
              // starting over leaves nothing of the old check in this tab: the drop screen has no way back to it and no erase
              <button type="button" className={className} onClick={() => reset(null)}>
                {ACTIONS.startOver}
              </button>
            )
          }
        />
      )}

      {screen === "letters" && result && (
        <PrivateLetters
          result={result}
          erase={erase}
          onCopied={() => {
            copied.current = true;
          }}
        />
      )}
    </div>
  );
}
