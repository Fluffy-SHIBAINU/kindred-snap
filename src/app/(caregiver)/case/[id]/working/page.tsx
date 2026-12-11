import { connection } from "next/server";
import type { ReactNode } from "react";
import { ActionBar } from "@/components/snap/ActionBar";
import { Clipping } from "@/components/snap/Clipping";
import { DueAlert } from "@/components/snap/DueAlert";
import { CameraIcon } from "@/components/snap/icons";
import { Poller } from "@/components/snap/Poller";
import { ReadingMarks } from "@/components/snap/ReadingMarks";
import { PRIMARY_CLASS, PrimaryAction } from "@/components/snap/PrimaryAction";
import { StepRow } from "@/components/snap/StepRow";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { UploadForm } from "@/components/snap/UploadForm";
import { formatUsd } from "@/lib/money";
import { workingScreen } from "@/lib/server/screens";
import { addNoticeAndResume, retryMedicare } from "./actions";
import { CaseView } from "@/components/snap/CaseTile";

/** A notice photo resumes the investigation inside the request. */
export const maxDuration = 60;
/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Mock M03 with the E02 / E04 / E05 variants by state. No primary button while the app works on its own. */
export default async function WorkingPage({ params, searchParams }: Props) {
  const { id } = await params;
  await connection(); // the due-date and demo-clock reads below are request-time values
  const w = await workingScreen(id, await searchParams);
  const { steps, current, error } = w;
  const feed = (
    <ol aria-label="Five steps" className="flex flex-col gap-2">
      {steps.map((s) => <StepRow key={s.key} step={s} />)}
    </ol>
  );
  const notice = error && (
    <p role="status" className="rounded-card bg-paper-3 px-4 py-3 text-sm">
      {error}
    </p>
  );

  let body: ReactNode;
  if (w.variant === "needs_notice") body = <NeedsNotice w={w} feed={feed} notice={notice} />;
  else if (w.variant === "connector_unavailable") body = <ConnectorUnavailable w={w} feed={feed} notice={notice} />;
  else if (w.variant === "needs_review") body = <NeedsReview w={w} />;
  else {
    body = (
      <>
        <CaseView id={id} className="flex flex-col gap-4 px-6 pb-4">
          <h1>We&rsquo;re On It</h1>
          <p>Nothing for you to do yet. This page updates on its own.</p>
          {w.readingBill ? <ReadingMarks /> : null}
          {current && <p role="status" className="sr-only">{current.title}. {current.summary}</p>}
          {w.due && (
            <DueAlert note={`${w.due.daysLeftText}. Saved as ${w.code}.`}>
              <span className="font-mono">{formatUsd(w.due.balanceCents)}</span> due {w.due.dueShort}
            </DueAlert>
          )}
          {feed}
          <TalkToPerson code={w.code} />
        </CaseView>
        {w.resultHref && (
          <ActionBar>
            <TextAction href={w.resultHref}>Preview the result</TextAction>
          </ActionBar>
        )}
      </>
    );
  }

  return (
    <>
      <Poller next={w.next} poll={w.poll} />
      {body}
    </>
  );
}

/** "Bill: $466.00 due Nov 30 · 21 days left" (mocks E02 and E05). */
function BillLine({ w }: { w: Working }) {
  if (!w.due) return null;
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span>
        Bill: <strong className="font-mono">{formatUsd(w.due.balanceCents)}</strong> due {w.due.dueShort}
      </span>
      <span className="text-sm text-muted">{w.due.daysLeftText}</span>
    </p>
  );
}

type Working = Awaited<ReturnType<typeof workingScreen>>;
type VariantProps = { w: Working; feed: ReactNode; notice: ReactNode };

/** Mock E02: Medicare has no notice for this visit, so nothing is judged until one arrives. */
function NeedsNotice({ w, feed, notice }: VariantProps) {
  return (
    <>
      <CaseView id={w.id} className="flex flex-col gap-4 px-6 pb-4">
        <BillLine w={w} />
        <h1>To Check It, We Need Medicare&rsquo;s Notice.</h1>
        {notice}
        {feed}
        <p>
          Until we have it, we won&rsquo;t say whether {w.balanceCents != null && <span className="font-mono">{formatUsd(w.balanceCents)}</span>} is right. The notice comes
          by mail or from Medicare.gov.
        </p>
        <TalkToPerson code={w.code} />
      </CaseView>
      <ActionBar>
        <UploadForm action={addNoticeAndResume} capture hidden={{ caseId: w.id }} className={PRIMARY_CLASS} pendingText="Reading the notice and continuing…">
          <CameraIcon />
          Photo of the notice
        </UploadForm>
        <form action={retryMedicare}>
          <input type="hidden" name="caseId" value={w.id} />
          <TextAction type="submit">Connect Medicare</TextAction>
        </form>
      </ActionBar>
    </>
  );
}

/** Mock E05: the synthetic connector is down; the paper notice continues the case now, or the caregiver waits. */
function ConnectorUnavailable({ w, feed, notice }: VariantProps) {
  return (
    <>
      <CaseView id={w.id} className="flex flex-col gap-4 px-6 pb-4">
        <BillLine w={w} />
        <h1>Medicare Isn&rsquo;t Responding Right Now.</h1>
        {notice}
        <div role="status" className="flex flex-col gap-1 rounded-card bg-paper-3 px-4 py-3">
          <strong>Step 2, Medicare&rsquo;s notice: not available</strong>
          <p className="text-sm text-muted">We try again when you ask.</p>
        </div>
        {feed}
        <p>
          This is on Medicare&rsquo;s side, not yours. Your progress is saved and the case picks up here. If you have the paper notice for this visit, take a photo
          and we continue now.
        </p>
        <p className="text-sm text-muted">Nothing has been sent. Nothing leaves without your OK.</p>
        <TalkToPerson code={w.code} />
      </CaseView>
      <ActionBar>
        <UploadForm action={addNoticeAndResume} capture hidden={{ caseId: w.id }} className={PRIMARY_CLASS} pendingText="Reading the notice and continuing…">
          <CameraIcon />
          Photo of the paper notice
        </UploadForm>
        <form action={retryMedicare}>
          <input type="hidden" name="caseId" value={w.id} />
          <TextAction type="submit">Wait and try later</TextAction>
        </form>
      </ActionBar>
    </>
  );
}

/** Mock E04: a finding needs a billing specialist; the evidence is shown, nothing is asked of the hospital. */
function NeedsReview({ w }: { w: Working }) {
  return (
    <>
      <CaseView id={w.id} className="flex flex-col gap-4 px-6 pb-4">
        <h1>A Billing Specialist Is Checking This Bill.</h1>
        <p role="status">Waiting for a billing specialist</p>
        {w.review.map((f) => (
          <div key={f.id} className="flex flex-col gap-3">
            <p>{f.explanation}</p>
            {f.evidence.map((e, i) => (
              <Clipping key={i} line={e.quote} source={e.source} />
            ))}
          </div>
        ))}
        <p>This can be correct. A billing specialist will look before we ask {w.hospitalName} anything.</p>
        <p className="text-sm text-muted">Nothing has been sent. We&rsquo;ll tell you what they find, usually within 2 business days.</p>
        <TalkToPerson code={w.code} />
      </CaseView>
      <ActionBar>
        <PrimaryAction href={w.caseHref}>Find your case</PrimaryAction>
      </ActionBar>
    </>
  );
}
