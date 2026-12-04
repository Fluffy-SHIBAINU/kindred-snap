"use client";

import { usePathname } from "next/navigation";

const TABS = [
  ["Dashboard", "/staff"],
  ["Queue", "/staff/queue"],
  ["Cases", "/staff/cases"],
  ["Audit", "/staff/audit"],
] as const;

/** Plain links; the current one is marked for assistive tech and by a white fill. */
export function StaffTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Staff workspace" className="flex flex-wrap gap-1">
      {TABS.map(([label, href]) => {
        const current = href === "/staff" ? path === href : path.startsWith(href);
        return (
          <a
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`inline-flex min-h-12 items-center rounded-input px-3.5 font-medium no-underline ${current ? "border border-rule bg-glass text-ink" : "text-ink-2"}`}
          >
            {label}
          </a>
        );
      })}
    </nav>
  );
}
