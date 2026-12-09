import Link from "next/link";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { SECONDARY_CLASS, TILE_CLASS } from "@/components/snap/UploadForm";
import { formatUsd } from "@/lib/money";
import { accountOwnerIds } from "@/lib/server/access";
import { firstName, hrefFor, shortDate } from "@/lib/server/cases";
import { getServerStore } from "@/lib/server/store";
import { getViewer, supabaseSession } from "@/lib/server/supabaseAuth";
import type { Case } from "@/lib/types";

/** This browser's cases are read per request. */
export const instant = false;

/** The newest case still on this phone. One list per owner id; deleted cases and duplicate ids are left out. */
async function latestOwned(ownerIds: readonly string[]): Promise<Case | null> {
  if (ownerIds.length === 0) return null;
  const store = await getServerStore();
  const found = (await Promise.all(ownerIds.map((ownerId) => store.cases.list({ ownerId })))).flat();
  const byId = new Map<string, Case>();
  for (const c of found) {
    if (c.deletedAt || byId.has(c.id)) continue;
    byId.set(c.id, c);
  }
  const owned = [...byId.values()];
  owned.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return owned[0] ?? null;
}

/** Account. A signed-in person also sees a case this browser started as a guest. */
export default async function AccountPage() {
  const [session, signedIn, ownerIds] = await Promise.all([supabaseSession(), getViewer(), accountOwnerIds()]);
  const latest = await latestOwned(ownerIds);
  const showEmpty = !latest;
  const showSignIn = session != null && signedIn == null;

  return (
    <div className="flex flex-col gap-4 px-6 pb-4">
      <h1>Account</h1>
      {latest ? (
        <Link href={hrefFor(latest)} className={TILE_CLASS}>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="font-mono">{latest.code}</span>
            {latest.patientName ? <span>{firstName(latest.patientName)}</span> : null}
            {latest.balanceCents != null && latest.dueDate ? (
              <span>
                <span className="font-mono">{formatUsd(latest.balanceCents)}</span> due {shortDate(latest.dueDate)}
              </span>
            ) : latest.balanceCents != null ? (
              <span className="font-mono">{formatUsd(latest.balanceCents)}</span>
            ) : latest.dueDate ? (
              <span>Bill due {shortDate(latest.dueDate)}</span>
            ) : null}
          </span>
        </Link>
      ) : showEmpty ? (
        <div className="flex flex-col gap-3 rounded-card border border-rule bg-glass p-5 shadow-card">
          <p>No case on this phone yet.</p>
          <PrimaryAction href="/snap">Snap a bill</PrimaryAction>
        </div>
      ) : null}
      <Link href="/resume" className={SECONDARY_CLASS}>
        Find Your Case
      </Link>
      {showSignIn ? (
        <Link href="/sign-in" className={SECONDARY_CLASS}>
          Sign In
        </Link>
      ) : null}
      <TalkToPerson code={latest?.code} guest={latest != null && signedIn == null} />
    </div>
  );
}
