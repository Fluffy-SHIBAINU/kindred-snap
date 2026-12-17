import type { ReactNode } from "react";

/**
 * The bottom bar of a caregiver screen: the primary action first, then text actions. Rendered by the page at the end of
 * its content; it sticks to the foot of the shell's scrolling region, above the phone's home indicator. On a short screen
 * (a phone on its side) a pinned bar would cover the page, so there it scrolls with the content. The page scrolls under
 * it, frosted (paper at 85% over a blur), so the bar floats over the content; with Reduce Transparency or more contrast
 * asked for it is solid paper.
 */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div data-action-bar className="sticky bottom-0 mt-auto [@media(max-height:500px)]:static flex flex-col gap-2 border-t border-rule bg-paper/85 backdrop-blur-xl backdrop-saturate-150 contrast-more:bg-paper contrast-more:backdrop-filter-none [@media(prefers-reduced-transparency:reduce)]:bg-paper [@media(prefers-reduced-transparency:reduce)]:backdrop-filter-none px-6 pt-3 pb-[max(28px,env(safe-area-inset-bottom))]">
      {children}
    </div>
  );
}
