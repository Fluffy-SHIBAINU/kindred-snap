"use client";

import { usePathname } from "next/navigation";
import { SIGN_OUT_URL } from "@/lib/signIn";

const LINK = "inline-flex min-h-12 -my-2 items-center font-medium underline hover:text-accent focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus";

/** "Sign in" or "Sign out" in a header. Plain anchors: no prefetch. Private mode shows neither and puts nothing in a URL. */
export function AccountLink({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  if (path.startsWith("/private")) return null;
  return signedIn ? (
    <a href={SIGN_OUT_URL} className={LINK}>Sign out</a>
  ) : (
    <a href={`/sign-in?next=${encodeURIComponent(path)}`} className={LINK}>Sign in</a>
  );
}
