import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Exported so a file-upload label (UploadForm) can be the screen's primary control. */
export const PRIMARY_CLASS =
  "flex min-h-14 w-full items-center justify-center gap-2.5 rounded-pill bg-[linear-gradient(180deg,var(--color-gold-hi),var(--color-gold-lo))] px-5 font-medium text-on-gold no-underline " +
  "shadow-lift transition-transform duration-[120ms] ease-out active:translate-y-px disabled:opacity-60";

type Props = { href?: string; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className">;

/** The one primary action of a caregiver screen (DESIGN.md §6): an <a> when `href` is given, else a submit button. */
export function PrimaryAction({ href, children, ...rest }: Props) {
  if (href) return <Link href={href} className={PRIMARY_CLASS}>{children}</Link>;
  return <button type="submit" className={PRIMARY_CLASS} {...rest}>{children}</button>;
}
