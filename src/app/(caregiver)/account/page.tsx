import Link from "next/link";
import { CaseTile } from "@/components/snap/CaseTile";
import { Field } from "@/components/snap/Field";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { SubmitButton } from "@/components/snap/SubmitButton";
import { SECONDARY_CLASS } from "@/components/snap/UploadForm";
import { accountScreen, profileScreen } from "@/lib/server/screens";
import { saveProfile } from "./actions";

type Props = { searchParams?: Promise<{ profile?: string }> };

/** The account's cases are read per request. */
export const instant = false;

/** Account: the signed-in account's newest case, then its profile (email and name). Signed out goes to sign-in and back here. */
export default async function AccountPage({ searchParams }: Props = {}) {
  const [{ latest, start }, profile] = await Promise.all([accountScreen(), profileScreen((await searchParams) ?? {})]);

  return (
    <div data-enter className="flex flex-col gap-4 px-6 pb-4">
      <h1>Account</h1>
      {latest ? (
        <CaseTile c={latest} />
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-rule bg-glass p-5 shadow-card">
          <p>No case yet.</p>
          {start && <PrimaryAction href={start.href}>{start.label}</PrimaryAction>}
        </div>
      )}
      <Link href="/resume" className={SECONDARY_CLASS}>
        Find your case
      </Link>
      <form action={saveProfile} className="flex flex-col gap-4" aria-labelledby="profile-title">
        <h2 id="profile-title">Profile</h2>
        <div className="flex flex-col gap-2">
          <p className="font-medium">Email</p>
          <p className="break-all">{profile.email}</p>
        </div>
        <Field id="name" name="name" label="Your name" defaultValue={profile.name ?? ""} autoComplete="name" />
        <SubmitButton className={SECONDARY_CLASS}>Save</SubmitButton>
        <p role="status" className="text-sm">
          {profile.message ?? ""}
        </p>
      </form>
      <TalkToPerson code={latest?.code} />
    </div>
  );
}
