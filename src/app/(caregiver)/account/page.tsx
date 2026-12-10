import Link from "next/link";
import { CaseTile } from "@/components/snap/CaseTile";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { SECONDARY_CLASS } from "@/components/snap/UploadForm";
import { ownCases, requireViewer } from "@/lib/server/access";
import { getServerStore } from "@/lib/server/store";

/** The account's cases are read per request. */
export const instant = false;

/** Account: the signed-in account's newest case. Signed out goes to sign-in and back here. */
export default async function AccountPage() {
  const viewer = await requireViewer("/account");
  const [latest] = await ownCases(await getServerStore(), viewer);

  return (
    <div className="flex flex-col gap-4 px-6 pb-4">
      <h1>Account</h1>
      {latest ? (
        <CaseTile c={latest} />
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-rule bg-glass p-5 shadow-card">
          <p>No case on this phone yet.</p>
          <PrimaryAction href="/snap">Snap a bill</PrimaryAction>
        </div>
      )}
      <Link href="/resume" className={SECONDARY_CLASS}>
        Find Your Case
      </Link>
      <TalkToPerson code={latest?.code} />
    </div>
  );
}
