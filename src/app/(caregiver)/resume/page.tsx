import { ActionBar } from "@/components/snap/ActionBar";
import { CaseTile } from "@/components/snap/CaseTile";
import { Field } from "@/components/snap/Field";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { FormPending } from "@/components/snap/SubmitButton";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TextAction } from "@/components/snap/TextAction";
import { resumeScreen } from "@/lib/server/screens";
import { resumeByCode } from "./actions";

type Props = { searchParams: Promise<{ notfound?: string }> };

/** searchParams are read per request. */
export const instant = false;

/** Pick a case back up: the signed-in account's own cases, newest first, or one of them by its code (shown on every screen). */
export default async function ResumePage({ searchParams }: Props) {
  const { notFound, cases, start } = await resumeScreen(await searchParams);
  return (
    <>
      <form id="resume-form" action={resumeByCode} data-enter className="flex flex-col gap-4 px-6 pb-4">
        <h1>Find Your Case</h1>
        {cases.length > 0 && (
          <ul className="flex flex-col gap-3">
            {cases.map((c) => (
              <li key={c.code}>
                <CaseTile c={c} />
              </li>
            ))}
          </ul>
        )}
        <p>Type the code from the top of your case, like SNAP-7K4M2D.</p>
        <Field id="code" name="code" label="Case code" placeholder="SNAP-" autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" required />
        <p role="status" className="text-sm">
          {notFound ? "No case has that code. Check the letters and try again." : ""}
        </p>
        <FormPending />
        <TalkToPerson />
      </form>
      <ActionBar>
        <PrimaryAction form="resume-form">Open my case</PrimaryAction>
        {start && <TextAction href={start.href}>Start a new case instead</TextAction>}
      </ActionBar>
    </>
  );
}
