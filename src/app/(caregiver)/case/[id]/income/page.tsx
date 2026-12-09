import { redirect } from "next/navigation";
import { ActionBar } from "@/components/snap/ActionBar";
import { Field } from "@/components/snap/Field";
import { FlowRow } from "@/components/snap/FlowSteps";
import { DocumentIcon } from "@/components/snap/icons";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TILE_CLASS } from "@/components/snap/classes";
import { UploadForm } from "@/components/snap/UploadForm";
import { flowStep } from "@/lib/motion";
import { caseAccess } from "@/lib/server/access";
import { firstName, hrefFor } from "@/lib/server/cases";
import { parseWalkHints } from "@/lib/server/walk";
import { addIncomeDocument, setIncomeAndStart } from "./actions";

/** The server action runs the whole investigation (four 400ms pauses plus work) inside the request. */
export const maxDuration = 60;
/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const ERRORS: Record<string, string> = {
  income: "Enter the yearly income as a number, like 37,560.",
  household: "Enter how many people live in the home, from 1 to 20.",
  document: "We couldn't read an income figure from that document. Type the amount instead.",
};

/** Mock M02: income once, household size, the consent sentence, "Start the case". */
export default async function IncomePage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const hints = parseWalkHints(sp);
  const { c, guest } = await caseAccess(id, hints);
  if (c.state !== "created") redirect(hrefFor(c, hints));

  const first = firstName(c.patientName);
  // the demo fixture arrives prefilled so the video never types a number; a document fills it too
  const income = c.income ? (c.income.annualCents / 100).toLocaleString("en-US") : c.fixtureKey === "main" ? "37,560" : "";
  const household = String(c.income?.householdSize ?? 1);

  return (
    <>
      <div className="flex flex-col px-6 pb-4">
        <FlowRow step={flowStep("income")} />
        <h1>Your Income</h1>
        <p role="status" className={"mt-1 text-sm" + (error ? "" : " hidden")}>
          {error ? (ERRORS[error] ?? "Something was missing. Check the fields and try again.") : ""}
        </p>
        <Field
          id="income"
          name="income"
          form="income-form"
          label={`${first}'s yearly household income, about`}
          help="Social Security plus pension. A close guess is fine."
          type="text"
          inputMode="numeric"
          defaultValue={income}
          autoComplete="off"
          required
        />
        <div className="mt-2">
          <UploadForm action={addIncomeDocument} hidden={{ caseId: id }} className={TILE_CLASS + " !min-h-0"} pendingText="Reading the document…">
            <DocumentIcon />
            <span className="flex flex-col">
              <span className="font-medium">Snap a document instead</span>
              <span className="text-sm text-muted">A tax form or benefit letter</span>
            </span>
          </UploadForm>
        </div>
        <div className="mt-1">
          <Field id="household" name="household" form="income-form" label={`People in ${first}'s home`} type="number" inputMode="numeric" min={1} max={20} step={1} defaultValue={household} required />
        </div>
        <p className="mt-1 text-sm text-muted">
          By continuing you let Kindred handle this bill for {first} and prepare the letters. Nothing is sent until you tap Send.
        </p>
        <form id="income-form" className="mt-1" action={setIncomeAndStart}>
          <input type="hidden" name="caseId" value={id} />
        </form>
      </div>
      <ActionBar>
        <PrimaryAction form="income-form">Start the case</PrimaryAction>
        <TalkToPerson code={c.code} guest={guest} />
      </ActionBar>
    </>
  );
}
