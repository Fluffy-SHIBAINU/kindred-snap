import type { Metadata } from "next";
import { Account, AccountIcon } from "@/components/snap/Account";
import { SiteFooter } from "@/components/snap/SiteFooter";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { CameraIcon } from "@/components/snap/icons";
import { HomeGround } from "@/components/landing/HomeGround";
import WindowDust from "@/components/landing/WindowDust";
import { FIGURE_CLASS } from "@/components/snap/figure";
import { SnapMark } from "@/components/snap/SnapMark";
import { HOME } from "@/lib/home";
import { practiceCasesOn } from "@/lib/server/flags";
import { fastScanPagesOn } from "@/lib/server/scan";

export const metadata: Metadata = { title: "Kindred Snap" };

const focus = "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus";
const btnShape = "motion-lift inline-flex min-h-14 items-center justify-center rounded-pill px-5 font-semibold no-underline";
const btn = `${btnShape} ${focus}`;
const primary = `${btn} bg-[linear-gradient(180deg,var(--color-gold-hi),var(--color-gold-lo))] text-on-gold shadow-lift`;
const secondary = `${btn} border border-transparent bg-line-fill text-ink shadow-secondary`;
const download = `inline-flex min-h-11 w-full items-center text-base font-semibold text-gold underline decoration-1 underline-offset-[0.16em] sm:w-auto ${focus}`;
const wrap = "mx-auto w-full max-w-[1280px] px-4 sm:px-8";

/**
 * Home: what Snap does today, Fast Scan (choose the hospital, a few questions, what its own published policy says), with
 * no figure from a made-up case and no promise. The practice entries and the preview sentence show only while
 * PRACTICE_CASES is on. With FAST_SCAN off as well, Home holds a line in place of the button, never a dead one.
 */
export default function Landing() {
  const fastScan = fastScanPagesOn();
  const practice = practiceCasesOn();

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-paper text-ink">
      <HomeGround />
      <a href="#main" className={`sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-input focus:bg-ink focus:px-4 focus:py-3 focus:font-medium focus:text-paper ${focus}`}>
        Skip to content
      </a>

      <main id="main" className="relative z-10 flex flex-1 flex-col">
        <div className={`${wrap} flex items-center justify-between gap-3 pt-5`}>
          <SnapMark />
          <span className="inline-flex items-center gap-3">
            <Account />
            <AccountIcon />
          </span>
        </div>
        <section aria-labelledby="hero-h" className="relative flex flex-1 items-center overflow-hidden">
          <WindowDust />
          <div className={`${wrap} relative grid items-center gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_390px] lg:py-16`}>
            <div className="enter-once flex min-w-0 flex-col gap-5">
              {practice && <DemoNotice>{PREVIEW_SENTENCE}</DemoNotice>}
              <h1 id="hero-h" className="max-w-[15ch] text-3xl leading-[1.15] tracking-[-0.02em] lg:text-display">
                {HOME.title} <em>{HOME.titleAccent}</em>
              </h1>
              <p className="max-w-[40ch] text-lg">{HOME.lead}</p>
              <p className="max-w-[48ch] text-ink-2">{HOME.guarantee}</p>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                {fastScan ? (
                  <a href="/scan" className={`${primary} w-full sm:w-auto`}>
                    {HOME.entry}
                  </a>
                ) : practice ? (
                  <a href="/snap" className={`${primary} w-full gap-2 sm:w-auto`}>
                    <CameraIcon size={22} />
                    Snap a bill
                  </a>
                ) : (
                  <p role="status" className="font-semibold">{HOME.closed}</p>
                )}
                {practice && (
                  <>
                    <a href="/sample" rel="nofollow" className={`${secondary} w-full sm:w-auto`}>See a case</a>
                    <a href="/practice-bill" download className={download}>Download a practice bill</a>
                  </>
                )}
              </div>
            </div>
            <ol
              aria-label={HOME.stepsLabel}
              className="enter-once w-full max-w-[390px] justify-self-center overflow-hidden rounded-card border border-rule bg-glass shadow-card-lg backdrop-blur-[10px] lg:justify-self-end"
            >
              {HOME.steps.map((s, i) => (
                <li key={s.title} className="flex gap-4 border-rule p-6 [&+&]:border-t">
                  <span aria-hidden className={`${FIGURE_CLASS} text-2xl leading-none text-gold`}>{String(i + 1).padStart(2, "0")}</span>
                  <span className="flex min-w-0 flex-col gap-2">
                    <h2 className="text-xl leading-[1.2]">{s.title}</h2>
                    <span className="text-ink-2">{s.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <SiteFooter className={`${wrap} relative z-10`} />
    </div>
  );
}
