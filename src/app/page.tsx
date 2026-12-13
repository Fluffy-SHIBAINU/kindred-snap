import type { Metadata } from "next";
import { Account, AccountIcon } from "@/components/snap/Account";
import { SiteFooter } from "@/components/snap/SiteFooter";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { CameraIcon } from "@/components/snap/icons";
import { Clipping } from "@/components/snap/Clipping";
import { MoneyBlock } from "@/components/snap/MoneyBlock";
import { HomeGround } from "@/components/landing/HomeGround";
import ResultPreview, { demoResult, short } from "@/components/landing/ResultPreview";
import WindowDust from "@/components/landing/WindowDust";
import { formatUsd } from "@/lib/money";
import { lineMarks } from "@/lib/motion";
import { FIGURE_CLASS } from "@/components/snap/figure";
import { SnapMark } from "@/components/snap/SnapMark";
import { fastScanPagesOn } from "@/lib/server/scan";

export const metadata: Metadata = { title: "Kindred Snap" };

const focus = "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus";
const btnShape = "motion-lift inline-flex min-h-14 items-center justify-center rounded-pill px-5 font-semibold no-underline";
const btn = `${btnShape} ${focus}`;
const primary = `${btn} bg-[linear-gradient(180deg,var(--color-gold-hi),var(--color-gold-lo))] text-on-gold shadow-lift`;
const secondary = `${btn} border border-transparent bg-line-fill text-ink shadow-secondary`;
const download = `inline-flex min-h-11 w-full items-center text-base font-semibold text-gold underline decoration-1 underline-offset-[0.16em] sm:w-auto ${focus}`;
const wrap = "mx-auto w-full max-w-[1280px] px-4 sm:px-8";
const figure = `${FIGURE_CLASS} text-gold`;

export default function Landing() {
  const r = demoResult();
  const lineAmount = formatUsd(r.billLine.chargeCents);
  const flagMarks = lineMarks(true, r.policyMatched);

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-paper text-ink">
      <HomeGround />
      <a href="#main" className={`sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-input focus:bg-ink focus:px-4 focus:py-3 focus:font-medium focus:text-paper ${focus}`}>
        Skip to content
      </a>

      <main id="main" className="relative z-10 flex flex-col">
        <div className={`${wrap} flex items-center justify-between gap-3 pt-5`}>
          <SnapMark />
          <span className="inline-flex items-center gap-3">
            <Account />
            <AccountIcon />
          </span>
        </div>
        <section aria-labelledby="hero-h" className="relative flex items-center overflow-hidden">
          <WindowDust />
          <div className={`${wrap} relative grid items-center gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_390px] lg:py-12`}>
            <div className="enter-once flex min-w-0 flex-col gap-5">
              <DemoNotice>{PREVIEW_SENTENCE}</DemoNotice>
              <h1 id="hero-h" className="max-w-[15ch] text-3xl leading-[1.15] tracking-[-0.02em] lg:text-display">
                Hospital Bills, Handled for <em>Your Parent.</em>
              </h1>
              <p className="max-w-[36ch] text-lg">Photograph the bill and Medicare notice; it finds the gap and drafts the letter.</p>
              <p className="max-w-[48ch] text-ink-2">
                Every finding shows the bill line it rests on, and the hospital&apos;s own assistance policy is quoted, not summarised.
              </p>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                {/* Fast Scan on: the primary action leads to the hospital picker (W28); off, Home is as it was */}
                {fastScanPagesOn() ? (
                  <a href="/scan" className={`${primary} w-full sm:w-auto`}>
                    Check a hospital bill
                  </a>
                ) : (
                  <a href="/snap" className={`${primary} w-full gap-2 sm:w-auto`}>
                    <CameraIcon size={22} />
                    Snap a bill
                  </a>
                )}
                <a href="/sample" rel="nofollow" className={`${secondary} w-full sm:w-auto`}>See a case</a>
                <a href="/practice-bill" download className={download}>Download a practice bill</a>
              </div>
              </div>
            <div className="w-full max-w-[390px] justify-self-center overflow-hidden rounded-card border border-rule bg-glass shadow-card-lg backdrop-blur-[10px] lg:justify-self-end">
              <ResultPreview />
            </div>
          </div>
        </section>

        <section aria-labelledby="how-h" className="py-24">
          <div className={`${wrap} flex flex-col gap-4`}>
            <h2 id="how-h" className="text-3xl">How a Case Moves</h2>
            <div className="mt-8 grid gap-4 lg:grid-cols-3">
              <div className="flex min-w-0 flex-col gap-4 rounded-card border border-rule bg-glass p-6 shadow-card-lg backdrop-blur-[10px]">
                <h3>Read It</h3>
                <p className="max-w-[40ch]">Snap reads every line of the hospital bill and keeps the exact text it rests on.</p>
                <Clipping
                  tone="flag"
                  pulse={flagMarks.pulse}
                  connect={flagMarks.connect}
                  line={`${r.billLine.n} ${r.billLine.code} ${r.billLine.description}`}
                  amount={lineAmount}
                  source={`Bill, line ${r.billLine.n}, statement ${short(r.statementDate)}`}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-4 rounded-card border border-rule bg-glass p-6 shadow-card-lg backdrop-blur-[10px]">
                <h3>Compare It</h3>
                <p className="max-w-[40ch]">Medicare&apos;s notice for the same visit says this item is included in the CT scan payment.</p>
                <Clipping
                  tone="clear"
                  line={`${r.msnLine.n} ${r.msnLine.service.replace(/ \(\d{4}-\d{2}-\d{2}\)$/, "")}`}
                  amount={formatUsd(r.msnLine.youMayBeBilledCents)}
                  source={`Medicare Summary Notice, line ${r.msnLine.n}, you may be billed`}
                />
                <p className="text-sm text-ink-2">
                  The bill asks for <span className={figure}>{formatUsd(r.owesCents)}</span> where Medicare allows{" "}
                  <span className={figure}>{formatUsd(r.allowedCents)}</span>, a gap of <span className={figure}>{lineAmount}</span>: this one line.
                </p>
              </div>
              <div className="flex min-w-0 flex-col gap-4 rounded-card border border-rule bg-glass p-6 shadow-card-lg backdrop-blur-[10px]">
                <h3>Resolve It</h3>
                <p className="max-w-[40ch]">You approve the letter before anything is sent, and the hospital&apos;s answer updates the case.</p>
                <MoneyBlock amountCents={r.estimate.cents} kind="estimated" />
              </div>
            </div>
          </div>
        </section>

      </main>

      <SiteFooter className={`${wrap} relative z-10`} />
    </div>
  );
}
