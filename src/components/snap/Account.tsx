import { Suspense } from "react";
import { getViewer } from "@/lib/server/supabaseAuth";
import { AccountLink } from "./AccountLink";
import { PersonIcon } from "./icons";

async function SignedIn() {
  return <AccountLink signedIn={(await getViewer()) != null} />;
}

/** The person icon that opens Account, on Home and in the case-screen header. A plain anchor: no prefetch. The glyph, not its 44px box, lines up with the page edge. */
export function AccountIcon() {
  return (
    <a href="/account" aria-label="Account" className="-mr-2.5 inline-flex size-11 shrink-0 items-center justify-center text-gold focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus">
      <PersonIcon />
    </a>
  );
}

/** The header's account control. The static shell shows "Sign in"; the session is read per request and streamed in. */
export function Account() {
  return (
    <Suspense fallback={<AccountLink signedIn={false} />}>
      <SignedIn />
    </Suspense>
  );
}
