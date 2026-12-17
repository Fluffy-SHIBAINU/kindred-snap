import Link from "next/link";
import { CaseTile } from "@/components/snap/CaseTile";
import { Field } from "@/components/snap/Field";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { SubmitButton } from "@/components/snap/SubmitButton";
import { SECONDARY_CLASS } from "@/components/snap/UploadForm";
import { TEXT_CLASS } from "@/components/snap/TextAction";
import { accountScreen, profileScreen } from "@/lib/server/screens";
import { deleteAccountAction, saveProfile } from "./actions";

const SUMMARY = TEXT_CLASS + " cursor-pointer list-none [&::-webkit-details-marker]:hidden";

type Props = { searchParams?: Promise<{ profile?: string; apple_revoked?: string }> };

/** The account's cases are read per request. */
export const instant = false;

/** Account: the signed-in account's newest case, then its profile (email and name). Signed out goes to sign-in and back here. */
export default async function AccountPage({ searchParams }: Props = {}) {
  const sp = (await searchParams) ?? {};
  const [{ latest }, profile] = await Promise.all([accountScreen(), profileScreen(sp)]);

  return (
    <div data-enter className="flex flex-col gap-4 px-6 pb-4">
      <h1>Account</h1>
      {latest ? (
        <CaseTile c={latest} />
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-rule bg-glass p-5 shadow-card">
          <p>No case yet.</p>
          <PrimaryAction href="/snap">Snap a bill</PrimaryAction>
        </div>
      )}
      <Link href="/resume" className={SECONDARY_CLASS}>
        Find your case
      </Link>
      <form action={saveProfile} className="flex flex-col gap-4" aria-labelledby="profile-title">
        <h2 id="profile-title">Profile</h2>
        {profile.email ? (
          <div className="flex flex-col gap-2">
            <p className="font-medium">Email</p>
            <p className="break-all">{profile.email}</p>
          </div>
        ) : null}
        <Field id="name" name="name" label="Your name" defaultValue={profile.name ?? ""} autoComplete="name" />
        <SubmitButton className={SECONDARY_CLASS}>Save</SubmitButton>
        <p role="status" className="text-sm">
          {profile.message ?? ""}
        </p>
      </form>
      {/* App Store guideline 5.1.1(v): deleting the account, as the resolved screen's delete control is built. Back from
          Apple's disconnect (apple_revoked=1, unsigned) it is open on the confirm step; only the button deletes. */}
      <details className="w-full" open={sp.apple_revoked === "1"}>
        <summary className={SUMMARY}>Delete my account</summary>
        <form action={deleteAccountAction} className="mt-1 flex flex-col gap-3 rounded-card bg-paper-2 px-4 py-3">
          <p className="text-sm">{profile.deleteText}</p>
          <p className="text-sm">It cannot be undone.</p>
          <SubmitButton className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-input border border-ink bg-transparent px-5 font-medium text-ink">Delete my account</SubmitButton>
        </form>
      </details>
      <TalkToPerson code={latest?.code} />
    </div>
  );
}
