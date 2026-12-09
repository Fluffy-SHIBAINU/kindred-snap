import { Suspense } from "react";
import { getViewer } from "@/lib/server/supabaseAuth";
import { AccountLink } from "./AccountLink";

async function SignedIn() {
  return <AccountLink signedIn={(await getViewer()) != null} />;
}

/** The header's account control. The static shell shows "Sign in"; the session is read per request and streamed in. */
export function Account() {
  return (
    <Suspense fallback={<AccountLink signedIn={false} />}>
      <SignedIn />
    </Suspense>
  );
}
