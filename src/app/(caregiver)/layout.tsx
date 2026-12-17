import Link from "next/link";
import type { ReactNode } from "react";
import { KeepFieldInView } from "@/components/snap/KeepFieldInView";
import { Account, AccountIcon } from "@/components/snap/Account";
import { SiteFooter } from "@/components/snap/SiteFooter";
import { SnapMark } from "@/components/snap/SnapMark";

/**
 * The phone shell for the six caregiver screens (mocks M01…M06): app bar, scrolling region, and the page's ActionBar
 * sticking to the foot. Full width on phones, a 390–430px column on the paper ground on desktop. Server component.
 */
// Every case screen reads the in-memory store at request time, so this segment is allowed to block (as the staff layout does).
export const instant = false;

export default function CaregiverLayout({ children }: { children: ReactNode }) {
  return (
    <div data-shell className="flex h-dvh justify-center bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-input focus:bg-ink focus:px-4 focus:py-3 focus:text-paper">
        Skip to content
      </a>
      <div className="flex h-full w-full max-w-[430px] flex-col md:min-w-[390px] md:border-x md:border-rule">
        <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-6 pt-4 pb-2">
          {/* no prefetch: it would fetch the start page under a query string from every screen */}
          <Link href="/" prefetch={false} className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-[-0.01em] no-underline">
            <SnapMark />
            Kindred Snap
          </Link>
          {/* tight, so the wordmark, Sign out and the icon share one line on a 375px phone */}
          <span className="inline-flex items-center gap-1">
            <Account />
            <AccountIcon />
          </span>
        </header>
        {/* data-scroll-edge: the page fades under the header once it has scrolled (motion.css); keep-motion, since that
            fade follows the scroll and is not movement, so Reduce Motion keeps it */}
        <main id="main" data-scroll-edge className="keep-motion flex min-h-0 flex-1 flex-col overflow-y-auto [&_h1]:text-2xl [&_h1]:leading-[1.15] [&_h2]:text-xl [&_h2]:leading-[1.15]">
          <KeepFieldInView />
          {children}
          {/* inside the scrolling region: it scrolls with the page and takes no fixed height from the phone viewport */}
          <SiteFooter className="px-6" />
        </main>
      </div>
    </div>
  );
}
